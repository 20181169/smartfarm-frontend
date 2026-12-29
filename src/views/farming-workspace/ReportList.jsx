import { useEffect } from 'react'
import { CalendarDays, FileText, Plus } from 'lucide-react'
import { useApp } from '../../context/useApp'
import { reportReviewStage } from '../../lib/permissions'
import { actionableStage, signedPdf } from '../../lib/reportApproval'
import ReportArchiveFilter, { useReportArchive } from '../ReportArchiveFilter'
import { QueryStatus } from '../../components/WorkflowUI'
import { ListPagination } from '../../components/PagedList'
import { REPORT_ARCHIVE_PAGE_SIZE } from '../../lib/api'
import { archivedReportTitle, workflowClock, workflowDate } from '../../lib/workflow'
import Download from '../ReportDownload'
import ReportDecision from '../ReportDecision'
import { button } from './WorkspaceShared'
import './ReportList.css'

function ArchiveRow({ report, user, open }) {
  const { history } = report
  const latest = history?.latest
  const status = history?.workflow_status
  const stage = actionableStage(user, report, history)
  const action = stage === 'review' ? '보고서 검토' : stage === 'final' ? '최종 승인 대상 확인'
    : ({ approved: '승인 내역', review_rejected: '반려 내역', final_rejected: '반려 내역' }[status] || '상세 보기')
  const title = archivedReportTitle(report)
  const issued = report.issued_at || report.created_at
  return <article className="fw-archive-row" aria-label={'보관 보고서 ' + report.report_id}>
    <div className="fw-archive-file">
      <span className="fw-archive-icon"><FileText aria-hidden="true" size={24} /></span>
      <div><h3><button className="fw-report-title" onClick={open}>{title}</button></h3>
        <small>{report.plantName}</small></div>
    </div>
    <div className="fw-archive-period"><span className="fw-cell-label">보고 기간</span>
      <span>{report.period || '미등록'}</span>
    </div>
    <div className="fw-archive-issued"><span className="fw-cell-label">발행일</span>
      <time dateTime={issued}>{workflowDate(issued || null) || '미등록'}<small>{workflowClock(issued)}</small></time>
    </div>
    <div className="fw-archive-status"><ReportDecision status={status === 'approved' && !signedPdf(report, history) ? null : status} /></div>
    <div className="fw-archive-reviewer"><span className="fw-cell-label">검토자</span>
      <div>{latest?.reviewer_name || '—'}
        {latest?.signed_at && <small>{workflowDate(latest.signed_at)} {workflowClock(latest.signed_at)}</small>}
      </div>
    </div>
    <div className="fw-archive-actions">
      <button className={button(!!stage)} onClick={open}>{action}</button>
      <Download report={report} />
    </div>
  </article>
}

export default function ReportList({ workspace: w }) {
  const { backendPlants } = useApp()
  const { navigate, params, plantId, user } = w
  const selected = params.get('filter')
  const filter = { all: params.get('range') === 'all', search: params.get('search') || '',
    status: selected === 'pending' ? 'pending_review' : selected === 'all' ? '' : selected || '' }
  const offset = Number(params.get('offset'))
  const size = REPORT_ARCHIVE_PAGE_SIZE
  const page = Number.isSafeInteger(offset) && offset > 0 ? Math.floor(offset / size) + 1 : 1
  const archive = useReportArchive(backendPlants, plantId, filter, (page - 1) * size, true, w.version)
  const { items = [], total } = archive.data || {}
  const current = Math.min(page, Math.max(1, Math.ceil(total / size)))
  const reviewer = reportReviewStage(user)
  const canCreate = w.hasPermission('report:generate')
  useEffect(() => {
    if (total != null && current !== page) navigate({ offset: (current - 1) * size || null }, { replace: true })
  }, [total, current, page, size, navigate])
  return <section className="fw-panel fw-report-page fw-archive" aria-label="운영 보고서 보관함">
    <header className="fw-panel-head">
      <div><h2>{reviewer === 'final' ? '보고서 최종 승인' : reviewer ? '보고서 검토·서명' : '영농이행 보고서'}</h2><p>{w.plant.name}</p></div>
      <button className={button(canCreate)} onClick={() => navigate({ view: 'prepare' })}>
        {canCreate ? <Plus size={19} aria-hidden="true" /> : <CalendarDays size={18} aria-hidden="true" />}
        {canCreate ? '보고서 작성' : '기간별 이행 현황 조회'}
      </button>
    </header>
    <ReportArchiveFilter filter={filter} archive={archive} multiplePlants={backendPlants.length > 1}
      onChange={next => navigate({ filter: next.status || null, range: next.all ? 'all' : null,
        search: next.search || null, offset: null })} />
    <QueryStatus state={archive} />
    {total === 0 && !archive.loading && <p role="status">{filter.status || filter.search ? '조건에 맞는 보고서가 없습니다.' : '보관된 보고서가 없습니다.'}</p>}
    {total > 0 && <>
      <div className="fw-archive-columns" aria-hidden="true">
        <span>보고서 제목</span><span>보고 기간</span><span>발행일</span><span>검토 상태</span><span>검토자</span><span>작업</span>
      </div>
      <div className="fw-archive-rows">
        {items.map(row => <ArchiveRow key={row.report_id} report={row} user={user}
          open={() => navigate({ report: row.report_id, reportPlant: row.plant_id === plantId ? null : row.plant_id })} />)}
      </div>
      <ListPagination label="보고서 보관함" total={total} size={size} page={current}
        onPageChange={n => navigate({ offset: (n - 1) * size || null })} />
    </>}
  </section>
}
