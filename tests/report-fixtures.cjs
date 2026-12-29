const checksum = 'a'.repeat(64)

function approvalRecord(report_id, stage, decision, name, time, comment = null) {
  const role = stage === 'review' ? 'INSPECTOR' : 'ADMINISTRATIVE_ADMIN'
  return {
    approval_id: report_id + '-' + stage, report_id, approval_stage: stage, decision,
    reviewer_user_id: role, reviewer_role_code: role, reviewer_name: name,
    reviewer_role_name: role === 'INSPECTOR' ? '점검자' : '행정관리자',
    reviewer_organization_id: null, reviewer_organization_name: null,
    signed_at: time, created_at: time, comment, report_checksum_sha256: checksum,
    has_signature: decision === 'approved', signature_sha256: decision === 'approved' ? 'b'.repeat(64) : null,
  }
}

function history(report_id, records) {
  const items = records.filter(record => record.report_id === report_id)
  const review = items.find(item => item.approval_stage === 'review') || null
  const final = items.find(item => item.approval_stage === 'final') || null
  const workflow_status = final ? (final.decision === 'approved' ? 'approved' : 'final_rejected')
    : review ? (review.decision === 'approved' ? 'pending_final_approval' : 'review_rejected') : 'pending_review'
  const signed_pdf = workflow_status === 'approved' ? {
    report_id, review_approval_id: review.approval_id, final_approval_id: final.approval_id,
    source_checksum_sha256: checksum, checksum_sha256: 'c'.repeat(64), file_name: '최종보고서.pdf',
    source_page_count: 1, signed_page_count: 2, created_at: final.created_at, pdf_size_bytes: 1000,
  } : null
  return { report_id, workflow_status, review, final, signed_pdf, has_legacy_history: false,
    latest: items[0] || null, items, total: items.length }
}

module.exports = { checksum, history, approvalRecord }
