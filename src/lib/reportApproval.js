import { reportReviewStage } from './permissions.js'

const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

function validSignatureImage(value) {
  const prefix = 'data:image/png;base64,'
  if (typeof value !== 'string' || !value.startsWith(prefix) || value.length > 349550) return false
  const encoded = value.slice(prefix.length)
  if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  const size = encoded.length * 3 / 4 - padding
  if (size < 45 || size > 262144) return false

  // PNG 서명과 첫 IHDR 청크에서 크기를 확인한다. 정규화와 무결성 검증은 서버가 담당한다.
  const header = atob(encoded.slice(0, 32))
  if (!header.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR')) return false
  if (!atob(encoded.slice(-20)).endsWith('\x00\x00\x00\x00IEND\xae\x42\x60\x82')) return false
  const bytes = new DataView(Uint8Array.from(header, c => c.charCodeAt(0)).buffer)
  const width = bytes.getUint32(16)
  const height = bytes.getUint32(20)
  return width >= 16 && width <= 1024 && height >= 16 && height <= 512
}

export function signatureUpdatePayload(png, expectedHash) {
  if (!validSignatureImage(png) || (expectedHash !== null && !validHash(expectedHash))) {
    throw new Error('서명 이미지와 현재 서명 해시를 확인해 주세요.')
  }
  return { signature_data_url: png, expected_signature_sha256: expectedHash }
}

export function parseReportSignature(response) {
  const data = response?.data
  if (response?.success !== true || typeof response.message !== 'string' ||
    typeof data?.has_signature !== 'boolean') return null

  const { has_signature, signature_data_url, signature_sha256, created_at, updated_at } = data
  if (!has_signature) {
    if ([signature_data_url, signature_sha256, created_at, updated_at].some(value => value !== null)) return null
  } else {
    if (!validSignatureImage(signature_data_url) || !validHash(signature_sha256)) return null
    if (![created_at, updated_at].every(value => typeof value === 'string' && Number.isFinite(Date.parse(value)))) {
      return null
    }
  }
  return { has_signature, signature_data_url, signature_sha256, created_at, updated_at }
}

function signedBy(item, report, stage, role) {
  return item?.approval_id && item.report_id === report.report_id &&
    item.approval_stage === stage && item.reviewer_role_code === role &&
    item.decision === 'approved' && item.reviewer_user_id && item.has_signature === true &&
    validHash(item.signature_sha256) && item.report_checksum_sha256 === report.checksum_sha256
}

export function actionableStage(user, report, history) {
  if (!user?.userId || !report.report_id || !validHash(report.checksum_sha256) ||
    history?.report_id !== report.report_id || history.final !== null) return null
  const stage = reportReviewStage(user)
  if (stage === 'review' && history.workflow_status === 'pending_review' && history.review === null) return stage
  if (stage === 'final' && history.workflow_status === 'pending_final_approval' &&
    signedBy(history.review, report, 'review', 'INSPECTOR') &&
    history.review.reviewer_user_id !== user.userId) return stage
  return null
}

export function signedPdf(report, history) {
  const pdf = history?.signed_pdf
  if (!pdf || typeof pdf.file_name !== 'string' || !pdf.file_name.trim() || history.workflow_status !== 'approved' || history.report_id !== report.report_id ||
    !validHash(report.checksum_sha256) || !validHash(pdf.checksum_sha256) ||
    pdf.report_id !== report.report_id || pdf.source_checksum_sha256 !== report.checksum_sha256 ||
    !signedBy(history.review, report, 'review', 'INSPECTOR') ||
    !signedBy(history.final, report, 'final', 'ADMINISTRATIVE_ADMIN') ||
    history.review.reviewer_user_id === history.final.reviewer_user_id ||
    pdf.review_approval_id !== history.review.approval_id || pdf.final_approval_id !== history.final.approval_id) return null
  return pdf
}

export function confirmedDecision(user, report, history, submission) {
  const { stage, decision, approvalId, checksum, digest } = submission
  const record = history?.[stage]
  if (!record?.approval_id || history.report_id !== report.report_id ||
    report.checksum_sha256 !== checksum || record.report_checksum_sha256 !== checksum ||
    record.report_id !== report.report_id || record.reviewer_user_id !== user.userId ||
    record.reviewer_role_code !== user.roleCode || record.approval_stage !== stage ||
    record.decision !== decision || (approvalId && record.approval_id !== approvalId) ||
    !history.items?.some(item => item.approval_id === record.approval_id)) return false
  if (decision === 'rejected') {
    return record.has_signature === false && history.workflow_status === stage + '_rejected'
  }
  if (digest && record.signature_sha256 !== digest) return false
  return stage === 'review'
    ? signedBy(record, report, 'review', 'INSPECTOR') &&
      (history.workflow_status === 'pending_final_approval' || !!signedPdf(report, history))
    : !!signedPdf(report, history)
}

export function approvalPayload(stage, report, decision, comment, signature) {
  const reason = comment.trim()
  if (!['review', 'final'].includes(stage) || !validHash(report.checksum_sha256) ||
    !['approved', 'rejected'].includes(decision) || reason.length > 2000 ||
    (decision === 'rejected' && !reason)) throw new Error('보고서 상태와 검토 의견을 확인해 주세요.')
  const body = { approval_stage: stage, decision, comment: reason || null,
    report_checksum_sha256: report.checksum_sha256, signature_confirmed: false }
  if (decision === 'rejected') return body
  if (signature?.confirmed !== true) throw new Error('서명 적용에 동의해 주세요.')
  const { digest, png } = signature
  if (validHash(digest) && !png) body.expected_signature_sha256 = digest
  else if (!digest && validSignatureImage(png)) body.signature_data_url = png
  else throw new Error('서명 정보를 확인해 주세요.')
  body.signature_confirmed = true
  return body
}
