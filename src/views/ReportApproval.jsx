import PagedList from '../components/PagedList'
import { useEffect, useRef, useState } from 'react'
import Download from './ReportDownload'
import ReportSignatureDialog from './ReportSignatureDialog'
import { Link } from 'react-router-dom'
import { CalendarDays, Clock3, FileText, History, MessageSquare, Stamp } from 'lucide-react'
import { reportStatusLabels } from '../lib/oversight'
import { reportReviewStage } from '../lib/permissions'
import { useApp } from '../context/useApp'
import { apiReportApproval, apiApproveReport, apiDownloadFarmingReport, apiArchivedReport, apiReportSignature, REVIEW_CHANGED } from '../lib/api'
import { useWorkflowQuery, QueryStatus } from '../components/WorkflowUI'
import { archivedReportFilename, archivedReportTitle, workflowTime, workflowStates, workflowPath, workflowError } from '../lib/workflow'
import { approvalPayload, actionableStage, confirmedDecision, signedPdf } from '../lib/reportApproval'
import './ReportApproval.css'

function reportStatus(history, pdf) {
  if (history?.workflow_status === 'approved' && !pdf) return '최종 PDF 확인 필요'
  return reportStatusLabels[history?.workflow_status] || '상태 확인 필요'
}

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
  }, [open, report.report_id, report.checksum_sha256, version])
  return <div><button type="button" className="icon-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'PDF 미리보기 닫기' : '승인 대상 PDF 미리보기'}</button>{open && <>
    {state.loading && <p role="status">보관된 PDF를 불러오는 중입니다.</p>}
    {state.error && <p role="alert">{state.error} <button type="button" onClick={() => setVersion(v => v + 1)}>다시 조회</button></p>}
    {state.url && <><p className="text-muted">브라우저에서 PDF가 표시되지 않으면 ‘PDF 다운로드’로 확인해 주세요.</p><iframe title={`승인 대상 PDF: ${report.period}`} src={state.url} style={{ width: '100%', height: 560, border: '1px solid var(--border)', borderRadius: 8 }} /></>}
  </>}</div>
}

export default function ReportApproval({ reportId, report = {}, onOpenPlan, open: controlledOpen, onOpenChange, refreshKey, archiveList = false, standalone = false }) {
  const { user } = useApp()
  const stage = reportReviewStage(user)
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange || setLocalOpen
  const state = useWorkflowQuery(async signal => {
    if (open) return null
    if (Object.hasOwn(report, 'history')) return report.history
    const history = await apiReportApproval(reportId, signal)
    if (history?.report_id !== reportId) throw new Error('보고서 상태를 확인할 수 없습니다.')
    return history
  }, [reportId, refreshKey, user.userId, open, report.history], false, { pollWhileVisible: !open && !Object.hasOwn(report, 'history') })
  const latest = state.data?.latest
  const statusKey = state.data?.workflow_status
  const pdf = signedPdf(report, state.data)
  const badge = statusKey === 'approved' && pdf ? 'badge-active' : statusKey?.endsWith('rejected') ? 'badge-danger' : 'badge-neutral'
  const status = <div className="workflow-actions" role="group" aria-label="보고서 승인 상태"><span className={`badge ${badge}`}>{state.loading ? '승인 상태 조회 중…' : state.error ? '승인 상태 확인 필요' : reportStatus(state.data, pdf)}</span>{latest && <small>{latest.reviewer_name} · {workflowTime(latest.signed_at)}</small>}</div>
  if (archiveList) {
    const action = { approved: '승인 내역', review_rejected: '반려 내역', final_rejected: '반려 내역' }[statusKey]
      || (actionableStage(user, report, state.data) ? '보고서 검토' : '상세 보기')
    return <>
      <div className="fw-archive-status">{status}{state.error && <QueryStatus state={state} />}</div>
      <div className="fw-archive-actions"><button type="button" className="icon-btn" onClick={() => setOpen(true)}>{action}</button><Download report={report} /></div>
    </>
  }
  if (standalone) return <ApprovalPanel key={user.userId + reportId} report={report} refreshKey={refreshKey} onOpenPlan={onOpenPlan} standalone />
  return <div className="report-approval-detail">
    {!open && status}
    {!open && state.error && <QueryStatus state={state} />}
    <button type="button" className={stage ? 'btn-primary' : 'icon-btn'} style={{ marginTop: 12 }} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '검토 창 닫기' : stage === 'final' ? '최종 승인 대상 확인' : stage ? '보고서 검토·서명' : '승인 · 서명 확인'}</button>
    {open && <ApprovalPanel key={user.userId + reportId} report={{ ...report, report_id: reportId }} refreshKey={refreshKey} onOpenPlan={onOpenPlan} />}
  </div>
}

