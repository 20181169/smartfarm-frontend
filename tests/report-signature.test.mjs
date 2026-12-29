import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apiReportSignature, apiUpdateReportSignature, getToken, setToken } from '../src/lib/api.js'
import { signatureUpdatePayload } from '../src/lib/reportApproval.js'

const examples = JSON.parse(readFileSync(new URL('../docs/admin-ui/api-examples.json', import.meta.url), 'utf8'))
const original = examples.FIRST_REGISTRATION.body.data
const replacement = examples.SIGNATURE_REPLACEMENT.body.data
const empty = examples.GET_EMPTY_inspector.body
const putCases = new Set([
  'FIRST_REGISTRATION', 'SIGNATURE_REPLACEMENT', 'STALE_HASH_CONFLICT', 'IDENTICAL_UPDATE_IDEMPOTENT',
  'COOPERATIVE_ADMIN_REGISTRATION', 'LOCAL_ADMIN_REGISTRATION', 'MISSING_EXPECTED_HASH',
  'INVALID_PNG_BLOCKED', 'AUDIT_FAILURE',
])

function mockAccount(t, fetch) {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  }
  t.mock.method(globalThis, 'fetch', fetch)
  setToken('fixture-token')
  t.after(() => {
    setToken(null)
    delete globalThis.localStorage
  })
}

test('서명 API 합성 응답 35건의 상태와 데이터 및 오류 코드를 검증한다', async t => {
  assert.equal(Object.keys(examples).length, 35)
  for (const [name, { status, body }] of Object.entries(examples)) {
    await t.test(name, async t => {
      const put = name.startsWith('PUT_') || putCases.has(name)
      const first = name.endsWith('REGISTRATION')
      const png = first ? original.signature_data_url : replacement.signature_data_url
      const hash = first ? null : original.signature_sha256
      const calls = []
      // 오류 예제도 클라이언트의 응답 처리만 검증하며 잘못된 요청을 실제로 전송하지 않는다.
      mockAccount(t, async (url, options) => {
        calls.push({ url, options })
        return Response.json(body, { status })
      })
      const request = put ? apiUpdateReportSignature(png, hash) : apiReportSignature()
      if (status === 200) {
        const profile = await request
        assert.equal(profile.has_signature, body.data.has_signature)
        assert.equal(profile.signature_sha256, body.data.signature_sha256)
        assert.ok(profile.signature_data_url === body.data.signature_data_url)
        assert.equal(profile.created_at, body.data.created_at)
        assert.equal(profile.updated_at, body.data.updated_at)
      } else {
        await assert.rejects(request, error => {
          assert.equal(error.status, status)
          assert.equal(error.code, body.error_code)
          if (status === 422) assert.match(error.message, /body\.expected_signature_sha256.*Field required/)
          else assert.equal(error.message, body.message)
          return true
        })
      }
      assert.equal(calls.length, 1)
      const { url, options } = calls[0]
      assert.equal(url, '/api/v1/auth/me/report-signature')
      assert.equal(options.method, put ? 'PUT' : 'GET')
      assert.equal(options.cache, 'no-store')
      assert.equal(options.headers.Authorization, 'Bearer fixture-token')
      if (put) {
        const payload = JSON.parse(options.body)
        assert.deepEqual(Object.keys(payload).sort(), ['expected_signature_sha256', 'signature_data_url'])
        assert.equal(payload.expected_signature_sha256, hash)
        assert.ok(payload.signature_data_url === png)
      } else assert.equal(options.body, undefined)
      assert.equal(getToken(), status === 401 ? null : 'fixture-token')
    })
  }
})

test('미등록 응답과 잘못된 응답을 구분하고 PUT의 미등록 결과를 거부한다', async t => {
  const registered = examples.REGISTERED_SIGNATURE_GET.body
  const bad = [
    {}, null, empty.data, { ...empty, success: false }, { ...empty, message: null },
    { ...empty, data: { has_signature: false } },
    { ...empty, data: { ...empty.data, signature_sha256: original.signature_sha256 } },
    { ...registered, data: { ...original, has_signature: 'true' } },
    { ...registered, data: { ...original, signature_data_url: null } },
    { ...registered, data: { ...original, signature_sha256: 'invalid' } },
    { ...registered, data: { ...original, updated_at: 'invalid' } },
  ]
  mockAccount(t, async () => Response.json(bad.length ? bad.shift() : empty))
  const invalid = { status: 502, code: 'INVALID_SIGNATURE_RESPONSE' }
  for (let count = bad.length; count > 0; count--) await assert.rejects(apiReportSignature(), invalid)
  await assert.rejects(apiUpdateReportSignature(original.signature_data_url, null), invalid)
  assert.equal((await apiReportSignature()).has_signature, false)
})

test('PNG 크기 제한과 최신 해시 형식을 확인하고 누락된 해시를 null로 바꾸지 않는다', () => {
  const png = original.signature_data_url
  const bytes = Buffer.from(png.split(',')[1], 'base64')
  const image = data => 'data:image/png;base64,' + data.toString('base64')
  for (const [width, height] of [[15, 16], [1025, 16], [16, 15], [16, 513]]) {
    const copy = Buffer.from(bytes)
    copy.writeUInt32BE(width, 16)
    copy.writeUInt32BE(height, 20)
    assert.throws(() => signatureUpdatePayload(image(copy), null))
  }
  assert.throws(() => signatureUpdatePayload(image(Buffer.alloc(262145)), null))
  assert.throws(() => signatureUpdatePayload('data:image/jpeg;base64,AAAA', null))
  assert.throws(() => signatureUpdatePayload(image(bytes.subarray(0, 50)), null))
  assert.throws(() => signatureUpdatePayload(png, undefined))
  assert.throws(() => signatureUpdatePayload(png, 'A'.repeat(64)))
  assert.equal(signatureUpdatePayload(png, null).expected_signature_sha256, null)
})

test('계정 변경 또는 화면 종료 후 도착한 서명 응답을 폐기한다', async t => {
  const pending = []
  mockAccount(t, () => new Promise(resolve => pending.push(resolve)))
  const read = apiReportSignature()
  const write = apiUpdateReportSignature(original.signature_data_url, null)
  setToken('another-account')
  for (const resolve of pending) resolve(Response.json(examples.FIRST_REGISTRATION.body))
  await assert.rejects(read, { name: 'AbortError' })
  await assert.rejects(write, { name: 'AbortError' })
  const controller = new AbortController()
  const closed = apiReportSignature(controller.signal)
  controller.abort()
  pending.at(-1)(Response.json(empty))
  await assert.rejects(closed, { name: 'AbortError' })
})

test('미인증 요청과 잘못된 PUT은 전송하지 않고 404 및 네트워크 오류를 재시도하지 않는다', async t => {
  let calls = 0
  mockAccount(t, async () => {
    calls++
    if (calls === 1) return new Response(null, { status: 404 })
    throw new TypeError('offline')
  })
  setToken(null)
  await assert.rejects(apiReportSignature(), { status: 401 })
  setToken('fixture-token')
  assert.throws(() => apiUpdateReportSignature(original.signature_data_url, undefined))
  assert.equal(calls, 0)
  await assert.rejects(apiReportSignature(), { status: 404 })
  await assert.rejects(apiUpdateReportSignature(original.signature_data_url, null), { status: 0, code: 'NETWORK' })
  assert.equal(calls, 2)
})
