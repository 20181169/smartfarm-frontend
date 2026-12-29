import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { apiAssessmentStatus } from '../lib/api'
import { farmingPath } from '../lib/farmingRoutes'
import { workflowDate } from '../lib/workflow'
import { QueryStatus, useWorkflowQuery } from './WorkflowUI'
import PagedList from './PagedList'

export default function AssessmentQueue({ plantId, plantName }) {
  const year = workflowDate().slice(0, 4)
  const state = useWorkflowQuery(signal => apiAssessmentStatus(plantId, year, signal),
    [plantId, year], false, { pollWhileVisible: true, pollIntervalMs: 60000 })
  const queue = state.data?.filter(row => row.phase === 'review_required' &&
    row.plan_status === 'scheduled' && !row.final_assessment)
    .sort((a, b) => a.planned_end_date.localeCompare(b.planned_end_date))
  return <section className="card assessment-queue" aria-label="평가 대기 계획">
    <div className="card-header"><h2 className="card-title">평가 대기 {queue && ` ${queue.length}건`}</h2>
      <span className="text-muted">{year}년 · {plantName}</span></div>
    <QueryStatus state={state} />
    {queue?.length === 0 && <p>평가를 기다리는 작업 계획이 없습니다.</p>}
    <PagedList items={queue} label="평가 대기 계획" size={5}>{rows => rows.map(row =>
      <Link className="assessment-queue-row" key={row.plan_id}
        to={farmingPath('assessment', { plant: plantId, plan: row.plan_id })}>
        <strong>{row.title}</strong>
        <span>{row.planned_start_date} ~ {row.planned_end_date}</span>
        <span>유효 기록 {row.valid_event_count}건</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    )}</PagedList>
  </section>
}
