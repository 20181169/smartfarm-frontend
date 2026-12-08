import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/useApp'
import { apiFarmingPlans, apiPlanSubmissions, apiFarmingActivities, apiEvidenceUsage, apiWorkflowContext, apiPlanMatches } from '../../lib/api'
import { QueryStatus, useWorkflowQuery } from '../../components/WorkflowUI'
import WorkspacePlans from './WorkspacePlans'
import WorkspaceGallery from './WorkspaceGallery'
import WorkspaceRecords from './WorkspaceRecords'
import WorkspaceReports from './WorkspaceReports'
import WorkspaceIssues from './WorkspaceIssues'
import { PlanSelect } from './WorkspaceShared'
import WorkspaceNavigation, { workspaceTab } from './WorkspaceNavigation'
import WorkspaceIntro from './WorkspaceIntro'
import ReviewerTasks, { hasReviewTasks } from '../../components/ReviewerTasks'

const readable = { plan: 'farming_plan:read', gallery: 'vision:read', records: 'farming_activity:read', reports: 'report:read', issues: 'plant:read' }

export default function FarmingWorkspaceLive() {
  const { plant, refreshBackend, backendPlants, hasPermission } = useApp()
  const [params, setParams] = useSearchParams()
  if (!plant?._backend && workspaceTab(params) === 'intro') {
    const go = tab => setParams(params.get('plan') ? { tab, plan: params.get('plan') } : { tab })
    return <div className="farming-workspace"><div className="fw-screen">
      <WorkspaceNavigation tab="intro" go={go} reviewer={hasReviewTasks(hasPermission)} />
      {hasReviewTasks(hasPermission) ? <ReviewerTasks /> : <WorkspaceIntro go={go} canOpen={key => hasPermission(readable[key])} />}
    </div></div>
  }
  if (!plant?._backend) return <div className="farming-workspace"><section className="fw-panel"><p role="status">{backendPlants.length ? '발전소 자료를 준비하고 있습니다.' : '접근 가능한 발전소를 불러오는 중이거나 등록된 발전소가 없습니다.'}</p>{!backendPlants.length && <button className="fw-button" onClick={refreshBackend}>발전소 조회 재시도</button>}</section></div>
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
  const events = useWorkflowQuery(signal => tab === 'records' && hasPermission('farming_activity:read') ? apiFarmingActivities(plantId, signal) : Promise.resolve([]), [plantId, version, tab], true,
    { pollWhileVisible: recordsList && hasPermission('farming_activity:read') })
  // A missing parameter uses the default plan; an empty one preserves explicit deselection.
  const planId = params.get('plan') ?? submissions.data?.[0]?.plans?.[0]?.plan_id ?? plans.data?.[0]?.plan_id ?? ''
  const plan = plans.data?.find(p => p.plan_id === planId && p.plant_id === plantId)
  const scopedList = recordsList && params.get('scope') === 'plan'
  const context = useWorkflowQuery(async signal => {
    if (tab !== 'records' || view === 'write' || view === 'assess' || !hasPermission('farming_plan:read') || !hasPermission('farming_match:read')) return null
    if (!scopedList) return apiWorkflowContext(plantId, signal)
    if (!plan) return null
    const links = await apiPlanMatches(plan.plan_id, signal)
    return { scopePlanId: plan.plan_id, matches: links.map(match => ({ ...match, plan })) }
  }, [plantId, version, tab, view, recordsList, scopedList, scopedList && plan?.plan_id], false, { pollWhileVisible: scopedList && !!plan })
  const evidenceActive = tab === 'gallery' && !params.has('evidence') && view !== 'upload'
  const usage = useWorkflowQuery(signal => evidenceActive && hasPermission('farming_activity:read') ? apiEvidenceUsage(plantId, signal) : Promise.resolve(new Map()), [plantId, version, evidenceActive])
  // This workspace is keyed by account and plant. Keep unfinished records apart by plan.
  const draft = drafts[planId] || {}
  const selection = draft.selection || []
  const editing = draft.editing
  const updateDraft = (update, id = planId) => setDrafts(previous => ({
    ...previous, [id]: { ...previous[id], ...update(previous[id] || {}) },
  }))
  const setSelection = update => updateDraft(current => ({
    selection: typeof update === 'function' ? update(current.selection || []) : update,
  }))
  const clearDraft = () => setDrafts(previous => {
    const next = { ...previous }
    delete next[planId]
    return next
  })
  const navigate = changes => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (changes.tab && changes.tab !== previous.get('tab')) {
      for (const key of ['view', 'activity', 'evidence', 'issueEvidence', 'report', 'offset', 'scope']) next.delete(key)
    }
    Object.entries(changes).forEach(([key, value]) => value == null || (value === '' && key !== 'plan') ? next.delete(key) : next.set(key, value))
    return next
  })
  const go = next => navigate({ tab: next, view: null, activity: null, evidence: null, issueEvidence: null, report: null, offset: null, scope: null, plan: planId || (next === 'plan' ? null : params.get('plan')) })
  const changed = () => setVersion(v => v + 1)
  const shared = { user, plant, plantId, hasPermission, plans, submissions, events, context, usage, selection, setSelection, editing, draft, updateDraft, clearDraft, view, plan, planId, params, navigate, go, changed, version }
  return <div className="farming-workspace"><div className="fw-screen">
    <WorkspaceNavigation tab={tab} go={go} reviewer={hasReviewTasks(hasPermission)} />
    {tab === 'records' && hasPermission(readable.records) && view === 'assess' &&
      <section className="fw-panel fw-live-context"><PlanSelect workspace={shared} onChange={id => navigate({ plan: id })} />
        {plan && <p className="fw-muted">이 계획의 작업 유형과 기간을 기준으로 합니다.</p>}<QueryStatus state={plans} />
      </section>}
    {tab !== 'intro' && !(tab === 'plan' && view === 'new-plan') && params.get('plan') && plans.data && !plan && <div className="fw-error" role="alert">이 발전소의 계획을 다시 선택해 주세요. <button className="fw-button" onClick={() => navigate({ plan: null, activity: null, evidence: null })}>이전 계획 선택 해제</button></div>}
    {tab === 'intro' && (hasReviewTasks(hasPermission) ? <ReviewerTasks /> : <WorkspaceIntro go={go} canOpen={key => hasPermission(readable[key])} />)}
    {tab !== 'intro' && (!hasPermission(readable[tab]) ? <section className="fw-panel"><p role="status">이 단계의 자료를 조회할 권한이 없습니다.</p></section> : <>
      {tab === 'plan' && <WorkspacePlans workspace={shared} />}
      {tab === 'gallery' && <WorkspaceGallery workspace={shared} />}
      {tab === 'records' && <WorkspaceRecords workspace={shared} />}
      {tab === 'reports' && <WorkspaceReports key={plan?.plan_id || ''} workspace={shared} />}
      {tab === 'issues' && <WorkspaceIssues workspace={shared} />}
    </>)}
    {tab !== 'intro' && <footer className="fw-footer"><span>현재 발전소: {plant.name} · {tab === 'issues' ? '현장 메모는 이 브라우저에 저장됩니다.' : '운영 기록은 서버에서 공유됩니다.'}</span></footer>}
  </div></div>
}
