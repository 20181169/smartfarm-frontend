import { isWorkspaceUser, usesActivityReview } from '../lib/permissions'
import PagedList from '../components/PagedList'
import { useEffect, useRef, useState } from 'react'
import { ClipboardCheck } from 'lucide-react'
import { useApp } from '../context/useApp'
import {
  apiAssessmentPlants, apiFarmingPlans, apiFarmingPlan, apiPlanMatches, apiPlanPreview,
  apiPlanAssessments, apiSavePlanAssessment, apiFarmingActivity, apiAssessmentAnalysis, apiEvidencePreviewImage,
} from '../lib/api'
import './PlanAssessmentView.css'
import PlanActions from './PlanActions'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import FarmingWorkflow from '../components/FarmingWorkflow'
import { activityTypeLabel, planActivityIssues, workflowDate, workflowPath } from '../lib/workflow'

const RESULTS = { fulfilled: '이행', not_fulfilled: '미이행', unable_to_determine: '판단 불가' }
const PHASES = { waiting: '대기', monitoring: '관찰 중', review_required: '검토 필요', excluded: '평가 제외' }
const STATUSES = { draft: '초안', confirmed: '확정', cancelled: '취소', pending: '검토 대기', candidate: 'AI 미검수 후보', rejected: '반려' }
const fmtTime = (value) => {
  if (!value) return '확인 불가'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '확인 불가' : date.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
}
function errorText(error) {
  if (error.status === 403) return '이 작업을 수행할 권한이 없습니다. 담당 발전소와 평가 권한을 확인해 주세요.'
  if (error.status === 404) return '대상 정보를 찾을 수 없습니다. 목록을 다시 불러와 주세요.'
  if (error.status === 401) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
  return error.message || '요청에 실패했습니다. 잠시 후 다시 시도해 주세요.'
}
function Failure({ error, retry }) {
  return <div className="assessment-message assessment-error" role="alert">{error}
    {retry && <div style={{ marginTop: 8 }}><button className="icon-btn" onClick={retry}>다시 불러오기</button></div>}
  </div>
}

function Evidence({ evidence }) {
  const { hasPermission } = useApp()
  const canRead = hasPermission('vision:read')
  const [opened, setOpened] = useState(false)
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!opened || !canRead) return undefined
    const controller = new AbortController()
    let url
    setData(null)
    Promise.allSettled([
      apiAssessmentAnalysis(evidence.analysis_id, controller.signal),
      apiEvidencePreviewImage(evidence.analysis_id, evidence.vision_status, controller.signal),
    ]).then(([detail, picture]) => {
      if (controller.signal.aborted) return
      if (picture.status === 'fulfilled') url = URL.createObjectURL(picture.value)
      setData({ detail: detail.status === 'fulfilled' ? detail.value : null, url,
        error: [detail, picture].filter((r) => r.status === 'rejected').map((r) => errorText(r.reason)).join(' ') })
    })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [opened, evidence.analysis_id, evidence.vision_status, canRead])
  return <div className="assessment-evidence">
    <div className="assessment-row"><span>{fmtTime(evidence.evidence_at)} · {STATUSES[evidence.vision_status] || evidence.vision_status}</span>
      <button className="icon-btn" disabled={!canRead} aria-expanded={opened} onClick={() => setOpened((v) => !v)}>{opened ? '증빙 닫기' : '증빙 보기'}</button></div>
    {opened && (!data ? <p role="status">증빙을 불러오는 중입니다.</p> : <>
      {data.error && <Failure error={data.error} />}
      {data.url && <img src={data.url} alt="선택한 영농활동의 분석 증빙 이미지" />}
      {data.detail && <><p className="text-muted">분석: {fmtTime(data.detail.analyzed_at)} · {data.detail.model_id}</p>
        <p className="assessment-copy">{data.detail.detections?.length
          ? data.detail.detections.map((d) => `${d.label} ${Number.isFinite(d.confidence) ? (d.confidence * 100).toFixed(1) + '%' : ''}`).join(' · ')
          : '탐지된 객체가 없습니다.'}</p></>}
    </>)}
  </div>
}