function ReviewForm({ report, stage, onRefresh, checkReport }) {
  const [decision, setDecision] = useState('')
  const [comment, setComment] = useState('')
  const active = useRef(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => active.current?.abort(), [])

  async function submit(result, signature) {
    if (active.current || (result === 'rejected' && !comment.trim())) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    const submission = { stage, decision: result, checksum: report.checksum_sha256, digest: signature?.digest }
    try {
      const body = approvalPayload(stage, report, result, comment, signature)
      const response = await apiApproveReport(report.report_id, body, controller.signal)
      submission.approvalId = response?.approval_id
      if (!submission.approvalId) submission.error = '처리 응답을 확인하지 못했습니다. 최신 이력을 확인해 주세요.'
    } catch (e) {
      submission.error = e.status === 409 ? '보고서 상태가 변경되었습니다. 최신 이력을 확인해 주세요.' : workflowError(e, true)
    }
    if (!controller.signal.aborted) {
      onRefresh(submission)
      globalThis.dispatchEvent(new Event(REVIEW_CHANGED))
    }
  }

  function reject(event) {
    event.preventDefault()
    if (decision === 'rejected') submit('rejected')
  }

  return <>
    <form onSubmit={reject} className="workflow-form approval-card">
      <h3><MessageSquare />{stage === 'review' ? '1차 검토' : '최종 승인'}</h3>
      <fieldset disabled={busy}>
        <label>검토 의견<textarea aria-label="보고서 검토 의견" maxLength={2000} rows={3}
          value={comment} onChange={event => setComment(event.target.value)} required={decision === 'rejected'} /></label>
        <div className="workflow-actions">
          <button type="button" className="icon-btn" aria-haspopup="dialog" onClick={() => setDecision('approved')}>{stage === 'review' ? '보고서 승인' : '최종 승인'}</button>
          <button type="button" className="icon-btn" onClick={() => setDecision('rejected')}>보고서 반려</button>
        </div>
        {decision === 'rejected' && <div>
          <p>반려 사유를 입력해 주세요. 반려하면 이 보고서의 검토가 종료됩니다.</p>
          <button className="btn-primary" type="submit" disabled={!comment.trim()}>{busy ? '처리 중…' : '반려 확정'}</button>
        </div>}
      </fieldset>
    </form>
    {decision === 'approved' && <ReportSignatureDialog report={report} stage={stage}
      busy={busy} onConfirm={signature => submit('approved', signature)}
      checkReport={checkReport} onClose={() => setDecision('')} />}
  </>
}

