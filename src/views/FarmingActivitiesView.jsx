import ActivityReviewPanel from './ActivityReviewPanel'
import { usesActivityReview } from '../lib/permissions'
import PagedList from '../components/PagedList'
import { ReviewQueue } from '../components/ReviewQueue'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../context/useApp'
import {
  apiAssessmentPlants, apiFarmingActivities, apiFarmingActivity, apiActivityReviews,
  apiCreateActivity, apiResubmitActivity, apiReviewActivity, apiAvailableEvidence,
  apiWorkflowContext, apiFarmingPlan, apiPlanMatches, apiMatchActivity,
} from '../lib/api'
import { useWorkflowQuery, useWorkflowMutation, QueryStatus, MutationStatus, ReviewHistory } from '../components/WorkflowUI'
import FarmingWorkflow, { ActivityTypeSelect, PlanSummary } from '../components/FarmingWorkflow'
import {
  workflowTime, workflowStates, activityPayload, canResubmitActivity,
  activityTypeLabel, activityStartFromEvidence, eligibleEvidenceStatus, planActivityIssues, workflowPath, workflowDate,
} from '../lib/workflow'
import { confirmActivityAndLink } from '../lib/activityReview'
import ActivityEvidence from './ActivityEvidence'

const reviewApi = { getActivity: apiFarmingActivity, getPlan: apiFarmingPlan, confirm: apiReviewActivity, getMatches: apiPlanMatches, link: apiMatchActivity }
const planOption = plan => `${plan.title} · ${activityTypeLabel(plan.activity_type)} · ${plan.planned_start_date} ~ ${plan.planned_end_date}`

