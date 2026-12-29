import { useEffect, useRef, useState } from 'react'
import { FileDown } from 'lucide-react'
import { useApp } from '../context/useApp'
import { apiDownloadFarmingReport } from '../lib/api'
import { archivedReportFilename } from '../lib/workflow'

export default function Download({ report, signed = null }) {
  const { hasPermission } = useApp()
  const allowed = hasPermission('report:download')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(null)
  const urls = useRef(new Set())
  useEffect(() => () => {
    active.current?.abort()
    urls.current.forEach(url => URL.revokeObjectURL(url))
    urls.current.clear()
  }, [])
  const download = async () => {
    if (!allowed || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError('')
    try {
      const blob = await apiDownloadFarmingReport(report.report_id, controller.signal, !!signed)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      urls.current.add(url)
      const link = document.createElement('a')
      link.href = url
      link.download = signed ? signed.file_name?.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e]/g, '_').replace(/\.pdf$/i, '') + '.pdf' : archivedReportFilename(report)
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url) }, 1000)
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message || 'PDF를 다운로드할 수 없습니다.')
    } finally {
      if (!controller.signal.aborted) { active.current = null; setBusy(false) }
    }
  }
  if (!allowed) return null
  return <div><button className="icon-btn" disabled={busy} onClick={download}><FileDown size={14} />{busy ? '다운로드 중…' : signed ? '최종 서명 PDF 다운로드' : 'PDF 다운로드'}</button>{error && <p className="report-message report-error" role="alert">{error}</p>}</div>
}
