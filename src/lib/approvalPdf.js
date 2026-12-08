import { PDFDocument } from 'pdf-lib'
import { archivedReportFilename, workflowTime } from './workflow'

// Render the Korean receipt using the browser's local font, then append it to the original pages.
export async function appendApprovalReceipt(original, report, approval) {
  const pdf = await PDFDocument.load(await original.arrayBuffer())
  const canvas = document.createElement('canvas')
  canvas.width = 1240
  canvas.height = 1754
  const ctx = canvas.getContext('2d')
  let y
  function startPage() {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#122b25'
    ctx.font = 'bold 44px sans-serif'
    ctx.fillText('영농이행 보고서 승인 기록', 96, 144)
    ctx.font = '28px sans-serif'
    y = 240
  }
  async function addPage() {
    const receipt = await pdf.embedPng(canvas.toDataURL('image/png'))
    pdf.addPage([595.28, 841.89]).drawImage(receipt, { x: 0, y: 0, width: 595.28, height: 841.89 })
  }
  async function line(value) {
    if (y > 1610) { await addPage(); startPage() }
    ctx.fillText(value, 96, y)
    y += 48
  }
  startPage()
  for (const [label, value] of [
    ['원본 파일명', archivedReportFilename(report)], ['보고서 ID', report.report_id], ['보고 기간', report.period],
    ['검토 결과', '승인'], ['서명자', approval.reviewer_name], ['역할', approval.reviewer_role_name],
    ['서명 시각', workflowTime(approval.signed_at)], ['승인 기록 ID', approval.approval_id], ['검토 의견', approval.comment],
  ]) {
    for (const paragraph of (label + '  ' + (value || '—')).split(/\r?\n/)) {
      let row = ''
      for (const char of paragraph) {
        if (ctx.measureText(row + char).width > canvas.width - 192) { await line(row); row = '' }
        row += char
      }
      await line(row)
    }
    y += 14
  }
  await addPage()
  return new Blob([await pdf.save()], { type: 'application/pdf' })
}
