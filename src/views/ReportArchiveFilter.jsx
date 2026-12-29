import { useEffect, useState } from 'react'
import { REPORT_ARCHIVE_PAGE_SIZE, REVIEW_CHANGED } from '../lib/api'
import { loadReportIndex, reportStatusLabels } from '../lib/oversight'
import { signedPdf } from '../lib/reportApproval'
import { archivedReportTitle } from '../lib/workflow'
import { useWorkflowQuery } from '../components/WorkflowUI'
import './ReportArchiveFilter.css'

const metrics = [
  ['pending_review', '검토 대기'],
  ['pending_final_approval', '최종 승인 대기'],
  ['approved', '최종 승인'],
  ['rejected', '반려'],
]

function matchesStatus(report, status) {
  const current = report.history?.workflow_status
  if (!status) return true
  if (status === 'rejected') return current === 'review_rejected' || current === 'final_rejected'
  if (status === 'approved') return !!signedPdf(report, report.history)
  return current === status
}

export function useReportArchive(plants, plantId, filter, skip, active, version) {
  const scope = filter.all ? plants : plants.filter(plant => plant.id === plantId)
  const index = useWorkflowQuery(signal => {
    if (!active) return null
    if (!scope.length) throw new Error('조회 가능한 발전소 목록을 확인해 주세요.')
    return loadReportIndex(scope, signal)
  }, [plants, plantId, filter.all, active, version], false, { pollWhileVisible: active, pollIntervalMs: 60000 })
  useEffect(() => {
    if (!active) return
    window.addEventListener(REVIEW_CHANGED, index.reload)
    return () => window.removeEventListener(REVIEW_CHANGED, index.reload)
  }, [active, index.reload])

  const rows = index.data
  if (!rows) return index
  const complete = rows.every(row => row.history &&
    (row.history.workflow_status !== 'approved' || signedPdf(row, row.history)))
  const totals = complete ? metrics.map(([status]) => rows.filter(row => matchesStatus(row, status)).length) : null
  const term = filter.search.trim().toLowerCase()
  const matches = rows.filter(row => matchesStatus(row, filter.status) &&
    [row.plantName, archivedReportTitle(row), row.period, row.file_name].some(value => value?.toLowerCase().includes(term)))
  const unavailable = !complete && !!filter.status
  const items = unavailable ? [] : matches.slice(skip, skip + REPORT_ARCHIVE_PAGE_SIZE)
  return { ...index, data: { items, total: unavailable ? null : matches.length, totals, complete } }
}

export default function ReportArchiveFilter({ filter, archive, onChange, multiplePlants }) {
  const [search, setSearch] = useState(filter.search)
  const [status, setStatus] = useState(filter.status)
  useEffect(() => {
    setSearch(filter.search)
    setStatus(filter.status)
  }, [filter.search, filter.status])
  const { data } = archive
  return <div className="report-archive-tools">
    <div className="archive-metrics" role="group" aria-label="보고서 상태별 요약">
      {metrics.map(([key, label], position) => <button type="button" key={key}
        aria-pressed={filter.status === key} disabled={!data?.complete}
        onClick={() => onChange({ ...filter, status: filter.status === key ? '' : key })}>
        <span>{label}</span>
        <strong>{archive.loading ? '조회 중' : data?.complete ? data.totals[position] + '건' : '집계 미제공'}</strong>
      </button>)}
    </div>
    {data && !data.complete && <div className="workflow-warning" role="alert">
      일부 승인 이력을 확인할 수 없어 상태별 건수를 표시할 수 없습니다.
      <button type="button" className="icon-btn" onClick={archive.reload}>다시 조회</button>
    </div>}
    <form className="workflow-actions" onSubmit={event => {
      event.preventDefault()
      onChange({ ...filter, search: search.trim(), status })
    }}>
      {multiplePlants && <select className="input" aria-label="보고서 검색 범위" value={filter.all ? 'all' : 'selected'}
        onChange={event => onChange({ ...filter, all: event.target.value === 'all' })}>
        <option value="selected">선택한 발전소</option>
        <option value="all">전체 발전소</option>
      </select>}
      <input className="input" type="search" aria-label="보고서 검색" placeholder="발전소명, 제목, 기간 또는 파일명"
        value={search} onChange={event => setSearch(event.target.value)} />
      <select className="input" aria-label="보고서 상태" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">전체 상태</option>
        {Object.entries(reportStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        <option value="rejected">반려 전체</option>
      </select>
      <button className="icon-btn" type="submit">검색</button>
      <button className="icon-btn" type="button" onClick={() => onChange({ search: '', status: '', all: filter.all })}>초기화</button>
    </form>
    {data && <p role="status">{filter.all ? '전체 발전소' : '선택한 발전소'} · {data.total == null ? '검색 결과 집계 미제공' : data.total + '건'}</p>}
  </div>
}
