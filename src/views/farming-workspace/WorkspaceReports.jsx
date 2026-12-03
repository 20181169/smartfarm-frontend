import { useState } from 'react'
import { apiArchivedReport, apiFarmingReport, apiGenerateFarmingReport, apiReportArchive } from '../../lib/api'
import { countReportActivitiesInPeriod, workflowDate } from '../../lib/workflow'
import { QueryStatus, MutationStatus, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import ReportApproval from '../ReportApproval'
import Download from '../ReportDownload'
import { Field, button } from './WorkspaceShared'

export default function WorkspaceReports({ workspace: w }) {
  const preparing = w.view === 'prepare'
  const reviewId = w.params.get('report')
  const [created, setCreated] = useState('')
  if (preparing) return <ReportPreparation workspace={w} onCreated={id => {
    setCreated(id)
    w.navigate({ view: null, report: id, offset: null })
    w.changed()
  }} />
  return <ReportArchive key={reviewId || 'list'} workspace={w} reviewId={reviewId} created={created} />
}

function ReportArchive({ workspace: w, reviewId, created }) {
  const skip = Math.max(0, Number.parseInt(w.params.get('offset'), 10) || 0)
  const archive = useWorkflowQuery(async signal => {
    if (!reviewId) return apiReportArchive(w.plantId, skip, signal)
    const item = await apiArchivedReport(w.plantId, reviewId, signal)
    return { items: [item] }
  }, [w.plantId, skip, reviewId, w.version], true, { pollWhileVisible: !reviewId })
  const showList = () => w.navigate({ report: null })
  const rows = archive.data?.items || []
  return <section className="fw-panel" aria-label="운영 보고서 보관함">
    <div className="fw-panel-head"><h2>보고서 검토·서명·다운로드</h2>
      {!reviewId && <div className="fw-actions">
        <button className={button(true)} onClick={() => w.navigate({ view: 'prepare' })}>{w.hasPermission('report:generate') ? '기간 조회·보고서 작성' : '기간별 이행 현황 조회'}</button>
        <button className={button()} onClick={archive.reload}>보고서 보관함 새로고침</button>
      </div>}
    </div>
    <p className="fw-muted">{reviewId ? '선택한 파일의 원문과 승인 이력을 확인하세요.' : '현재 발전소에 보관된 전체 기간의 보고서입니다.'}</p>
    <QueryStatus state={archive} />
    {!archive.loading && !archive.error && !rows.length && <p>보관된 보고서가 없습니다.</p>}
    {rows.map(item =>
      <article className="fw-record" key={item.report_id} aria-label={'보관 보고서 ' + item.report_id}>
        <span className="fw-tag">{item.period}</span><h3>{item.file_name}</h3>
        {created === item.report_id && <p className="fw-notice">새로 생성한 보고서입니다.</p>}
        <Download report={item} />
        <ReportApproval reportId={item.report_id} report={item} refreshKey={w.version}
          open={reviewId === item.report_id} onOpenChange={open => w.navigate({ report: open ? item.report_id : null })}
          onOpenPlan={() => w.go('records')} />
      </article>)}
    {reviewId && archive.error &&
      <button className={button()} onClick={showList}>전체 보관 목록 보기</button>}
    {!reviewId && (archive.data?.total > 20 || skip > 0) && <div className="fw-actions">
      <button className={button()} disabled={!skip || archive.loading} onClick={() => w.navigate({ offset: Math.max(0, skip - 20) })}>이전 보고서</button>
      <span>{Math.floor(skip / 20) + 1} 페이지</span>
      <button className={button()} disabled={archive.loading || skip + 20 >= archive.data?.total} onClick={() => w.navigate({ offset: skip + 20 })}>다음 보고서</button>
    </div>}
  </section>
}

function ReportPreparation({ workspace: w, onCreated }) {
  const [from, setFrom] = useState(w.plan?.planned_start_date || workflowDate().slice(0, 7) + '-01')
  const [to, setTo] = useState(w.plan?.planned_end_date || workflowDate())
  const [query, setQuery] = useState({ plant_id: w.plantId, from_date: from, to_date: to })
  const report = useWorkflowQuery(signal => apiFarmingReport(query, signal), [query, w.version])
  const mutation = useWorkflowMutation()
  const current = query.from_date === from && query.to_date === to
  const valid = !!from && !!to && from <= to
  return <section className="fw-panel">
    <div className="fw-panel-head"><h2>기간별 영농이행 보고서</h2>
      <button className={button()} disabled={mutation.busy} onClick={() => w.go('reports')}>보고서 보관함으로</button>
    </div>
    <form className="fw-filters" onSubmit={e => {
      e.preventDefault()
      if (valid) setQuery({ plant_id: w.plantId, from_date: from, to_date: to })
    }}>
      <Field label="운영 보고서 시작일"><input required type="date" disabled={mutation.busy} value={from} onChange={e => setFrom(e.target.value)} /></Field>
      <Field label="운영 보고서 종료일"><input required type="date" disabled={mutation.busy} min={from} value={to} onChange={e => setTo(e.target.value)} /></Field>
      <button className={button()} disabled={!valid || mutation.busy}>보고서 조회</button>
    </form>
    {!valid ? <p role="alert">시작일과 종료일을 확인해 주세요.</p> : !current && <p role="status">변경한 기간으로 보고서를 조회해 주세요.</p>}
    <QueryStatus state={report} />
    {current && report.data && !report.loading && !report.error && <>
      <p className="fw-guide-note">조회 기간 {from} ~ {to} · 계획 {report.data.total_plans ?? report.data.plans?.length ?? 0}건</p>
      <p>기간 내 확정 활동 <strong>{countReportActivitiesInPeriod(report.data.plans, from, to)}건</strong> · 대상 계획의 전체 확정 활동 <strong>{report.data.activity_summary?.confirmed_event_count ?? '—'}건</strong></p>
      <p className="fw-muted">기간 내 실적은 한국 시간 작업 시작일을 기준으로 집계합니다.</p>
      {report.data.plans?.map(plan => <article className="fw-record" key={plan.plan_id}>
        <h3>{plan.title}</h3><p>{plan.planned_start_date} ~ {plan.planned_end_date}</p>
        {plan.matched_events?.map(event => {
          const day = workflowDate(event.started_at || event.event_started_at || null)
          return <button key={event.event_id} className={button()}
            onClick={() => w.navigate({ tab: 'records', plan: plan.plan_id, activity: event.event_id })}>
            {day || '작업일 미등록'}{day && (day < from || day > to) && ' (조회 기간 밖)'} · {event.title || event.event_title || '수행 기록'} · 사진·검토 확인
          </button>
        })}
      </article>)}
      {w.hasPermission('report:generate') && <button className={button(true)} disabled={mutation.busy}
        onClick={() => mutation.run(() => apiGenerateFarmingReport(query), result => onCreated(result.report_id))}>
        {mutation.busy ? 'PDF 생성 중…' : '운영 PDF 보고서 생성'}
      </button>}
    </>}
    <MutationStatus state={mutation} />
  </section>
}