function ActivityForm({ plantId, activity, plans, initialPlan, analysisId, onDone, onCancel, onBusy }) {
  const { hasPermission } = useApp()
  const canWrite = activity ? canResubmitActivity(hasPermission, activity) : hasPermission('farming_activity:create')
  const allowed = canWrite && hasPermission('vision:read') && hasPermission('farming_activity:read')
  const [selected, setSelected] = useState(() => activity?.evidence?.map(e => e.analysis_id) || (analysisId ? [analysisId] : []))
  const [planId, setPlanId] = useState(activity ? activity.plan_id || '' : initialPlan?.status === 'scheduled' ? initialPlan.plan_id : '')
  const evidence = useWorkflowQuery(signal => allowed ? apiAvailableEvidence(plantId, activity?.event_id, signal, planId) : Promise.resolve([]), [plantId, planId, activity?.event_id, allowed])
  const plan = plans.find(p => p.plan_id === planId)
  const [type, setType] = useState(activity?.activity_type || plan?.activity_type || 'machinery_work')
  const [title, setTitle] = useState(activity?.title || (plan ? `${plan.title} 작업` : ''))
  const mutation = useWorkflowMutation()
  useEffect(() => { onBusy(mutation.busy); return () => onBusy(false) }, [mutation.busy, onBusy])
  const selectedRows = (evidence.data || []).filter(row => selected.includes(row.analysis_id))
  const startedAt = activityStartFromEvidence(selectedRows)
  const issues = plan && selected.length ? planActivityIssues(plan, { plant_id: plantId, activity_type: type, started_at: startedAt }) : []
  const unavailable = evidence.data && selected.some(id => !evidence.data.some(e => e.analysis_id === id))
  function selectPlan(id) {
    setPlanId(id)
    const next = plans.find(p => p.plan_id === id)
    if (next) { setType(next.activity_type); if (!title) setTitle(`${next.title} 작업`) }
  }
  function submit(e) {
    e.preventDefault()
    if (!allowed || !evidence.data || (planId && plan?.status !== 'scheduled') || issues.length || unavailable) return
    const values = { ...Object.fromEntries(new FormData(e.currentTarget)), activity_type: type }
    mutation.run(async () => {
      const body = activityPayload(values, selected, activity ? undefined : plantId, planId)
      try { return await (activity ? apiResubmitActivity(activity.event_id, body) : apiCreateActivity(body)) }
      catch (e) { if ([0, 404, 409].includes(e.status) || e.status >= 500) evidence.reload(); throw e }
    }, a => onDone(a, planId))
  }
  return <section className="card" aria-label={activity ? '영농활동 수정 및 재제출' : '영농활동 등록'}>
    <h3>{activity ? '영농활동 수정 및 재제출' : '영농활동 등록'}</h3>
    {activity?.rejection && <div className="workflow-error"><b>반려 사유</b><p className="workflow-copy">{activity.rejection.comment || '등록된 반려 의견이 없습니다.'}</p><small>{workflowTime(activity.rejection.reviewed_at)}</small></div>}
    {activity && <p className="workflow-next">수정 후 다시 검토 요청합니다. 기존 검토 이력은 유지됩니다.</p>}
    {!allowed ? <p>활동 작성과 증빙 조회 권한을 확인해 주세요.</p> : <form className="workflow-form" onSubmit={submit}><fieldset disabled={mutation.busy}>
      <label>작성 기준 계획<select aria-label="작성 기준 계획" value={planId} disabled={!!activity} onChange={e => selectPlan(e.target.value)}><option value="">계획 미지정으로 작성</option>{plans.filter(p => p.status === 'scheduled' || p.plan_id === activity?.plan_id).map(p => <option key={p.plan_id} value={p.plan_id}>{planOption(p)}</option>)}</select></label>
      {plan && <><PlanSummary plan={plan} /><p className="text-muted">선택한 계획으로 작업 유형과 기간을 확인합니다. 검수자가 승인하면 이 계획에 자동 연결됩니다.</p></>}
      <label>작업 유형<ActivityTypeSelect aria-label="활동 작업 유형" name="activity_type" value={type} disabled={!!plan} onChange={e => setType(e.target.value)} /></label>
      <label>활동 제목<input aria-label="활동 제목" name="title" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="예: 트랙터 경운 작업" /></label>
      <label>활동 설명<textarea aria-label="활동 설명" name="description" maxLength={4000} rows={4} defaultValue={activity?.description || ''} placeholder="작업 내용과 검토에 필요한 설명을 입력하세요. (선택)" /></label>
      <div><h4>AI 증빙 선택</h4><p className="text-muted">{planId ? '다른 활동에 사용되지 않은 후보·확정 증빙을' : '다른 활동에 사용되지 않은 확정 증빙을'} 최대 100개 선택할 수 있습니다. 활동일은 선택한 증빙 중 가장 이른 시각을 기준으로 정해집니다.</p>
        <QueryStatus state={evidence} />
        {evidence.data && <>
          {unavailable && <div className="workflow-warning" role="alert">선택한 증빙 중 현재 사용할 수 없는 항목이 있습니다. <button type="button" className="icon-btn" onClick={() => setSelected(v => v.filter(id => evidence.data.some(e => e.analysis_id === id)))}>사용 불가 증빙 해제</button></div>}
          <div className="workflow-evidence">{evidence.data.length ? <PagedList items={evidence.data} label="첨부 증빙">{pageItems => pageItems.map(row => <div key={row.analysis_id}>
            <label className="workflow-evidence-choice"><input type="checkbox" aria-label={`증빙 ${row.analysis_id}`} checked={selected.includes(row.analysis_id)} onChange={e => setSelected(v => e.target.checked ? [...v, row.analysis_id] : v.filter(id => id !== row.analysis_id))} /><span>{workflowTime(row.captured_at || row.analyzed_at)} · {workflowStates[row.status]}<small>탐지 {row.detection_count}건 · {row.model_id}</small></span></label><ActivityEvidence id={row.analysis_id} status={row.status} />
          </div>)}</PagedList> : <p>선택 가능한 증빙이 없습니다. <Link to={workflowPath('/cctv', { plantId, planId })}>AI 증빙 화면에서 준비하기</Link></p>}</div>
        </>}
      </div>
      <div className="workflow-next">선택한 증빙 <b>{selected.length}건</b>{startedAt && <> · 활동일 <b>{workflowDate(startedAt)}</b></>}{plan && !issues.length && selected.length > 0 && <> · 선택한 계획의 유형·기간과 일치합니다.</>}</div>
      {issues.length > 0 && <div className="workflow-warning" role="alert">{issues.map(issue => <p key={issue}>{issue}</p>)}<p>계획 또는 증빙을 다시 선택해 주세요.</p></div>}
      <div className="workflow-actions"><button className="btn-primary" type="submit" disabled={!evidence.data || (planId && plan?.status !== 'scheduled') || !selected.length || selected.length > 100 || unavailable || !!issues.length}>{mutation.busy ? '처리 중…' : activity ? '수정 후 재제출' : '활동 제출'}</button><button type="button" className="icon-btn" onClick={onCancel}>닫기</button></div>
    </fieldset></form>}<MutationStatus state={mutation} />
  </section>
}

