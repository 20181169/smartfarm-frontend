import { useEffect, useRef, useState } from 'react'
import { FileDown } from 'lucide-react'
import { useApp } from '../context/useApp'
import { apiDownloadFarmingReport, apiReportApproval } from '../lib/api'

export default function Download({ report, includeApproval = false }) {
  const { hasPermission } = useApp()
  const allowed = hasPermission('report:download')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(null)
  useEffect(() => () => active.current?.abort(), [])
  const download = async () => {
    if (!allowed || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError('')
    try {
      let blob = await apiDownloadFarmingReport(report.report_id, controller.signal)
      if (controller.signal.aborted) return
      if (includeApproval) {
        const { latest } = await apiReportApproval(report.report_id, controller.signal)
        if (latest?.decision !== 'approved') throw new Error('현재 승인 상태를 확인하고 다시 시도해 주세요.')
        const { appendApprovalReceipt } = await import('../lib/approvalPdf')
        blob = await appendApprovalReceipt(blob, report, latest)
        if (controller.signal.aborted) return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = (report.file_name || `farming-report-${report.report_id}.pdf`).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      if (includeApproval) link.download = link.download.replace(/\.pdf$/i, '') + '-승인기록.pdf'
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message || 'PDF를 다운로드할 수 없습니다.')
    } finally {
      if (!controller.signal.aborted) { active.current = null; setBusy(false) }
    }
  }
  if (!allowed) return null
  return <div><button className="icon-btn" disabled={busy} onClick={download}><FileDown size={14} />{busy ? '다운로드 중…' : includeApproval ? '승인 기록 포함 PDF 다운로드' : 'PDF 다운로드'}</button>{error && <p className="report-message report-error" role="alert">{error}</p>}</div>
}
