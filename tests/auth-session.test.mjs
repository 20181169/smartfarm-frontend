import test from 'node:test'
import assert from 'node:assert/strict'
import { currentUser, hasPermission, reportReviewStage } from '../src/lib/permissions.js'
import {
  apiLogin, apiGetMe, apiGetRoles, apiAssessmentPlants, apiReportEvidenceImage,
  setToken, getToken, requireLogin, requiresLogin,
} from '../src/lib/api.js'

const account = (role_code, permissions) => currentUser({ user_id: 'fixture', role_code, permissions })

test('review access requires a real account, the correct role and explicit permissions', () => {
  const grants = ['report:read', 'report:review', 'report:final_approve', 'farming_activity:review']
  for (const role of ['VIEWER', 'CENTRAL_ADMIN', 'SYS_ADMIN', 'PLANT_OPERATOR', 'PROVINCE_ADMIN']) {
    const user = account(role, grants)
    assert.equal(reportReviewStage(user), null)
    assert.equal(hasPermission(user, 'farming_activity:review'), false)
  }
  const inspector = account('INSPECTOR', grants)
  assert.equal(reportReviewStage(inspector), 'review')
  assert.equal(hasPermission(inspector, 'farming_activity:review'), true)
  assert.equal(reportReviewStage(account('ADMINISTRATIVE_ADMIN', grants)), 'final')
  assert.equal(reportReviewStage(account('INSPECTOR', ['report:read', 'report:approve'])), null)
  assert.equal(reportReviewStage(account('ADMINISTRATIVE_ADMIN', ['report:final_approve'])), null)
  assert.equal(reportReviewStage({ ...inspector, source: 'demo' }), null)
  assert.equal(reportReviewStage(account('INSPECTOR', [...grants, null])), null)
  assert.throws(() => currentUser({ permissions: grants }))
})

function mockSession(t, fetch) {
  const storage = new Map()
  t.mock.method(globalThis, 'fetch', fetch)
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  }
  t.after(() => {
    setToken(null)
    delete globalThis.localStorage
  })
}

test('unauthenticated calls stop before fetch and login uses the existing JSON contract', async t => {
  const calls = []
  mockSession(t, async (url, options) => {
    calls.push({ url, options })
    return Response.json({ data: { access_token: 'fixture-token' } })
  })
  await assert.rejects(apiGetRoles(), { status: 401 })
  await assert.rejects(apiGetMe(), { status: 401 })
  await assert.rejects(apiAssessmentPlants(), { status: 401 })
  assert.equal(calls.length, 0)
  await apiLogin('test@example.invalid', 'fixture')
  assert.equal(calls[0].url, '/api/v1/auth/login')
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[0].options.headers.Authorization, undefined)
  assert.deepEqual(JSON.parse(calls[0].options.body), { email: 'test@example.invalid', password: 'fixture' })
  await apiGetMe()
  assert.equal(calls[1].options.headers.Authorization, 'Bearer fixture-token')
})

test('account changes discard delayed JSON, image responses and old 401 errors', async t => {
  const responses = []
  mockSession(t, () => new Promise(resolve => responses.push(resolve)))
  setToken('account-a')
  const profile = apiGetMe()
  const image = apiReportEvidenceImage('photo', 'source')
  const plants = apiAssessmentPlants()
  setToken('account-b')
  responses[0](Response.json({ user_id: 'a' }))
  responses[1](new Response('image'))
  responses[2](new Response(null, { status: 401 }))
  for (const request of [profile, image, plants]) await assert.rejects(request, { name: 'AbortError' })
  assert.equal(getToken(), 'account-b')
  const expired = apiGetMe()
  responses[3](new Response(null, { status: 401 }))
  await assert.rejects(expired, { status: 401 })
  assert.equal(getToken(), null)
})

test('a changed account requires explicit login without deleting the other tab’s token', async t => {
  const calls = []
  mockSession(t, async url => {
    calls.push(url)
    return Response.json({ access_token: 'new-login' })
  })
  setToken('other-tab')
  requireLogin()
  assert.equal(requiresLogin(), true)
  assert.equal(getToken(), null)
  await assert.rejects(apiGetMe(), { status: 401 })
  assert.deepEqual(calls, [])
  assert.equal(localStorage.getItem('dongyang_token'), 'other-tab')
  await apiLogin('fixture@example.invalid', 'fixture')
  assert.equal(requiresLogin(), false)
  assert.equal(getToken(), 'new-login')
})

test('plant scope includes later pages and rejects repeated or incomplete pages', async t => {
  let second = [{ plant_id: 'last' }]
  mockSession(t, async url => {
    const skip = Number(new URL(url, 'https://example.invalid').searchParams.get('skip'))
    const items = skip ? second : Array.from({ length: 100 }, (_, i) => ({ plant_id: String(i) }))
    return Response.json({ data: { items, pagination: { total: 101 } } })
  })
  setToken('fixture')
  assert.equal((await apiAssessmentPlants()).at(-1).plant_id, 'last')
  second = [{ plant_id: '1' }]
  await assert.rejects(apiAssessmentPlants(), { status: 502 })
  second = []
  await assert.rejects(apiAssessmentPlants(), { status: 502 })
})
