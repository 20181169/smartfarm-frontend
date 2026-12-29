import { useApp } from '../../context/useApp'
import PagedList, { ListPagination } from '../../components/PagedList'
import { useEffect, useRef, useState } from 'react'
import { apiActivityReviews, apiFarmingActivity, apiArchivedReport, apiFarmingReport, apiGenerateFarmingReport, REPORT_ARCHIVE_PAGE_SIZE } from '../../lib/api'
import { countReportActivitiesInPeriod, workflowDate, workflowTime, archivedReportTitle } from '../../lib/workflow'
import { QueryStatus, MutationStatus, ReviewHistory, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import ReportArchiveFilter, { useReportArchive } from '../ReportArchiveFilter'
import ReportApproval from '../ReportApproval'
import { ArrowLeft, ChevronDown, ChevronRight, FileText, X } from 'lucide-react'
import RecordPhotos from './RecordPhotos'
import { Field, STATUS, button } from './WorkspaceShared'

export default function WorkspaceReports({ workspace: w }) {
  const preparing = w.view === 'prepare'
  const reviewId = w.params.get('report')
  const [created, setCreated] = useState('')
  const [filter, setFilter] = useState({ search: '', status: '', all: false })
  if (preparing) return <ReportPreparation workspace={w} onCreated={id => {
    setCreated(id)
    w.navigate({ view: null, report: id, offset: null })
    w.changed()
  }} />
  const offset = Number(w.params.get('offset'))
  const page = Number.isSafeInteger(offset) && offset > 0 ? Math.floor(offset / REPORT_ARCHIVE_PAGE_SIZE) + 1 : 1
  return <ReportArchive key={reviewId || 'list'} workspace={w} reviewId={reviewId} created={created} page={page} filter={filter} setFilter={setFilter} />
}

function ReportArchive({ workspace: w, reviewId, created, page, filter, setFilter }) {
  const skip = (page - 1) * REPORT_ARCHIVE_PAGE_SIZE
  const { backendPlants } = useApp()
  const source = w.params.get('reportPlant') || w.plantId
  const list = useReportArchive(backendPlants, w.plantId, filter, skip, !reviewId, w.version)
  const detail = useWorkflowQuery(async signal => {
    if (!reviewId) return null
    if (!backendPlants.some(plant => plant.id === source)) throw new Error('이 발전소의 보고서에 접근할 수 없습니다.')
    const item = await apiArchivedReport(source, reviewId, signal)
    return { items: [item] }
  }, [source, reviewId, w.version, backendPlants])
  const archive = reviewId ? detail : list
  const showList = () => w.navigate({ report: null, reportPlant: null })
  const showReport = item => w.navigate({ report: item.report_id, reportPlant: item.plant_id === w.plantId ? null : item.plant_id })
  const rows = archive.data?.items || []
  const total = archive.data?.total
  const lastPage = Math.max(1, Math.ceil(total / REPORT_ARCHIVE_PAGE_SIZE))
  useEffect(() => {
    if (!reviewId && Number.isInteger(total) && page > lastPage) w.navigate({ offset: (lastPage - 1) * REPORT_ARCHIVE_PAGE_SIZE || null })
  }, [reviewId, page, lastPage, w.navigate])
  if (reviewId) return <section className="fw-panel approval-page fw-report-page" aria-label="운영 보고서 보관함">
    <button type="button" className="approval-back" onClick={showList}><ArrowLeft size={16} />보고서 목록으로</button>
    <QueryStatus state={archive} />
    {rows.map(item => <article key={item.report_id} aria-label={'보관 보고서 ' + item.report_id}>
      {created === item.report_id && <p className="fw-notice">새로 생성한 보고서입니다.</p>}
      <p className="text-muted">{backendPlants.find(plant => plant.id === item.plant_id)?.name}</p>
      <ReportApproval standalone open reportId={item.report_id} report={item} refreshKey={w.version} onOpenPlan={() => item.plant_id === w.plantId ? w.go('records') : w.navigate({ tab: 'records', plant: item.plant_id, plan: null })} />
    </article>)}
  </section>
  return <section className="fw-panel fw-report-page" aria-label="운영 보고서 보관함">
    <div className="fw-panel-head"><div><h2>영농이행 보고서</h2>
      <p>{filter.all ? '조회 가능한 발전소 전체' : w.plant.name}</p></div>
      <div className="fw-actions">
        <button className={button(true)} onClick={() => w.navigate({ view: 'prepare' })}>{w.hasPermission('report:generate') ? '보고서 작성' : '기간별 이행 현황 조회'}</button>
      </div>
    </div>
    <ReportArchiveFilter filter={filter} archive={archive} multiplePlants={backendPlants.length > 1}
      onChange={next => {
        w.navigate({ offset: null })
        setFilter(next)
      }} />
    <QueryStatus state={archive} />
    {!archive.loading && !archive.error && total === 0 && page === 1 && <p>{filter.search || filter.status ? '검색 결과가 없습니다.' : '보관된 보고서가 없습니다.'}</p>}
    {rows.length > 0 && <div className="fw-archive-columns" aria-hidden="true"><span>보고서 제목</span><span>검토 상태</span><span>작업</span></div>}
    {rows.map(item =>
      <article className="fw-record fw-archive-row" key={item.report_id} aria-label={'보관 보고서 ' + item.report_id}>
        <div className="fw-archive-file">
          <h3><button className="fw-report-title" onClick={() => showReport(item)}>{archivedReportTitle(item)}</button></h3>
          <p>{item.plantName} · 보고 기간 {item.period}</p>
          <p>발행 {workflowTime(item.issued_at)}</p>
        </div>
        <ReportApproval archiveList reportId={item.report_id} report={item} refreshKey={w.version}
          onOpenChange={() => showReport(item)} />
      </article>)}
    {total > 0 && page <= lastPage && <ListPagination label="보고서 보관함" total={total}
      size={REPORT_ARCHIVE_PAGE_SIZE} page={page} onPageChange={n => w.navigate({ offset: (n - 1) * REPORT_ARCHIVE_PAGE_SIZE || null })} />}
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
  const plans = report.data?.plans || []
  const ready = current && !report.loading && !report.error && !!report.data
  const [selected, setSelected] = useState(null)
  const dialog = useRef(null)
  const canGenerate = w.hasPermission('report:generate')
  return <section className="fw-panel fw-report-preparation">
    <button type="button" className="approval-back" disabled={mutation.busy} onClick={() => w.go('reports')}>
      <ArrowLeft size={16} aria-hidden="true" />보고서 보관함으로
    </button>
    <header className="fw-prepare-heading">
      <div><h2>{canGenerate ? '영농이행 보고서 작성' : '기간별 영농이행 현황'}</h2><p>{w.plant.name}</p></div>
    </header>
    <div className="fw-prepare-overview">
      <section className="fw-prepare-period">
        <h3>보고 기간</h3>
        <form onSubmit={e => {
          e.preventDefault()
          if (valid && !mutation.busy) setQuery({ plant_id: w.plantId, from_date: from, to_date: to })
        }}>
          <Field label="시작일"><input required type="date" disabled={mutation.busy} value={from} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="종료일"><input required type="date" disabled={mutation.busy} min={from} value={to} onChange={e => setTo(e.target.value)} /></Field>
          <button className={button()} disabled={!valid || mutation.busy}>보고서 조회</button>
        </form>
        {!valid ? <p role="alert">시작일과 종료일을 확인해 주세요.</p> : !current && <p role="status">변경한 기간으로 조회해 주세요.</p>}
      </section>
      <section className="fw-prepare-summary" aria-label="조회 결과 요약">
        <h3>{canGenerate ? '발행 요약' : '조회 결과'}</h3>
        <p className="fw-summary-dates">조회 기간 {query.from_date} ~ {query.to_date}</p>
        <dl>
          <div><dt>대상 계획</dt><dd>{ready ? (report.data.total_plans ?? plans.length) + '건' : '—'}</dd></div>
          <div><dt>기간 내 확정 활동</dt><dd>{ready ? countReportActivitiesInPeriod(plans, from, to) + '건' : '—'}</dd></div>
          <div><dt>계획 전체 확정 활동</dt><dd>{ready && report.data.activity_summary?.confirmed_event_count != null ? report.data.activity_summary.confirmed_event_count + '건' : '—'}</dd></div>
        </dl>
        {canGenerate && <button className={button(true)} disabled={!ready || mutation.busy}
          onClick={() => mutation.run(() => apiGenerateFarmingReport(query), result => onCreated(result.report_id))}>
          <FileText size={16} aria-hidden="true" />{mutation.busy ? 'PDF 생성 중…' : '운영 PDF 보고서 생성'}
        </button>}
        <MutationStatus state={mutation} />
      </section>
      <div className="fw-prepare-content">
        <QueryStatus state={report} />
        {ready && <section className="fw-prepare-plans" aria-label="계획별 수행 기록">
          <h3>계획별 수행 기록</h3>
          <p>기간 내 활동은 한국 시간 기준 작업 시작일로 집계합니다. PDF에는 증빙 이미지가 최대 8장 포함됩니다. 미검수 후보 사진은 원본으로 표시되며 확정 탐지 통계에서 제외됩니다.</p>
          {plans.length === 0 && <p className="fw-empty">조회 기간에 해당하는 영농계획이 없습니다.</p>}
          <PagedList items={plans} label="기간별 이행 계획" key={from + to}>{pageItems => pageItems.map(plan => {
            const events = plan.matched_events || []
            const info = <><span className="fw-prepare-plan-title">{plan.title}</span>
              <span className="fw-prepare-plan-dates">{plan.planned_start_date} ~ {plan.planned_end_date}</span>
              <span className="fw-prepare-plan-count">수행 기록 {events.length}건</span></>
            if (!events.length) return <div key={plan.plan_id} className="fw-prepare-plan-line">{info}</div>
            return <details key={plan.plan_id} className="fw-prepare-plan">
              <summary className="fw-prepare-plan-line">{info}<ChevronDown size={16} aria-hidden="true" /></summary>
              <div className="fw-prepare-events">
                <PagedList items={events} label="보고서 수행 기록">{items => items.map(event => {
                  const day = workflowDate(event.started_at || event.event_started_at || null)
                  return <button key={event.event_id} type="button" disabled={!w.hasPermission('farming_activity:read')} aria-haspopup="dialog" onClick={() => {
                    setSelected({ id: event.event_id, plan: plan.title })
                    dialog.current.showModal()
                  }}>
                    <span>{event.title || event.event_title || '수행 기록'}{(event.event_status === 'cancelled' || event.is_valid_evidence === false) && ' · 이행 집계 제외'}</span>
                    <small>{day || '작업일 미등록'}{day && (day < from || day > to) && ' (조회 기간 밖)'}</small>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                })}</PagedList>
              </div>
            </details>
          })}</PagedList>
        </section>}
      </div>
    </div>
    <dialog className="fw-report-inspector" ref={dialog} onClose={() => setSelected(null)} aria-label="보고서 수행 기록 상세">
      <header><h3>수행 기록 상세</h3><button type="button" className={button()} onClick={() => dialog.current.close()}><X size={16} />닫기</button></header>
      {selected && <ReportRecord key={selected.id} selected={selected} workspace={w} />}
    </dialog>
  </section>
}

function ReportRecord({ selected, workspace: w }) {
  const record = useWorkflowQuery(async signal => {
    const item = await apiFarmingActivity(selected.id, signal)
    if (item.plant_id !== w.plantId) throw new Error('현재 발전소의 수행 기록이 아닙니다.')
    return item
  }, [selected.id, w.plantId])
  const activity = record.data
  return <><QueryStatus state={record} />{activity && <>
    <div className="fw-report-inspector-heading">
      <span className="fw-tag">{STATUS[activity.status] || activity.status}</span>
      <h2>{activity.title}</h2>
      <dl><div><dt>연결 계획</dt><dd>{selected.plan}</dd></div><div><dt>작업일</dt><dd>{workflowTime(activity.started_at)}</dd></div></dl>
    </div>
    <section><h3>수행 내용</h3><p className="fw-prewrap">{activity.description || '등록된 수행 내용이 없습니다.'}</p>
      {w.hasPermission('vision:read') && <RecordPhotos photos={activity.evidence || []} />}
    </section>
    <ReportRecordHistory id={selected.id} />
  </>}</>
}

function ReportRecordHistory({ id }) {
  const reviews = useWorkflowQuery(signal => apiActivityReviews(id, signal), [id])
  return <><QueryStatus state={reviews} />{reviews.data && <ReviewHistory items={reviews.data} />}</>
}