function Activity({ match, valid, invalid, plan }) {
  const { hasPermission } = useApp()
  const canRead = hasPermission('farming_activity:read')
  const [opened, setOpened] = useState(false)
  const [state, setState] = useState({ loading: true })
  const [reload, setReload] = useState(0)
  const issues = planActivityIssues(plan, { plant_id: plan.plant_id, activity_type: match.activity_type, started_at: match.event_started_at })
  useEffect(() => {
    if (!opened || !canRead) return undefined
    const controller = new AbortController()
    setState({ loading: true })
    apiFarmingActivity(match.event_id, controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ data })
    }).catch((e) => { if (!controller.signal.aborted) setState({ error: errorText(e) }) })
    return () => controller.abort()
  }, [opened, match.event_id, reload, canRead])
  return <div className="assessment-activity">
    <div className="assessment-row"><strong>{match.event_title}</strong>
      <span className="badge badge-neutral">{issues.length ? '연결 조건 확인 필요' : valid ? '유효 증빙' : invalid ? '무효화된 증빙' : '유효 증빙으로 집계되지 않음'}</span></div>
    <div className="text-muted">{activityTypeLabel(match.activity_type)} · {fmtTime(match.event_started_at)} · {STATUSES[match.event_status] || match.event_status}</div>
    {!!issues.length && <div className="workflow-warning">{issues.map(issue => <p key={issue}>{issue}</p>)}</div>}
    {match.comment && <p className="assessment-copy">연결 의견: {match.comment}</p>}
    <button className="icon-btn" disabled={!canRead} aria-expanded={opened} onClick={() => setOpened((v) => !v)}>{opened ? '활동 닫기' : '활동·증빙 확인'}</button>
    {canRead && <Link className="icon-btn" to={workflowPath('/my-compliance', { plantId: plan.plant_id, planId: plan.plan_id, eventId: match.event_id })}>활동 상세 · 검토 이력</Link>}
    {opened && (state.loading ? <p role="status">활동을 불러오는 중입니다.</p> : state.error ? <Failure error={state.error} retry={() => setReload((v) => v + 1)} /> : <>
      <p className="assessment-copy">{state.data.description || '활동 설명이 없습니다.'}</p>
      {state.data.evidence?.length ? <PagedList items={state.data.evidence} label="활동 증빙">{(pageItems, start) => pageItems.map((ev) => <Evidence key={ev.analysis_id} evidence={ev} />)}</PagedList> : <p>연결된 영상 증빙이 없습니다.</p>}
    </>)}
  </div>
}

