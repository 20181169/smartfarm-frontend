import { ReviewQueue } from '../../components/ReviewQueue'
import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/useApp'
import { apiFarmingPlans, apiPlanSubmissions, apiFarmingActivities, apiEvidenceUsage } from '../../lib/api'
import { QueryStatus, useWorkflowQuery } from '../../components/WorkflowUI'
import WorkspacePlans from './WorkspacePlans'
import WorkspaceGallery from './WorkspaceGallery'
import WorkspaceRecords from './WorkspaceRecords'
import WorkspaceReports from './WorkspaceReports'
import WorkspaceIssues from './WorkspaceIssues'
import WorkspaceAssessment from './WorkspaceAssessment'
import { workspaceTab } from './WorkspaceNavigation'
import WorkspaceIntro from './WorkspaceIntro'
import ReviewerTasks, { hasReviewTasks } from '../../components/ReviewerTasks'

const readable = { assessment: 'farming_assessment:read', plan: 'farming_plan:read', gallery: 'vision:read', records: 'farming_activity:read', reports: 'report:read', issues: 'plant:read' }

export default function FarmingWorkspaceLive() {
  const { user, plant, refreshBackend, backendPlants, hasPermission } = useApp()
  const [params, setParams] = useSearchParams()
  if (!plant?._backend && params.get('tab') !== 'start' && workspaceTab(params) === 'intro') {
    const go = tab => setParams(params.get('plan') ? { tab, plan: params.get('plan') } : { tab })
    return <div className="farming-workspace fw-live"><div className="fw-screen">
      {hasReviewTasks(user) ? <ReviewerTasks /> : <WorkspaceIntro go={go} canOpen={key => hasPermission(readable[key])} />}
    </div></div>
  }
  if (!plant?._backend) return <div className="farming-workspace fw-live"><section className="fw-panel"><p role="status">{backendPlants.length ? '발전소 자료를 준비하고 있습니다.' : '접근 가능한 발전소를 불러오는 중이거나 등록된 발전소가 없습니다.'}</p>{!backendPlants.length && <button className="fw-button" onClick={refreshBackend}>발전소 조회 재시도</button>}</section></div>
  return <LiveWorkspace />
}
function LiveWorkspace() {
  const { user, plant, plantId, hasPermission } = useApp()
  const [params, setParams] = useSearchParams()
  const tab = workspaceTab(params)
  const view = params.get('view')
  const [drafts, setDrafts] = useState({})
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setVersion(v => v + 1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const plans = useWorkflowQuery(signal => hasPermission('farming_plan:read') ? apiFarmingPlans(plantId, signal) : Promise.resolve([]), [plantId, version], true)
  const submissions = useWorkflowQuery(signal => hasPermission('farming_plan:read') ? apiPlanSubmissions(plantId, signal) : Promise.resolve([]), [plantId, version], true)
  const recordsList = tab === 'records' && !view && !params.has('activity')
  // A missing parameter uses the default plan; an empty one preserves explicit deselection.
  const planId = params.get('plan') ?? submissions.data?.[0]?.plans?.[0]?.plan_id ?? plans.data?.[0]?.plan_id ?? ''
  const plan = plans.data?.find(p => p.plan_id === planId && p.plant_id === plantId)
  const scopedList = recordsList && params.get('scope') === 'plan'
  const filterPlan = scopedList ? planId : undefined
  const events = useWorkflowQuery(signal => {
    if (!recordsList || !hasPermission('farming_activity:read') || scopedList && !filterPlan) return Promise.resolve([])
    return apiFarmingActivities(plantId, signal, filterPlan)
  }, [plantId, version, recordsList, scopedList, filterPlan], false, { pollWhileVisible: recordsList })
  const evidenceActive = tab === 'gallery' && view !== 'upload'
  const usage = useWorkflowQuery(signal => evidenceActive && hasPermission('farming_activity:read') ? apiEvidenceUsage(plantId, signal) : Promise.resolve(new Map()), [plantId, version, evidenceActive])
  // This workspace is keyed by account and plant. Keep unfinished records apart by plan.
  const draft = drafts[planId] || {}
  const selection = draft.selection || []
  const editing = draft.editing
  const updateDraft = (update, id = planId) => setDrafts(previous => ({
    ...previous, [id]: { ...previous[id], ...update(previous[id] || {}) },
  }))
  const clearDraft = () => setDrafts(previous => {
    const next = { ...previous }
    delete next[planId]
    return next
  })
  const navigate = (changes, options) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (changes.tab && changes.tab !== previous.get('tab')) {
      for (const key of ['view', 'activity', 'evidence', 'issueEvidence', 'report', 'offset', 'scope', 'attach', 'from', 'to', 'filter', 'range', 'search', 'reportPlant', 'queue', 'origin', 'pick', 'periodPicker']) next.delete(key)
    }
    Object.entries(changes).forEach(([key, value]) => value == null || (value === '' && key !== 'plan') ? next.delete(key) : next.set(key, value))
    if (changes.view !== undefined && changes.view !== 'prepare') {
      next.delete('from')
      next.delete('to')
    }
    return next
  }, options)
  const go = next => navigate({ tab: next, view: null, activity: null, evidence: null, issueEvidence: null, report: null, offset: null, scope: null, plan: planId || (next === 'plan' ? null : params.get('plan')) })
  const changed = () => setVersion(v => v + 1)
  const shared = { user, plant, plantId, hasPermission, plans, submissions, events, usage, selection, editing, draft, updateDraft, clearDraft, view, plan, planId, params, navigate, go, changed, version }
  const reviewer = hasReviewTasks(user)
  if (params.get('tab') === 'start') {
    const canRead = hasPermission(readable.plan) && hasPermission(readable.records)
    if (canRead && (plans.loading || plans.error)) return <section className="fw-panel"><QueryStatus state={plans} /></section>
    const hasPlan = canRead && plans.data?.some(p => p.plant_id === plantId && p.status === 'scheduled')
    const intro = reviewer ? '?tab=intro&view=usage' : '?tab=intro'
    return <Navigate replace to={{ search: hasPlan ? '?tab=records' : intro }} />
  }
  const queue = params.get('queue')
  if ((queue === 'draft' && tab === 'records') || (tab === 'reports' && ['pending_review', 'pending_final_approval'].includes(queue))) {
    return <ReviewQueue filter={queue} />
  }
  const reviewerHome = reviewer && !(tab === 'intro' && view === 'usage')
  return <div className="farming-workspace fw-live"><div className="fw-screen">
    {tab !== 'intro' && !(tab === 'plan' && view === 'new-plan') && params.get('plan') && plans.data && !plan && <div className="fw-error" role="alert">이 발전소의 계획을 다시 선택해 주세요. <button className="fw-button" onClick={() => navigate({ plan: null, activity: null, evidence: null })}>이전 계획 선택 해제</button></div>}
    {tab === 'intro' && (reviewerHome ? <ReviewerTasks /> : <WorkspaceIntro go={go} canOpen={key => hasPermission(readable[key])} />)}
    {tab !== 'intro' && (!hasPermission(readable[tab]) || (tab === 'assessment' && !hasPermission(readable.plan)) ? <section className="fw-panel"><p role="status">이 단계의 자료를 조회할 권한이 없습니다.</p></section> : <>
      {tab === 'assessment' && <WorkspaceAssessment key={planId} workspace={shared} />}
      {tab === 'plan' && <WorkspacePlans workspace={shared} />}
      {tab === 'gallery' && <WorkspaceGallery workspace={shared} />}
      {tab === 'records' && <WorkspaceRecords workspace={shared} />}
      {tab === 'reports' && <WorkspaceReports workspace={shared} />}
      {user.source !== 'preview' && tab === 'issues' && <WorkspaceIssues workspace={shared} />}
    </>)}
  </div></div>
}