function ApprovalPanel({ report: initial, onOpenPlan, standalone, refreshKey }) {
  const { user, hasPermission } = useApp()
  const panel = useRef(null)
  const [error, setError] = useState('')
  const [submission, setSubmission] = useState(null)
  async function loadDetails(signal) {
    const [report, history] = await Promise.all([
      apiArchivedReport(initial.plant_id, initial.report_id, signal),
      apiReportApproval(initial.report_id, signal),
    ])
    if (history?.report_id !== report.report_id || !Array.isArray(history.items) || history.items.some(item => item.report_id !== report.report_id)) {
      throw new Error('보고서 검토 이력을 확인할 수 없습니다.')
    }
    return { report, history }
  }
  const state = useWorkflowQuery(async signal => {
    const [current] = await Promise.all([
      loadDetails(signal),
      submission?.decision === 'approved' && submission.error ? apiReportSignature(signal) : null,
    ])
    return current
  }, [initial.report_id, initial.plant_id, refreshKey, user.userId, submission])
  useEffect(() => { if (!standalone) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [standalone])
  const { report = initial, history } = state.data || {}
  const latest = history?.latest
  const stage = actionableStage(user, report, history)
  async function checkReport(signal) {
    const current = await loadDetails(signal)
    signal.throwIfAborted()
    if (current.report.checksum_sha256 !== report.checksum_sha256 || actionableStage(user, current.report, current.history) !== stage) {
      setError('보고서 검토 상태가 변경되었습니다. 최신 이력을 확인해 주세요.')
      state.reload()
    }
  }
  const confirmed = submission && state.data && confirmedDecision(user, report, history, submission)
  const unverified = submission && state.data && !confirmed && !submission.error
  const message = confirmed ? '' : error || submission?.error
  const pdf = unverified ? null : signedPdf(report, history)
  const statusKey = history?.workflow_status
  const decisionClass = unverified ? 'badge-neutral' : statusKey === 'approved' && pdf ? 'badge-active' : statusKey?.endsWith('rejected') ? 'badge-danger' : 'badge-neutral'
  return <section ref={panel} aria-label="보고서 승인 및 서명" className="approval-sheet">
    <header className="approval-heading">
      <h2>{archivedReportTitle(report)}</h2>
      <div className="approval-meta"><span><CalendarDays />보고 기간 {report.period || '미등록'}</span><span><Clock3 />발행 {workflowTime(report.issued_at)}</span></div>
    </header>
    {submission && state.loading && <p role="status">보고서와 승인 이력을 다시 확인하고 있습니다.</p>}
    {message && <p role="alert" className="workflow-error">{message}</p>}
    {unverified && <div role="alert" className="workflow-error">
      승인 이력에서 처리 결과를 확인할 수 없습니다.
      <button className="icon-btn" type="button" onClick={state.reload}>이력 다시 조회</button>
    </div>}
    {!(submission && state.loading) && <QueryStatus state={state} />}
    <div className="approval-overview">
      {state.data && <section className="approval-card approval-result">
        <div className="approval-card-heading"><h3><Stamp />검토 결과</h3>
          <span role="group" aria-label="보고서 승인 상태"><span className={`badge ${decisionClass}`}>{unverified ? '처리 결과 확인 필요' : reportStatus(history, pdf)}</span></span></div>
        {latest ? <><dl className="approval-signature">
          <div><dt>검토자</dt><dd>{[latest.reviewer_name, latest.reviewer_role_name].filter(Boolean).join(' · ')}</dd></div>
          <div><dt>{latest.has_signature ? "서명 시각" : "검토 시각"}</dt><dd>{workflowTime(latest.signed_at)}</dd></div>
        </dl>{latest.comment && <div className="approval-comment"><strong>검토 의견</strong><p>{latest.comment}</p></div>}</> : <p className="text-muted">검토자가 보고서를 확인하면 이곳에 결과가 표시됩니다.</p>}
        {latest?.decision === 'rejected' && <div className="workflow-warning"><p>반려 의견에 따라 계획·활동·증빙을 확인하세요. 내용을 수정하면 새 PDF를 생성해 다시 검토받으세요.</p>{onOpenPlan ? <button className="icon-btn" onClick={onOpenPlan}>계획 · 활동 확인</button> : <Link to={workflowPath('/plan-assessment', { plantId: report.plant_id })}>계획 · 활동 확인</Link>}</div>}
      </section>}
      <section className="approval-card approval-document"><h3><FileText />보고서 파일</h3>
        <p className="approval-filename">{archivedReportFilename(report)}</p>
        {state.data && hasPermission('report:download') && <><div className="approval-downloads">
          {standalone && <Download report={report} />}
          {pdf && <Download report={report} signed={pdf} />}
        </div><ArchivedPdf report={report} /></>}
      </section>
    </div>
    {state.data && <>
      {user.source !== 'preview' && stage && !unverified && <ReviewForm key={report.checksum_sha256 + stage} report={report}
        stage={stage} checkReport={checkReport} onRefresh={result => {
          setError('')
          setSubmission(result)
        }} />}
      {statusKey === 'approved' && !pdf && !unverified && <p className="text-muted">최종 서명 PDF 정보를 확인할 수 없습니다.</p>}
      <section className="approval-history"><h3><History />승인·서명 이력 <span>{history.total}건</span></h3>
        {history.items.length ? <PagedList items={history.items} label="보고서 승인 이력">{pageItems => <ol>{pageItems.map(r => <li key={r.approval_id} data-decision={r.decision}><b>{r.approval_stage === 'review' && '1차 검토 · '}{r.approval_stage === 'final' && '최종 승인 · '}{r.approval_stage === 'legacy' && '기존 이력 · '}{r.decision === 'approved' ? '승인' : workflowStates[r.decision]} · {r.reviewer_name} / {r.reviewer_role_name}</b><time>{workflowTime(r.signed_at)}{r.reviewer_organization_name && " · " + r.reviewer_organization_name}{r.has_signature && " · 서명 기록 있음"}</time>
          {r.comment && (!latest?.approval_id || r.approval_id !== latest.approval_id) && <p>{r.comment}</p>}</li>)}</ol>}</PagedList> : <p className="text-muted">아직 승인·서명 기록이 없습니다.</p>}
      </section>
    </>}
  </section>
}
