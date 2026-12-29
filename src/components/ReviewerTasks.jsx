import { Link } from 'react-router-dom'
import { ChevronRight, ClipboardCheck, FileCheck2 } from 'lucide-react'
import { reportReviewStage, hasPermission } from '../lib/permissions'
import { useApp } from '../context/useApp'
import { apiFarmingActivities } from '../lib/api'
import { useWorkflowQuery } from './WorkflowUI'

const tasks = [
  { tab: 'records', read: 'farming_activity:read', review: 'farming_activity:review', title: '수행 기록 검토', description: '작업 내용과 첨부 사진을 확인하고 확정하거나 보완을 요청합니다.', icon: ClipboardCheck },
  { tab: 'reports', read: 'report:read', title: '보고서 검토·서명', description: '발행된 보고서 원문과 승인·반려 이력을 확인합니다.', icon: FileCheck2 },
]

function availableTasks(user) {
  return tasks.filter(task => task.tab === 'reports' ? reportReviewStage(user)
    : hasPermission(user, task.read) && hasPermission(user, task.review))
}

export function hasReviewTasks(user) {
  return availableTasks(user).length > 0
}

function PendingCount({ plantId }) {
  const state = useWorkflowQuery(signal => apiFarmingActivities(plantId, signal), [plantId], false, { pollWhileVisible: true })
  if (state.error) return <span>건수 확인 필요</span>
  if (!state.data) return <span>건수 조회 중</span>
  return <span>대기 {state.data.filter(row => row.status === 'draft').length}건</span>
}

export default function ReviewerTasks() {
  const { user, plant, plantId } = useApp()
  const available = availableTasks(user)
  if (user?.source !== 'api' || !available.length) return null
  return <section className="card reviewer-tasks" aria-label="현장관리자 검토 업무">
    <header><h2>영농 검수 업무</h2>{plant?._backend && <p className="text-muted">{plant.name}</p>}</header>
    <div className="reviewer-task-grid">{available.map(({ tab, title, description, icon: Icon }) =>
      <Link key={tab} className="reviewer-task" to={'/farming-workspace?tab=' + tab}>
        <Icon size={22} aria-hidden="true" /><div><strong>{tab === 'reports' && reportReviewStage(user) === 'final' ? '보고서 최종 승인' : title}</strong>{tab === 'records' && plant?._backend
          ? <PendingCount key={plantId} plantId={plantId} />
          : <p>{description}</p>}</div><ChevronRight size={16} aria-hidden="true" />
      </Link>)}</div>
  </section>
}