function ActivityDetail({ id, plantId, refresh, context, contextState, contextPlan, onChanged, onEdit, onBusy }) {
  const { hasPermission } = useApp()
  const panel = useRef(null), shown = useRef(false)
  const state = useWorkflowQuery(async signal => {
    const activity = await apiFarmingActivity(id, signal)
    if (activity.plant_id !== plantId || activity.event_id !== id) throw new Error('현재 발전소의 수행 기록이 아닙니다.')
    const reviews = await apiActivityReviews(id, signal)
    return { activity, reviews }
  }, [id, plantId, refresh])
  const mutation = useWorkflowMutation()
  const [comment, setComment] = useState(''), [planId, setPlanId] = useState('')
  const [partial, setPartial] = useState(false), [notice, setNotice] = useState('')
  useEffect(() => { onBusy(mutation.busy); return () => onBusy(false) }, [mutation.busy, onBusy])
  const a = state.data?.activity
  useEffect(() => {
    if (a && !shown.current) { shown.current = true; panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  }, [a])
  const linked = context?.matches.find(m => m.event_id === id)
  const candidates = a ? (context?.plans || []).filter(p => !planActivityIssues(p, a).length) : []
  useEffect(() => {
    if (a && contextPlan && !planActivityIssues(contextPlan, a).length) setPlanId(previous => previous || contextPlan.plan_id)
  }, [a?.event_id, contextPlan?.plan_id])
  const canMatch = hasPermission('farming_match:update')
  const bound = !!a?.plan_id
  const canLink = !bound && a?.status === 'confirmed' && canMatch && context && !linked
  const badEvidence = a?.evidence.some(ev => !eligibleEvidenceStatus(ev.vision_status, a.plan_id))
  const rejection = state.data?.reviews.find(r => r.new_status === 'cancelled')
  const selectedPlanValid = candidates.some(p => p.plan_id === planId)
  async function review(e) {
    e.preventDefault()
    if (!canLink || !selectedPlanValid || badEvidence) return
    setNotice('')
    mutation.run(async () => {
      try {
        return await confirmActivityAndLink({ eventId: id, planId, comment: comment.trim() }, reviewApi)
      } catch (error) {
        if ([0, 404, 409].includes(error.status) || error.status >= 500) { state.reload(); onChanged() }
        if (error.activityConfirmed) { setPartial(true); state.reload(); onChanged() }
        throw error
      }
    }, () => {
      setNotice('계획에 연결했습니다. 계획평가에서 이행 현황을 확인하세요.')
      setPartial(false)
      setComment('')
      state.reload()
      onChanged()
    })
  }
  return <section ref={panel} className="card workflow-review-panel" aria-label="영농활동 상세"><QueryStatus state={state} />{a && <>
    <div className="workflow-card-heading"><h3>{a.title}</h3><div className="workflow-actions"><span className="badge badge-neutral">{workflowStates[a.status] || '상태 확인 필요'}</span></div></div>
    {a.status === 'cancelled' && <div className="workflow-error"><b>반려 사유</b><p>{rejection?.comment || '등록된 반려 의견이 없습니다.'}</p>{rejection && <small>{workflowTime(rejection.reviewed_at)}</small>}</div>}
    {bound && <p>제출 계획 · {context?.plans.find(p => p.plan_id === a.plan_id)?.title || a.plan_id}</p>}
    {linked ? <PlanSummary plan={linked.plan}><span className="badge badge-active">{a.status === 'cancelled' ? '이전 연결 · 이행 집계 제외' : '계획 연결 완료'}</span></PlanSummary> : contextState?.error ? <div className="workflow-warning">계획 연결 정보를 확인하지 못했습니다. <button className="icon-btn" onClick={contextState.reload}>연결 정보 다시 조회</button></div> : contextState?.loading ? <p role="status">계획 연결 정보를 확인하는 중입니다.</p> : <p className="workflow-next">{a.status === 'draft' && bound ? '승인하면 제출 계획에 자동으로 연결됩니다.' : a.status === 'draft' ? '다음 단계: 검수자가 증빙과 활동을 확인한 뒤, 연결할 계획을 선택해 확정합니다.' : a.status === 'cancelled' ? '다음 단계: 담당자가 반려 사유를 확인해 수정 후 재제출합니다.' : '활동 확정 완료 · 아직 계획에 연결되지 않았습니다.'}</p>}
    <p>{activityTypeLabel(a.activity_type)} · {workflowTime(a.started_at)}{a.ended_at && ` ~ ${workflowTime(a.ended_at)}`}</p><p className="workflow-copy">{a.description || '설명 없음'}</p>
    <dl className="workflow-summary" aria-label="활동 등록 및 확정 정보">
      {a.created_by_name && <div><dt>등록자</dt><dd>{a.created_by_name}</dd></div>}
      {a.confirmed_by_name && <div><dt>최종 확정자</dt><dd>{a.confirmed_by_name}</dd></div>}
      <div><dt>확정 시각</dt><dd>{workflowTime(a.confirmed_at)}</dd></div>
    </dl>
    <h4>AI 증빙 ({a.evidence.length}건)</h4>
    {badEvidence && <p className="workflow-warning" role="alert">현재 확정되지 않은 AI 증빙이 포함되어 있습니다. 증빙의 검토 상태를 먼저 확인해 주세요.</p>}
    {<PagedList items={a.evidence} label="활동 상세 증빙">{(pageItems, start) => pageItems.map((ev, index) => <div key={ev.analysis_id}><div className="workflow-actions"><p>증빙 {start + index + 1} · {workflowTime(ev.evidence_at)} · {workflowStates[ev.vision_status] || ev.vision_status}</p>{hasPermission('vision:read') && <Link className="icon-btn" to={workflowPath('/cctv', { plantId: a.plant_id, planId: linked?.plan_id || contextPlan?.plan_id, analysisId: ev.analysis_id })}>증빙 상세</Link>}</div>{hasPermission('vision:read') && <ActivityEvidence id={ev.analysis_id} status={ev.vision_status} defaultOpen={hasPermission('farming_activity:review') && index === 0} />}</div>)}</PagedList>}
    {canResubmitActivity(hasPermission, a) && <button className="btn-primary" disabled={mutation.busy} onClick={() => onEdit({ ...a, rejection })}>영농활동 수정 및 재제출</button>}
    {canLink && <form onSubmit={review} className="workflow-form workflow-review-panel"><fieldset disabled={mutation.busy || state.loading || !!state.error}>
      <h4>확정된 활동을 계획에 연결</h4>
        <label>연결할 계획<select aria-label="활동 연결 계획" required value={planId} onChange={e => setPlanId(e.target.value)} disabled={!context}><option value="">연결할 계획을 선택하세요</option>{candidates.map(p => <option value={p.plan_id} key={p.plan_id}>{planOption(p)}</option>)}</select></label>
        {context && !candidates.length && <p className="workflow-warning">발전소·작업 유형·활동일이 맞는 계획이 없습니다. 계획의 유형과 기간을 확인해 주세요.</p>}
        {planId && <PlanSummary plan={candidates.find(p => p.plan_id === planId)} />}
      <label>활동 연결 의견<textarea maxLength={2000} rows={3} value={comment} onChange={e => setComment(e.target.value)} /></label>
      <button type="submit" className="btn-primary" disabled={!selectedPlanValid || badEvidence}>{mutation.busy ? '처리 중…' : partial ? '계획 연결 다시 시도' : '계획 연결'}</button>
    </fieldset></form>}
    {notice && <p className="workflow-notice" role="status">{notice}</p>}
    <ReviewHistory items={state.data.reviews} />
  </>}<MutationStatus state={mutation} /></section>
}

function PlantActivities({ plantId, params, setParams, onBusy }) {
  const { user, hasPermission } = useApp()
  const canReview = hasPermission('farming_activity:review')
  const reviewMode = canReview && params.get('review') === '1'
  const canReadContext = hasPermission('farming_plan:read') && hasPermission('farming_match:read')
  const selected = params.get('activity') || ''
  const [form, setForm] = useState(() => params.get('create') === '1' && hasPermission('farming_activity:create') ? {} : null)
  const [version, setVersion] = useState(0), [notice, setNotice] = useState(''), [filter, setFilter] = useState(reviewMode ? 'draft' : ''), [linkFilter, setLinkFilter] = useState('')
  useEffect(() => { if (reviewMode) setFilter('draft') }, [reviewMode])
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  useEffect(() => { onBusy(busy); return () => onBusy(false) }, [busy, onBusy])
  const filterPlan = linkFilter === 'related' ? params.get('plan') : null
  const state = useWorkflowQuery(signal => apiFarmingActivities(plantId, signal, filterPlan), [plantId, version, filterPlan])
  const context = useWorkflowQuery(signal => canReadContext && !(selected && usesActivityReview(user)) ? apiWorkflowContext(plantId, signal) : Promise.resolve({ plans: [], matches: [] }), [plantId, version, canReadContext, selected])
  const plan = context.data?.plans.find(p => p.plan_id === params.get('plan'))
  const links = new Map((context.data?.matches || []).map(m => [m.event_id, m]))
  const rows = state.data?.filter(a => {
    if (filter && a.status !== filter) return false
    if (!a.title?.toLowerCase().includes(search.trim().toLowerCase())) return false
    if (!linkFilter || linkFilter === 'related') return true
    if (!context.data) return false
    return linkFilter === 'linked' ? links.has(a.event_id) : !links.has(a.event_id)
  })
  function updateParams(values) {
    const next = new URLSearchParams(params)
    next.set('plant', plantId)
    for (const [key, value] of Object.entries(values)) if (value) next.set(key, value); else next.delete(key)
    setParams(next, { replace: true })
  }
  function changed() { setVersion(v => v + 1) }
  function selectActivity(id) { updateParams({ activity: id, create: null, evidence: null }) }
  return <>
    <FarmingWorkflow current="activity" context={{ plantId, planId: plan?.plan_id }} />
    {selected && !form && <button className="icon-btn" disabled={busy} onClick={() => selectActivity('')}>영농활동 목록으로</button>}
    {!selected && !form && canReadContext && (!reviewMode || params.get('plan')) && <section className="card"><label className="field">작업 기준 계획<select className="input" aria-label="활동 기준 계획" value={plan?.plan_id || ''} disabled={busy || !!form || !context.data} onChange={e => updateParams({ plan: e.target.value })}><option value="">전체 계획 · 계획 미지정</option>{context.data?.plans.map(p => <option key={p.plan_id} value={p.plan_id}>{planOption(p)}{p.status === 'cancelled' ? ' · 취소됨' : ''}</option>)}</select></label><QueryStatus state={context} />{plan && <div style={{ marginTop: 12 }}><PlanSummary plan={plan} /></div>}{params.get('plan') && context.data && !plan && <p role="alert">선택한 계획을 이 발전소에서 찾을 수 없습니다. 계획을 다시 선택해 주세요.</p>}</section>}
    {!selected && !form && <section className="card"><div className="workflow-card-heading"><h2>영농활동</h2><div className="workflow-actions">{hasPermission('farming_activity:create') && <button className="btn-primary" disabled={!!form || busy || context.loading} onClick={() => { setNotice(''); setForm({}); updateParams({ create: '1', activity: null }) }}>영농활동 등록</button>}</div></div>
      {canReview && <><p className="text-muted">이 발전소의 검토 대기 활동에서 ‘검토하기’를 누르면 첨부 사진·증빙과 승인·반려 입력 화면이 열립니다.</p>{state.data && <div className="workflow-queue-tabs" role="group" aria-label="영농활동 검토 분류">{[['draft', '검토 대기'], ['', '전체'], ['confirmed', '이행 확인'], ['cancelled', '반려']].map(([status, label]) => <button type="button" className="icon-btn" aria-pressed={filter === status} disabled={busy || !!form} key={status} onClick={() => setFilter(status)}>{label} {state.data.filter(a => !status || a.status === status).length}건</button>)}</div>}</>}
      <div className="workflow-actions"><label>활동 검색 <input type="search" className="input" value={search} onChange={e => setSearch(e.target.value)} /></label><label>상태 <select aria-label="활동 상태 필터" value={filter} onChange={e => setFilter(e.target.value)}><option value="">전체</option>{['draft', 'confirmed', 'cancelled'].map(s => <option value={s} key={s}>{canReview && s === 'confirmed' ? '이행 확인' : workflowStates[s]}</option>)}</select></label>{canReadContext && <label>계획 연결 <select aria-label="계획 연결 상태 필터" value={linkFilter} onChange={e => setLinkFilter(e.target.value)}><option value="">전체</option>{plan && <option value="related">선택한 계획의 제출·연결 활동</option>}<option value="linked" disabled={!context.data}>연결 완료</option><option value="unlinked" disabled={!context.data}>미연결</option></select></label>}</div>
      <QueryStatus state={state} />{rows && <PagedList items={rows} label="영농활동" key={[plantId, filter, search, linkFilter, plan?.plan_id].join('/')}>{pageItems => <ul className="workflow-list">{rows.length ? pageItems.map(a => {
        const link = links.get(a.event_id)
        return <li key={a.event_id} className={selected === a.event_id ? 'is-selected' : ''}><div className="workflow-card-heading"><div><b>{a.title}</b> <span className="badge badge-neutral">{canReview && a.status === 'confirmed' ? '이행 확인' : workflowStates[a.status] || '상태 확인 필요'}</span></div><button className={canReview && a.status === 'draft' ? 'btn-primary' : 'icon-btn'} disabled={!!form || busy} aria-pressed={selected === a.event_id} onClick={() => selectActivity(a.event_id)}>{canReview && a.status === 'draft' ? '검토하기' : '활동 상세'}</button></div><p>{activityTypeLabel(a.activity_type)} · {workflowTime(a.started_at)} · 증빙 {a.evidence_count}건</p>
          {canReadContext && <div className="workflow-link-state">{link ? <>연결된 계획: <Link to={workflowPath('/plan-assessment', { plantId, planId: link.plan_id })}>{link.plan.title}</Link></> : context.data ? <>계획 미연결{plan && !planActivityIssues(plan, a).length && <> · 선택한 계획과 유형·기간 일치</>}</> : context.error ? '계획 연결 정보 조회 실패' : '계획 연결 정보 확인 중…'}</div>}
        </li>
      }) : <li>{canReview && filter === 'draft' ? <>검토 대기 활동이 없습니다. <button className="icon-btn" onClick={() => setFilter('')}>전체 활동 · 검토 이력 보기</button></> : '해당하는 영농활동이 없습니다.'}</li>}</ul>}</PagedList>}
    </section>}
    {form && <QueryStatus state={context} />}
    {notice && <p role="status" className="workflow-notice">{notice}</p>}
    {form && !context.loading && <ActivityForm onBusy={setBusy} key={form.event_id || 'new'} plantId={plantId} activity={form.event_id ? form : null} plans={context.data?.plans || []} initialPlan={plan} analysisId={params.get('evidence')} onCancel={() => { setForm(null); updateParams({ create: null, evidence: null }) }} onDone={(a, submittedPlan) => {
      setNotice('영농활동을 제출했습니다. 검수자가 증빙과 활동을 검토하고 계획에 연결할 수 있습니다.')
      setForm(null); setFilter(''); setLinkFilter(''); updateParams({ activity: a.event_id, plan: submittedPlan || null, create: null, evidence: null }); changed()
    }} />}
    {selected && !form && usesActivityReview(user) && <ActivityReviewPanel key={selected} id={selected} plantId={plantId} onBusy={setBusy} onChanged={changed} />}
    {selected && !form && !usesActivityReview(user) && <ActivityDetail plantId={plantId} onBusy={setBusy} key={selected} id={selected} refresh={version} context={context.data} contextState={canReadContext ? context : null} contextPlan={plan} onChanged={changed} onEdit={setForm} />}
  </>
}

function Workspace({ initialPlantId, params, setParams }) {
  const plants = useWorkflowQuery(apiAssessmentPlants, [])
  const [choice, setChoice] = useState(''), [busy, setBusy] = useState(false)
  const selected = plants.data?.some(p => p.plant_id === choice) ? choice : plants.data?.some(p => p.plant_id === initialPlantId) ? initialPlantId : plants.data?.[0]?.plant_id
  return <><section className="card"><QueryStatus state={plants} />{plants.data && <label className="field">대상 발전소<select className="input" aria-label="영농활동 발전소" disabled={busy} value={selected || ''} onChange={e => { setChoice(e.target.value); setParams({ plant: e.target.value }, { replace: true }) }}>{plants.data.map(p => <option key={p.plant_id} value={p.plant_id}>{p.name}</option>)}</select>{!plants.data.length && <p>조회 가능한 발전소가 없습니다.</p>}</label>}</section>{selected && <PlantActivities onBusy={setBusy} key={selected} plantId={selected} params={params} setParams={setParams} />}</>
}

export default function FarmingActivitiesView() {
  const { user, plantId, hasPermission } = useApp()
  const [params, setParams] = useSearchParams()
  if (params.get('queue') === 'draft') return <ReviewQueue filter="draft" />
  return <div className="view stack"><header><h1 className="view-title">{hasPermission('farming_activity:review') ? '영농활동 검토' : '영농이행'}</h1><p className="view-sub">{hasPermission('farming_activity:review') ? '제출 계획, 활동 내용과 사진을 검토한 뒤 활동 전체를 이행 확인하거나 반려합니다.' : usesActivityReview(user) ? '영농계획과 제출 기록, 검토 이력을 조회합니다.' : '계획에 맞춰 증빙을 첨부해 활동을 제출하고, 검토 결과와 계획 연결 상태를 확인합니다.'}</p></header><Workspace key={`${user.userId}:${params.get('plant') || ''}`} initialPlantId={params.get('plant') || plantId} params={params} setParams={setParams} /></div>
}
