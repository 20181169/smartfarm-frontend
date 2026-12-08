import PagedList from '../components/PagedList'
import { useEffect, useRef, useState } from 'react'
import Download from './ReportDownload'
import { Link } from 'react-router-dom'
import { CalendarDays, Clock3, FileText, History, MessageSquare, Stamp } from 'lucide-react'
import { useApp } from '../context/useApp'
import { apiReportApproval, apiApproveReport, apiDownloadFarmingReport } from '../lib/api'
import { useWorkflowQuery, useWorkflowMutation, QueryStatus, MutationStatus } from '../components/WorkflowUI'
import { archivedReportFilename, archivedReportTitle, workflowTime, workflowStates, workflowPath, workflowError } from '../lib/workflow'
import './ReportApproval.css'

function ArchivedPdf({ report }) {
  const [open, setOpen] = useState(false), [version, setVersion] = useState(0)
  const [state, setState] = useState({})
  useEffect(() => {
    if (!open) return undefined
    const controller = new AbortController()
    let url
    setState({ loading: true })
    apiDownloadFarmingReport(report.report_id, controller.signal).then(blob => {
      if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setState({ url }) }
    }).catch(error => { if (!controller.signal.aborted) setState({ error: workflowError(error) }) })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [open, report.report_id, version])
  return <div><button type="button" className="icon-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'PDF 미리보기 닫기' : '승인 대상 PDF 미리보기'}</button>{open && <>
    {state.loading && <p role="status">보관된 PDF를 불러오는 중입니다.</p>}
    {state.error && <p role="alert">{state.error} <button type="button" onClick={() => setVersion(v => v + 1)}>다시 조회</button></p>}
    {state.url && <><p className="text-muted">브라우저에서 PDF가 표시되지 않으면 ‘PDF 다운로드’로 확인해 주세요.</p><iframe title={`승인 대상 PDF: ${report.period}`} src={state.url} style={{ width: '100%', height: 560, border: '1px solid var(--border)', borderRadius: 8 }} /></>}
  </>}</div>
}

export default function ReportApproval({ reportId, report = {}, onOpenPlan, open: controlledOpen, onOpenChange, refreshKey, archiveList = false, standalone = false }) {
  const { hasPermission } = useApp()
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange || setLocalOpen
  const state = useWorkflowQuery(signal => apiReportApproval(reportId, signal), [reportId, refreshKey], true, { pollWhileVisible: open })
  const latest = state.data?.latest
  const badge = { approved: 'badge-active', rejected: 'badge-danger' }[latest?.decision] || 'badge-neutral'
  const status = <div className="workflow-actions" role="group" aria-label="보고서 승인 상태"><span className={`badge ${badge}`}>{state.loading ? '승인 상태 조회 중…' : state.error ? '승인 상태 확인 필요' : latest ? workflowStates[latest.decision] : '승인 대기'}</span>{latest && <small>{latest.reviewer_name} · {workflowTime(latest.signed_at)}</small>}</div>
  if (archiveList) {
    const action = { approved: '승인 내역', rejected: '반려 내역' }[latest?.decision]
      || (state.data && !state.error && hasPermission('report:approve') ? '보고서 검토' : '상세 보기')
    return <>
      <div className="fw-archive-status">{status}{state.error && <QueryStatus state={state} />}</div>
      <div className="fw-archive-actions"><button type="button" className="icon-btn" onClick={() => setOpen(true)}>{action}</button><Download report={report} /></div>
    </>
  }
  if (standalone) return <ApprovalPanel report={report} state={state} onOpenPlan={onOpenPlan} standalone />
  return <div className="report-approval-detail">
    {!open && status}
    {!open && state.error && <QueryStatus state={state} />}
    <button type="button" className={hasPermission('report:approve') ? 'btn-primary' : 'icon-btn'} style={{ marginTop: 12 }} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '검토 창 닫기' : hasPermission('report:approve') ? '보고서 검토·서명' : '승인 · 서명 확인'}</button>
    {open && <ApprovalPanel report={{ ...report, report_id: reportId }} state={state} onOpenPlan={onOpenPlan} />}
  </div>
}

