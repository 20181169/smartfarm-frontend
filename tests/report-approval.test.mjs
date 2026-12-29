import test from 'node:test'
import assert from 'node:assert/strict'
import { actionableStage, approvalPayload, confirmedDecision, signedPdf } from '../src/lib/reportApproval.js'
import { apiDownloadFarmingReport } from '../src/lib/api.js'
import { readFileSync } from 'node:fs'
import { checksum, history, approvalRecord } from './report-fixtures.cjs'

const report = { report_id: 'r', checksum_sha256: checksum }
const inspector = { source: 'api', userId: 'INSPECTOR', roleCode: 'INSPECTOR',
  permissions: ['report:read', 'report:review'] }
const admin = { source: 'api', userId: 'ADMINISTRATIVE_ADMIN', roleCode: 'ADMINISTRATIVE_ADMIN',
  permissions: ['report:read', 'report:final_approve'] }
const review = approvalRecord('r', 'review', 'approved', '점검자', '2026-12-01')
const final = approvalRecord('r', 'final', 'approved', '관리자', '2026-12-02')

test('단계, 권한, 원본 체크섬과 서명자 식별자가 모두 일치할 때만 처리한다', () => {
  const pending = history('r', [])
  const next = history('r', [review])
  assert.equal(actionableStage(inspector, report, pending), 'review')
  assert.equal(actionableStage(admin, report, next), 'final')
  assert.equal(actionableStage(admin, report, pending), null)
  assert.equal(actionableStage(inspector, report, next), null)
  assert.equal(actionableStage({ ...admin, userId: inspector.userId }, report, next), null)
  assert.equal(actionableStage({ ...admin, permissions: ['report:read'] }, report, next), null)
  assert.equal(actionableStage({ ...admin, roleCode: 'SYS_ADMIN' }, report, next), null)
  assert.equal(actionableStage(inspector, { ...report, checksum_sha256: null }, pending), null)
  assert.equal(actionableStage(admin, report, { ...next, review: { ...review, report_checksum_sha256: 'c'.repeat(64) } }), null)
  assert.equal(actionableStage(admin, report, { ...next, review: { ...review, approval_stage: 'legacy' } }), null)
  assert.equal(actionableStage(admin, report, history('r', [final, review])), null)
  assert.equal(actionableStage(inspector, report, history('r', [{ ...review, decision: 'rejected' }])), null)
})

test('최초 서명, 저장 서명 및 반려 요청이 서로 다른 필드를 사용한다', () => {
  const examples = JSON.parse(readFileSync(new URL('../docs/admin-ui/api-examples.json', import.meta.url), 'utf8'))
  const png = examples.FIRST_REGISTRATION.body.data.signature_data_url
  const digest = 'b'.repeat(64)
  const base = { report_checksum_sha256: checksum, comment: null, decision: 'approved', signature_confirmed: true }
  assert.deepEqual(approvalPayload('review', report, 'approved', '', { confirmed: true, png }),
    { ...base, approval_stage: 'review', signature_data_url: png })
  assert.deepEqual(approvalPayload('final', report, 'approved', '', { confirmed: true, digest }),
    { ...base, approval_stage: 'final', expected_signature_sha256: digest })
  assert.deepEqual(approvalPayload('final', report, 'rejected', ' 사유 ', { confirmed: true, png }),
    { approval_stage: 'final', decision: 'rejected', comment: '사유', report_checksum_sha256: checksum, signature_confirmed: false })
  assert.throws(() => approvalPayload('review', report, 'approved', '', { png }))
  assert.throws(() => approvalPayload('review', report, 'approved', '', { confirmed: true, png: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=' }))
  assert.throws(() => approvalPayload('review', report, 'approved', '', { confirmed: true, png, digest }))
  assert.throws(() => approvalPayload('review', report, 'approved', '', { confirmed: true }))
  assert.throws(() => approvalPayload('review', report, 'rejected', '   '))
  assert.throws(() => approvalPayload('review', report, 'rejected', 'a'.repeat(2001)))
})

test('승인 결과는 서버 이력의 서명자, 단계, 승인 ID, 원본과 최종 PDF를 대조한다', () => {
  const submission = { stage: 'review', decision: 'approved', approvalId: review.approval_id, checksum }
  const pending = history('r', [review])
  assert.equal(confirmedDecision(inspector, report, pending, submission), true)
  assert.equal(confirmedDecision(inspector, report, pending, { ...submission, approvalId: 'other' }), false)
  assert.equal(confirmedDecision(inspector, report, pending, { ...submission, digest: 'c'.repeat(64) }), false)
  assert.equal(confirmedDecision(inspector, report, pending, { ...submission, checksum: 'c'.repeat(64) }), false)
  assert.equal(confirmedDecision(admin, report, pending, submission), false)
  assert.equal(confirmedDecision(inspector, report, { ...pending, items: [] }, submission), false)
  assert.equal(confirmedDecision(inspector, report, history('r', []), submission), false)
  const completed = history('r', [final, review])
  const last = { ...submission, stage: 'final', approvalId: final.approval_id, digest: final.signature_sha256 }
  assert.equal(confirmedDecision(admin, report, completed, last), true)
  assert.equal(confirmedDecision(admin, report, { ...completed, signed_pdf: null }, last), false)
  assert.equal(confirmedDecision(admin, report, { ...completed, signed_pdf: { ...completed.signed_pdf, final_approval_id: 'other' } }, last), false)
  const rejected = history('r', [approvalRecord('r', 'review', 'rejected', '점검자', '2026-12-01', '보완 필요')])
  assert.equal(confirmedDecision(inspector, report, rejected, { ...submission, decision: 'rejected' }), true)
  assert.equal(confirmedDecision(inspector, report, rejected, submission), false)
})

test('최종 PDF는 두 단계 이력 및 서버 메타데이터가 일치하는 경우만 허용한다', () => {
  const approved = history('r', [final, review])
  assert.equal(signedPdf(report, approved), approved.signed_pdf)
  assert.equal(signedPdf(report, { ...approved, signed_pdf: null }), null)
  assert.equal(signedPdf(report, { ...approved, workflow_status: 'pending_final_approval' }), null)
  assert.equal(signedPdf(report, { ...approved, review: { ...review, approval_stage: 'legacy' } }), null)
  assert.equal(signedPdf(report, { ...approved, final: { ...final, reviewer_user_id: review.reviewer_user_id } }), null)
  assert.equal(signedPdf(report, { ...approved, signed_pdf: { ...approved.signed_pdf, source_checksum_sha256: 'b'.repeat(64) } }), null)
})

test('PDF 다운로드는 실제 PDF MIME 및 헤더를 검사한다', async t => {
  const fetch = globalThis.fetch
  const storage = globalThis.localStorage
  t.after(() => {
    globalThis.fetch = fetch
    if (storage) globalThis.localStorage = storage
    else delete globalThis.localStorage
  })
  globalThis.localStorage = { getItem: () => 'test-session' }
  for (const [type, bytes] of [['application/json', '%PDF-'], ['application/pdf', 'error']]) {
    globalThis.fetch = async path => {
      assert.ok(path.endsWith('/r/signed-download'))
      return new Response(bytes, { headers: { 'Content-Type': type } })
    }
    await assert.rejects(apiDownloadFarmingReport('r', undefined, true), /유효한 PDF/)
  }
})