function PlanDetail({ planId, canAssess, onBusy, onPlanChanged }) {
  const { user, hasPermission } = useApp()
  const [action, setAction] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  useEffect(() => { onBusy(actionBusy) }, [actionBusy, onBusy])
  const canReadMatches = hasPermission('farming_match:read')
  const [state, setState] = useState({ loading: true })
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState('')
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState('')
  const posting = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; onBusy(false) } }, [onBusy])
  useEffect(() => {
    const controller = new AbortController()
    setState({ loading: true })
    Promise.all([apiFarmingPlan(planId, controller.signal), apiPlanPreview(planId, controller.signal),
      canReadMatches ? apiPlanMatches(planId, controller.signal) : Promise.resolve([]), apiPlanAssessments(planId, controller.signal)]).then(([plan, preview, matches, history]) => {
      if (!controller.signal.aborted) setState({ plan, preview, matches, history: [...history].sort((a, b) => new Date(b.assessed_at) - new Date(a.assessed_at)) })
    }).catch((e) => { if (!controller.signal.aborted) setState({ error: errorText(e) }) })
    return () => controller.abort()
  }, [planId, reload, canReadMatches])
  const save = async (event) => {
    event.preventDefault()
    if (posting.current || actionBusy || !canAssess || !result || !comment.trim() || state.loading || state.error || state.plan.status === 'cancelled' || state.preview.phase === 'excluded' || workflowDate() <= state.plan.planned_end_date) return
    posting.current = true
    setSaving(true); onBusy(true); setSaveError(''); setNotice('')
    try {
      await apiSavePlanAssessment(planId, { result, comment })
      if (!alive.current) return
      setNotice('평가를 저장했습니다. 최신 평가와 이력을 다시 조회합니다.')
      setResult(''); setComment(''); setReload((v) => v + 1)
    } catch (e) {
      if (alive.current) setSaveError(e.status === 0 ? '저장 결과를 확인하지 못했습니다. 평가 이력을 새로 조회해 반영 여부를 확인한 뒤 다시 시도해 주세요.' : errorText(e))
    } finally {
      posting.current = false
      if (alive.current) { setSaving(false); onBusy(false) }
    }
  }
  if (state.loading || state.error) return <div className="card">
    {notice && <p className="assessment-message assessment-success" role="status">{notice}</p>}
    {state.loading ? <p role="status">계획과 평가 이력을 불러오는 중입니다.</p> : <Failure error={state.error} retry={() => setReload((v) => v + 1)} />}
  </div>
  const { plan, preview, matches, history } = state
  const excluded = plan.status === 'cancelled' || preview.phase === 'excluded'
  const validIds = new Set(preview.valid_event_ids || [])
  const evaluationReady = workflowDate() > plan.planned_end_date
  const evaluationDate = new Date(`${plan.planned_end_date}T00:00:00Z`)
  evaluationDate.setUTCDate(evaluationDate.getUTCDate() + 1)
  const context = { plantId: plan.plant_id, planId: plan.plan_id }
  return <>
    <FarmingWorkflow current="plan" context={context} />
    <div className="card">
      <div className="assessment-row"><h2 style={{ fontSize: 18 }}>{plan.title}</h2></div>
      <p className="text-muted">{activityTypeLabel(plan.activity_type)} · {plan.planned_start_date} ~ {plan.planned_end_date} · {plan.status === 'cancelled' ? '취소된 계획' : '등록된 계획'}</p>
      {plan.description && <p className="assessment-copy">{plan.description}</p>}
      <div className="workflow-actions" style={{ margin: '14px 0' }}>
        {hasPermission('farming_activity:create') && !excluded && <Link className="btn-primary" to={workflowPath('/my-compliance', { ...context, create: true })}>이 계획의 활동 등록</Link>}
        {hasPermission('farming_activity:read') && <Link className="icon-btn" to={workflowPath('/my-compliance', context)}>{hasPermission('farming_activity:review') ? '영농활동 검토' : '활동 · 연결 상태 확인'}</Link>}
        {hasPermission('vision:read') && <Link className="icon-btn" to={workflowPath('/cctv', context)}>{usesActivityReview(user) ? 'AI 증빙 조회' : 'AI 증빙 준비 · 확인'}</Link>}
        {hasPermission('camera_capture:create') && hasPermission('camera_capture:read') && !excluded && <Link className="icon-btn" to={workflowPath('/capture-policies', { ...context, create: true })}>이 계획의 자동 촬영 설정</Link>}
        {hasPermission('report:read') && <Link className="icon-btn" to={workflowPath('/compliance-report', { ...context, from: plan.planned_start_date, to: plan.planned_end_date })}>이 기간의 보고서</Link>}
      </div>
      {!usesActivityReview(user) && <p className="workflow-next">{excluded ? '취소된 계획입니다. 기존 활동과 평가 이력을 확인할 수 있습니다.' : matches.length ? '연결된 활동과 증빙을 확인하세요. 최종 이행 평가는 계획 기간이 끝난 뒤 진행합니다.' : '다음 단계: AI 증빙을 준비하고 활동을 제출하세요. 검수자가 활동을 확정하고 이 계획에 연결합니다.'}</p>}
      {!usesActivityReview(user) && <PlanActions mode={action} setMode={setAction} plan={plan} matches={matches} onBusy={setActionBusy} disabled={saving} onDone={() => { setAction(''); onPlanChanged(plan.plan_id) }} />}
      <div className="assessment-metrics">
        <div>진행 단계<b>{PHASES[preview.phase] || '확인 필요'}</b></div>
        <div>유효 활동<b>{preview.valid_event_count ?? '—'}건</b></div>
        <div>무효화된 활동<b>{preview.invalidated_event_count ?? '—'}건</b></div>
        <div>최종 평가<b>{RESULTS[preview.final_assessment] || '미평가'}</b></div>
      </div>
      {notice && <p className="assessment-message assessment-success" role="status">{notice}</p>}
    </div>
    <div className="assessment-layout">
      <section className="card" aria-label="연결된 활동 및 증빙">
        <h3 className="card-title">연결된 활동 · 증빙 ({matches.length}건)</h3>
        <p className="view-sub">증빙 유효 여부는 현재 계획 평가에 반영된 서버 조회 결과입니다.</p>
        {!canReadMatches ? <p>계획에 연결된 활동을 조회할 권한이 없습니다.</p> : matches.length ? <PagedList items={matches} label="계획 연결 활동">{pageItems => pageItems.map((match) => <Activity key={match.match_id} plan={plan} match={match} valid={validIds.has(match.event_id)} invalid={match.event_status === 'cancelled'} />)}</PagedList>
          : <p>이 계획에 연결된 영농활동이 없습니다.</p>}
      </section>
      {!action && <section className="card" aria-label={canAssess ? '평가 입력' : '평가 조회'}>
        <h3 className="card-title">계획 이행 평가</h3>
        {!canAssess ? <p className="assessment-message">최종 평가 결과와 이력을 조회할 수 있습니다.</p>
          : excluded ? <p className="assessment-message">취소되었거나 평가에서 제외된 계획입니다. 기존 평가 이력만 확인할 수 있습니다.</p>
            : <form className="assessment-form" onSubmit={save}>
              {!evaluationReady && <p className="workflow-notice">최종 이행 평가는 계획 종료 다음 날인 <b>{evaluationDate.toISOString().slice(0, 10)}</b>부터 가능합니다. 지금은 활동 제출·검토·계획 연결을 진행하세요.</p>}
              <p className="view-sub">연결된 활동과 증빙을 확인한 뒤 결과와 판단 근거를 입력해 주세요.</p>
              <label>평가 결과<select aria-label="평가 결과" className="input" required value={result} disabled={!evaluationReady || saving || actionBusy} onChange={(e) => setResult(e.target.value)}><option value="">결과 선택</option>{Object.entries(RESULTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              <label>평가 의견<textarea aria-label="평가 의견" className="input" rows={5} required maxLength={2000} value={comment} disabled={!evaluationReady || saving || actionBusy} placeholder="평가 근거를 입력하세요." onChange={(e) => setComment(e.target.value)} /></label>
              <div className="text-muted">{comment.length.toLocaleString()} / 2,000자 · 저장한 결과는 평가 이력에 남습니다.</div>
              {saveError && <Failure error={saveError} />}
              <button className="btn-terracotta" disabled={!evaluationReady || saving || actionBusy || !result || !comment.trim()} type="submit">{saving ? '저장 중…' : '평가 저장'}</button>
            </form>}
      </section>}
    </div>
    <section className="card" aria-label="평가 이력">
      <h3 className="card-title">평가 이력 ({history.length}건)</h3>
      {history.length ? <PagedList items={history} label="평가 이력">{pageItems => <ol className="assessment-history">{pageItems.map((entry) => <li key={entry.assessment_id}>
        <div className="assessment-row"><b>{RESULTS[entry.previous_result] || '미평가'} → {RESULTS[entry.new_result] || entry.new_result}</b><time>{fmtTime(entry.assessed_at)}</time></div>
        <p className="assessment-copy">{entry.comment || '의견 없음'}</p>
        <div className="text-muted">평가 당시 유효 활동 {entry.valid_event_count}건 · 무효화 {entry.invalidated_event_count}건</div>
        {entry.reviewer_name && <div className="assessment-copy text-muted">평가자 {entry.reviewer_name}</div>}
      </li>)}</ol>}</PagedList> : <p>아직 등록된 평가가 없습니다. 미평가 상태는 미이행 판정과 다릅니다.</p>}
    </section>
  </>
}

function AssessmentWorkspace({ initialPlantId, requestedPlanId, canAssess, onSelect }) {
  const navigate = useNavigate()
  const { hasPermission, plantList, selectPlant } = useApp()
  const updatedPlan = useRef(null)
  const [planNotice, setPlanNotice] = useState('')
  const [plants, setPlants] = useState(null)
  const [plantId, setPlantId] = useState('')
  const [plantError, setPlantError] = useState('')
  const [plantReload, setPlantReload] = useState(0)
  const [plans, setPlans] = useState(null)
  const [planId, setPlanId] = useState('')
  const [planError, setPlanError] = useState('')
  const [planReload, setPlanReload] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setPlants(null); setPlantError(''); setPlantId(''); setPlanId('')
    apiAssessmentPlants(controller.signal).then((items) => {
      if (controller.signal.aborted) return
      setPlants(items)
      setPlantId(items.some((p) => p.plant_id === initialPlantId) ? initialPlantId : items[0]?.plant_id || '')
    }).catch((e) => { if (!controller.signal.aborted) setPlantError(errorText(e)) })
    return () => controller.abort()
    // Initial selection only; this screen has its own scoped plant selector.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plantReload])
  useEffect(() => {
    const controller = new AbortController()
    setPlans(null); setPlanId(''); setPlanError('')
    if (plantId) apiFarmingPlans(plantId, controller.signal).then((items) => {
      if (!controller.signal.aborted) { setPlans(items); setPlanId(items.some(p => p.plan_id === updatedPlan.current) ? updatedPlan.current : items.some(p => p.plan_id === requestedPlanId) ? requestedPlanId : items[0]?.plan_id || ''); updatedPlan.current = null }
    }).catch((e) => { if (!controller.signal.aborted) setPlanError(errorText(e)) })
    return () => controller.abort()
  }, [plantId, planReload, requestedPlanId])
  return <>
    <div className="card">
      {plantError ? <Failure error={plantError} retry={() => setPlantReload((v) => v + 1)} /> : !plants ? <p role="status">발전소 목록을 불러오는 중입니다.</p>
        : !plants.length ? <p>조회 가능한 발전소가 없습니다. 담당 발전소 배정을 확인해 주세요.</p> : <>
          <div className="assessment-controls">
            <label>평가 대상 발전소<select aria-label="평가 대상 발전소" className="input" value={plantId} disabled={busy} onChange={(e) => { if (e.target.value === plantId) return; setPlantId(e.target.value); setPlanId(''); setPlans(null); setPlanNotice(''); updatedPlan.current = null }}>{plants.map((p) => <option key={p.plant_id} value={p.plant_id}>{p.name}</option>)}</select></label>
            <label>영농계획<select aria-label="영농계획" className="input" value={planId} disabled={busy || !plans?.length} onChange={(e) => { setPlanId(e.target.value); onSelect(plantId, e.target.value) }}>
              {!plans?.length && <option value="">{planError ? '조회 실패' : plans ? '등록된 계획 없음' : '불러오는 중…'}</option>}
              {plans?.map((p) => <option key={p.plan_id} value={p.plan_id}>{p.title} ({p.planned_start_date} ~ {p.planned_end_date}){p.status === 'cancelled' ? ' · 취소' : ''}</option>)}
            </select></label>
          </div>
          {planError && <Failure error={planError} retry={() => setPlanReload((v) => v + 1)} />}
          {plans && !plans.length && <p>이 발전소에 등록된 영농계획이 없습니다.</p>}
        </>}
    </div>
    {planNotice && <p role="status">{planNotice}</p>}
    {plantId && hasPermission('farming_plan:create') && hasPermission('crop_guide:read') && <button className="icon-btn"
      disabled={busy || !plantList.some(p => p.id === plantId)} onClick={() => {
        selectPlant(plantId)
        navigate('/farming-workspace?tab=plan&view=new-plan')
      }}>가이드로 영농계획 작성</button>}
    {plantId && planId && <PlanDetail key={`${plantId}:${planId}`} planId={planId} canAssess={canAssess} onBusy={setBusy} onPlanChanged={id => { updatedPlan.current = id; setPlanNotice('계획 변경사항을 반영했습니다.'); setPlanReload(v => v + 1) }} />}
  </>
}

export default function PlanAssessmentView() {
  const { user, plantId, hasPermission } = useApp()
  const [params, setParams] = useSearchParams()
  return <div className="view stack plan-assessment">
    <div><div className="view-title"><ClipboardCheck size={20} /> 영농계획 이행 평가</div><div className="view-sub">{usesActivityReview(user) ? '계획별 활동·증빙과 평가 이력을 조회합니다.' : '계획별 활동·증빙을 확인하고 평가 결과와 이력을 관리합니다.'}</div></div>
    {isWorkspaceUser(user)
      ? <AssessmentWorkspace key={`${user.email}:${params.get('plant') || ''}`} initialPlantId={params.get('plant') || plantId} requestedPlanId={params.get('plan')} onSelect={(plant, plan) => setParams({ plant, plan }, { replace: true })} canAssess={hasPermission('farming_assessment:update')} />
      : <div className="card" role="status">실제 계정으로 로그인하면 담당 발전소의 계획과 평가 이력을 확인할 수 있습니다.</div>}
  </div>
}