function ApprovalPanel({ report, state, onOpenPlan, standalone = false }) {
  const { hasPermission } = useApp()
  const panel = useRef(null)
  useEffect(() => { if (!standalone) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [standalone])
  const mutation = useWorkflowMutation()
  const [decision, setDecision] = useState(''), [comment, setComment] = useState('')
  function submit(e) {
    e.preventDefault()
    if (!hasPermission('report:approve') || !decision || (decision === 'rejected' && !comment.trim())) return
    mutation.run(() => apiApproveReport(report.report_id, { decision, comment: comment.trim() || null }), () => { setDecision(''); setComment(''); state.reload() })
  }
  const latest = state.data?.latest
  useEffect(() => { setDecision('') }, [latest?.approval_id])
  const canDownload = hasPermission('report:download')
  const decisionClass = latest?.decision === 'approved' ? 'badge-active' : latest?.decision === 'rejected' ? 'badge-danger' : 'badge-neutral'
  return <section ref={panel} aria-label="보고서 승인 및 서명" className="approval-sheet">
    <header className="approval-heading">
      <h2>{archivedReportTitle(report)}</h2>
      <div className="approval-meta"><span><CalendarDays />보고 기간 {report.period || '미등록'}</span><span><Clock3 />발행 {workflowTime(report.issued_at)}</span></div>
    </header>
    <QueryStatus state={state} />
    <div className="approval-overview">
      {state.data && <section className="approval-card approval-result">
        <div className="approval-card-heading"><h3><Stamp />최종 검토 결과</h3>
          <span role="group" aria-label="보고서 승인 상태"><span className={`badge ${decisionClass}`}>{latest ? workflowStates[latest.decision] : '승인 대기'}</span></span></div>
        {latest ? <><dl className="approval-signature">
          <div><dt>검토자</dt><dd>{[latest.reviewer_name, latest.reviewer_role_name].filter(Boolean).join(' · ')}</dd></div>
          <div><dt>서명 시각</dt><dd>{workflowTime(latest.signed_at)}</dd></div>
        </dl>{latest.comment && <div className="approval-comment"><strong>검토 의견</strong><p>{latest.comment}</p></div>}</> : <p className="text-muted">검토자가 보고서를 확인하면 이곳에 결과가 표시됩니다.</p>}
        {latest?.decision === 'rejected' && <div className="workflow-warning"><p>반려 의견에 따라 계획·활동·증빙을 확인하세요. 내용을 수정하면 새 PDF를 생성해 다시 검토받으세요.</p>{onOpenPlan ? <button className="icon-btn" onClick={onOpenPlan}>계획 · 활동 확인</button> : <Link to={workflowPath('/plan-assessment', { plantId: report.plant_id })}>계획 · 활동 확인</Link>}</div>}
      </section>}
      <section className="approval-card approval-document"><h3><FileText />보고서 파일</h3>
        <p className="approval-filename">{archivedReportFilename(report)}</p>
        {canDownload && <><div className="approval-downloads">
          {standalone && <Download report={report} />}
          {latest?.decision === 'approved' && <Download report={report} includeApproval />}
        </div><ArchivedPdf report={report} /></>}
      </section>
    </div>
    {state.data && <>
      {hasPermission('report:approve') && <form onSubmit={submit} className="workflow-form approval-card"><h3><MessageSquare />검토 작성</h3><fieldset disabled={state.loading || !!state.error || mutation.busy}>
        <p className="text-muted">승인을 확정하면 로그인한 검토자의 이름·역할·시각이 서명 기록으로 저장됩니다.</p>
        <label>최종 검토 의견<textarea aria-label="보고서 최종 검토 의견" maxLength={2000} rows={3} value={comment} onChange={e => setComment(e.target.value)} required={decision === 'rejected'} /></label>
        <div className="workflow-actions"><button type="button" className="icon-btn" onClick={() => setDecision('approved')}>보고서 승인</button><button type="button" className="icon-btn" onClick={() => setDecision('rejected')}>보고서 반려</button></div>
        {decision && <div><p>{decision === 'approved' ? '위 PDF의 검토 결과를 승인하고 서명 기록을 남깁니다.' : '반려 사유를 입력해 주세요. 반려 기록은 이력에 남습니다.'}</p><button className="btn-primary" type="submit" disabled={decision === 'rejected' && !comment.trim()}>{mutation.busy ? '처리 중…' : decision === 'approved' ? '승인 확정' : '반려 확정'}</button></div>}
      </fieldset></form>}
      <section className="approval-history"><h3><History />승인·서명 이력 <span>{state.data.total}건</span></h3>
        {state.data.items.length ? <PagedList items={state.data.items} label="보고서 승인 이력">{pageItems => <ol>{pageItems.map(r => <li key={r.approval_id} data-decision={r.decision}><b>{workflowStates[r.decision]} · {r.reviewer_name} / {r.reviewer_role_name}</b><time>{workflowTime(r.signed_at)}</time>
          {r.comment && (!latest?.approval_id || r.approval_id !== latest.approval_id) && <p>{r.comment}</p>}</li>)}</ol>}</PagedList> : <p className="text-muted">아직 승인·서명 기록이 없습니다.</p>}
      </section>
    </>}
    <MutationStatus state={mutation} />
  </section>
}
