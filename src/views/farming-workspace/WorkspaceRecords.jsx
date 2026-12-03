import { useEffect, useState } from 'react'
import { apiAvailableEvidence, apiCreateActivity, apiResubmitActivity, apiFarmingActivity, apiActivityReviews, apiReviewActivity, apiFarmingPlan, apiPlanMatches, apiMatchesForPlans, apiMatchActivity } from '../../lib/api'
import { activityPayload, activityStartFromEvidence, planActivityIssues, workflowDate } from '../../lib/workflow'
import { confirmActivityAndLink } from '../../lib/activityReview'
import { QueryStatus, MutationStatus, ReviewHistory, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import { EvidenceDetail } from './WorkspaceGallery'
import { Field, STATUS, EvidencePhoto, dateTime, button } from './WorkspaceShared'
import WorkspaceAssessment from './WorkspaceAssessment'
import EvidenceDuplicateNotice from './EvidenceDuplicateNotice'

const api = { getActivity: apiFarmingActivity, getPlan: apiFarmingPlan, getMatches: apiPlanMatches, confirm: apiReviewActivity, link: apiMatchActivity }
function RecordForm({ workspace: w }) {
  const [error, setError] = useState('')
  const title = w.draft.title ?? (w.plan ? w.plan.title + ' 수행' : '')
  const description = w.draft.description ?? ''
  const mutation = useWorkflowMutation()
  const available = useWorkflowQuery(signal => apiAvailableEvidence(w.plantId, w.editing?.event_id, signal), [w.plantId, w.editing?.event_id, w.version])
  const photos = w.selection.map(id => available.data?.find(p => p.analysis_id === id))
  const startedAt = activityStartFromEvidence(photos)
  const planIssues = w.plan && available.data && photos.length && photos.every(Boolean)
    ? planActivityIssues(w.plan, { plant_id: w.plantId, activity_type: w.plan.activity_type, started_at: startedAt })
    : []
  return <section className="fw-panel" aria-label="수행 내용 작성"><h2>{w.editing ? '반려된 수행 기록 보완' : '계획 단계별 수행 기록'}</h2><p className="fw-muted">선택한 작업 계획과 확정 사진을 연결해 검토를 요청합니다. 촬영 시각이 없는 업로드 사진에는 분석일이 적용됩니다.</p>
    {w.editing && <ReviewHistory items={w.draft.reviews || []} />}<QueryStatus state={available} /><form className="fw-form" onSubmit={e => {
      e.preventDefault(); setError('')
      let payload
      try {
        if (!w.plan || w.plan.status !== 'scheduled') throw new Error('취소되지 않은 작업 계획을 선택해 주세요.')
        if (photos.some(p => !p)) throw new Error('사용할 수 없는 사진이 있습니다. 사진을 새로 조회하고 선택을 확인해 주세요.')
        if (planIssues.length) throw new Error(planIssues.join(' · '))
        payload = activityPayload({ title, description, activity_type: w.plan.activity_type }, w.selection, w.editing ? null : w.plantId)
      } catch (err) { setError(err.message); return }
      mutation.run(() => w.editing ? apiResubmitActivity(w.editing.event_id, payload) : apiCreateActivity(payload), activity => {
        w.clearDraft(); w.changed(); w.navigate({ activity: activity.event_id, view: null, tab: 'records' })
      })
    }}><fieldset className="fw-live-fieldset" disabled={mutation.busy || available.loading || !!available.error}>
      <p className="fw-guide-note">연결 기준: {w.plan?.title || '계획을 선택해 주세요.'}{w.plan && ` · ${w.plan.planned_start_date} ~ ${w.plan.planned_end_date}`}</p>
      <Field label="수행 기록 제목"><input required maxLength={200} value={title} onChange={e => { const value = e.target.value; w.updateDraft(() => ({ title: value })) }} /></Field><Field label="수행 내용"><textarea required rows={4} maxLength={4000} value={description} onChange={e => { const value = e.target.value; w.updateDraft(() => ({ description: value })) }} /></Field>
      <h3>확정된 사진 선택 · {w.selection.length}장</h3><div className="fw-live-evidence-options">{available.data?.map(p => <label className="fw-check" key={p.analysis_id}><input type="checkbox" aria-label={`수행 증빙 ${p.analysis_id}`} checked={w.selection.includes(p.analysis_id)} disabled={w.selection.length >= 100 && !w.selection.includes(p.analysis_id)} onChange={() => w.setSelection(previous => previous.includes(p.analysis_id) ? previous.filter(id => id !== p.analysis_id) : [...previous, p.analysis_id])} />{dateTime(p.captured_at || p.analyzed_at)} · 확정 사진</label>)}</div>
      {available.data && w.selection.filter(id => !available.data.some(p => p.analysis_id === id)).map(id => <button key={id} type="button" className={button()} onClick={() => w.setSelection(ids => ids.filter(value => value !== id))}>사용할 수 없는 사진 제외 · {id}</button>)}
      {startedAt && <p>활동 시작일 {workflowDate(startedAt)} · 선택한 사진 중 가장 이른 촬영일 또는 분석일 기준</p>}
      {planIssues.length > 0 && <p role="alert">{planIssues.join(' · ')}</p>}
      <div className="fw-thumbnails">{w.selection.map((id, index) => <figure key={id}>
        <EvidencePhoto id={id} />
        <figcaption><button type="button" className={button()} onClick={() => w.setSelection(ids => ids.filter(value => value !== id))}>사진 {index + 1} 제외</button></figcaption>
      </figure>)}</div>
      <EvidenceDuplicateNotice ids={w.selection} />
      <div className="fw-actions"><button type="button" className={button()} onClick={() => w.navigate({ tab: 'gallery', plan: w.planId })}>갤러리에서 사진 선택</button><button type="submit" className={button(true)} disabled={!w.selection.length || !w.plan || !!planIssues.length || photos.some(p => !p)}>{w.editing ? '보완 후 다시 제출' : '수행 기록 제출'}</button><button type="button" className={button()} onClick={() => { w.clearDraft(); w.navigate({ view: null }) }}>작성 취소</button></div>
    </fieldset></form>{error && <p className="fw-error" role="alert">{error}</p>}<MutationStatus state={mutation} />
  </section>
}

function RecordDetail({ id, workspace: w }) {
  const state = useWorkflowQuery(async signal => {
    const data = await apiFarmingActivity(id, signal)
    if (data.plant_id !== w.plantId) throw new Error('현재 발전소의 수행 기록이 아닙니다.')
    return data
  }, [id, w.version], true, { pollWhileVisible: true })
  const activity = state.data
  const reviews = useWorkflowQuery(signal => apiActivityReviews(id, signal), [id, w.version, activity?.status, activity?.updated_at], true)
  const [target, setTarget] = useState(''), [correcting, setCorrecting] = useState(false)
  const [decision, setDecision] = useState(''), [comment, setComment] = useState(''), [evidence, setEvidence] = useState('')
  const mutation = useWorkflowMutation()
  const candidates = activity ? (w.plans.data || []).filter(plan => !planActivityIssues(plan, activity).length) : []
  const canReadLinks = w.hasPermission('farming_match:read') && w.hasPermission('farming_plan:read')
  const knownLinks = w.context.data?.matches.filter(m => m.event_id === id) || []
  const relevantPlans = new Map(candidates.map(plan => [plan.plan_id, plan]))
  for (const match of knownLinks) relevantPlans.set(match.plan_id, match.plan)
  const links = useWorkflowQuery(async (signal, previous) => {
    if (!activity || !canReadLinks) return []
    // Confirmation and linking are separate commits. After a link is found, only
    // recheck its plan instead of scanning the plant on every refresh.
    const plans = previous?.length ? previous.map(m => m.plan) : [...relevantPlans.values()]
    return (await apiMatchesForPlans(plans, signal)).filter(m => m.event_id === id)
  }, [id, activity?.status, activity?.updated_at, [...relevantPlans.keys()].join(','), canReadLinks, w.version], true,
  { pollWhileVisible: canReadLinks && activity?.status === 'confirmed' })
  const matches = links.data ?? knownLinks
  useEffect(() => {
    setDecision('')
    setCorrecting(false)
    setTarget('')
  }, [activity?.status, activity?.updated_at])
  const canReview = w.hasPermission('farming_activity:review') && activity?.status === 'draft'
  const canLink = w.hasPermission('farming_match:update') && w.hasPermission('farming_match:read') && activity?.status === 'confirmed' && !!w.context.data && !matches.length
  const canCorrect = w.hasPermission('farming_activity:review') && activity?.status === 'confirmed'
  const [revisionTarget, setRevisionTarget] = useState('')
  const scheduled = (w.plans.data || []).filter(p => p.status === 'scheduled')
  const revisionPlan = revisionTarget || matches[0]?.plan_id || (candidates.length === 1 ? candidates[0].plan_id : '')
  const targetId = target === 'later' ? '' : candidates.find(p => p.plan_id === target)?.plan_id || (candidates.length === 1 ? candidates[0].plan_id : '')
  const needsPlan = w.hasPermission('farming_match:update') && w.hasPermission('farming_match:read') && !matches.length
  const returning = correcting || (canReview && decision === 'cancelled')
  const canSave = returning ? !!comment.trim() : (!canReview || decision === 'confirmed') && (!needsPlan || !!targetId || canReview && target === 'later')

  const save = () => mutation.run(async () => {
    try {
      if (returning) {
        if (!comment.trim()) throw new Error('반려 사유를 입력해 주세요.')
        return await apiReviewActivity(id, { status: 'cancelled', comment: comment.trim() })
      }
      return await confirmActivityAndLink({ eventId: id, planId: needsPlan ? targetId : null, comment }, api)
    } catch (e) { if (e.activityConfirmed) w.changed(); throw e }
  }, () => { setComment(''); setDecision(''); setCorrecting(false); w.changed() })
  if (evidence) return <section className="fw-panel">
    <button className={button()} onClick={() => setEvidence('')}>수행 기록 검토로 돌아가기</button>
    <EvidenceDetail key={evidence} id={evidence} workspace={w} />
  </section>
  return <section className="fw-panel" aria-label="운영 수행 기록 상세"><QueryStatus state={state} />{activity && <>
    <div className="fw-panel-head"><h2>{activity.title}</h2><span className="fw-tag">{STATUS[activity.status] || activity.status}</span></div><p>{dateTime(activity.started_at)}</p><p className="fw-prewrap">{activity.description}</p><p>연결된 계획: {matches.map(m => m.plan.title).join(', ') || (w.context.loading || links.loading ? '조회 중…' : links.error ? '확인 필요' : '미연결')}</p>
    {links.error && <QueryStatus state={links} />}
    {w.hasPermission('vision:read') ? <>
      <div className="fw-gallery">{activity.evidence.map((p, index) => <article className="fw-photo-card" key={p.analysis_id}><button className="fw-photo-open" aria-label={`사진 ${index + 1} 상세`} onClick={() => setEvidence(p.analysis_id)}><EvidencePhoto id={p.analysis_id} /></button><div className="fw-photo-body"><p>사진 {index + 1} · {STATUS[p.vision_status] || p.vision_status} · {dateTime(p.evidence_at)}</p><button className={button()} onClick={() => setEvidence(p.analysis_id)}>이 사진 검토·이력</button></div></article>)}</div>
      <EvidenceDuplicateNotice ids={activity.evidence.map(p => p.analysis_id)} />
    </> : <p>사진을 확인하려면 증빙 조회 권한이 필요합니다.</p>}
    <QueryStatus state={reviews} />{reviews.data && <ReviewHistory items={reviews.data} />}
    {activity.status === 'draft' && activity.updated_at && reviews.data?.some(r => r.new_status === 'cancelled') &&
      <p>보완 후 검토 대기 · 최근 수정 {dateTime(activity.updated_at)}</p>}
    {activity.status === 'cancelled' && w.hasPermission('farming_activity:update') && <>
      <Field label="보완할 작업 계획"><select value={revisionPlan} onChange={e => setRevisionTarget(e.target.value)}><option value="">계획 선택</option>{scheduled.map(p => <option key={p.plan_id} value={p.plan_id}>{p.title}</option>)}</select></Field>
      <button className={button(true)} disabled={!revisionPlan} onClick={() => {
        w.updateDraft(() => ({ editing: activity, title: activity.title, description: activity.description || '', selection: activity.evidence.map(p => p.analysis_id), reviews: reviews.data || [] }), revisionPlan)
        w.navigate({ view: 'write', plan: revisionPlan, activity: id })
      }}>수행 기록 보완·재제출</button>
    </>}
    {canCorrect && <button className={button()} onClick={() => { setCorrecting(v => !v); setComment('') }}>{correcting ? '보완 요청 닫기' : '확정 취소·보완 요청'}</button>}
    {(canReview || canLink || correcting) && <form className="fw-form" onSubmit={e => { e.preventDefault(); save() }}><fieldset className="fw-live-fieldset" disabled={mutation.busy}>
      {canReview && <Field label="수행 기록 검토 결과"><select required value={decision} onChange={e => setDecision(e.target.value)}>
        <option value="">결과 선택</option><option value="confirmed">확정</option><option value="cancelled">반려</option>
      </select></Field>}
      {needsPlan && !returning && <Field label="확정 후 연결할 계획"><select required value={canReview && target === 'later' ? 'later' : targetId} onChange={e => setTarget(e.target.value)}>
        <option value="">작업 유형과 기간이 맞는 계획 선택</option>{canReview && <option value="later">활동만 확정하고 나중에 연결</option>}
        {candidates.map(p => <option key={p.plan_id} value={p.plan_id}>{p.title} · {p.planned_start_date} ~ {p.planned_end_date}</option>)}
      </select></Field>}
      {correcting && <p>이 활동은 반려 상태가 됩니다. 담당자가 보완해 재제출하면 다시 검토하고 계획에 연결하세요.</p>}
      <Field label="수행 기록 검토 의견"><textarea maxLength={2000} rows={3} required={returning} value={comment} onChange={e => setComment(e.target.value)} /></Field>
      <button className={button(true)} disabled={!canSave || !!state.error || links.loading || !!links.error || w.context.loading || !!w.context.error}>{correcting ? '사유를 기록하고 확정 취소' : canReview ? '수행 기록 검토 저장' : '계획 연결 다시 시도'}</button>
    </fieldset></form>}
    <MutationStatus state={mutation} />{matches[0] && activity.status === 'confirmed' && <button className={button()} onClick={() => w.navigate({ tab: 'reports', view: 'prepare', plan: matches[0].plan_id })}>보고서로 이어가기</button>}
  </>}</section>
}

export default function WorkspaceRecords({ workspace: w }) {
  const [filter, setFilter] = useState(w.hasPermission('farming_activity:review') ? 'draft' : '')
  const canCreate = (w.hasPermission('farming_activity:create') || w.editing && w.hasPermission('farming_activity:update')) && w.hasPermission('vision:read') && w.hasPermission('farming_plan:read')
  const visible = w.events.data?.filter(e => !filter || e.status === filter)
  const activityId = w.params.get('activity')
  const list = () => w.navigate({ view: null, activity: null })
  const back = <button className={button()} onClick={list}>수행 기록 목록으로</button>
  if (canCreate && w.view === 'write' && (!activityId || w.editing?.event_id === activityId)) return <div className="fw-live-stack">{back}
    <RecordForm key={w.planId} workspace={w} />
  </div>
  if (w.view === 'assess' && w.hasPermission('farming_assessment:read')) return <div className="fw-live-stack">{back}
    {w.plan ? <WorkspaceAssessment key={w.planId} workspace={w} /> : <p>평가할 작업 계획을 선택해 주세요.</p>}
  </div>
  if (activityId) return <div className="fw-live-stack">{back}<RecordDetail key={activityId} id={activityId} workspace={w} /></div>
  return <div className="fw-live-stack">
    <div className="fw-actions">{canCreate && <button className={button(true)} onClick={() => w.navigate({ view: 'write' })}>{w.draft.title || w.draft.description || w.selection.length ? '작성 이어가기' : '수행 기록 작성'}</button>}
      {w.hasPermission('farming_assessment:read') && <button className={button()} onClick={() => w.navigate({ view: 'assess' })}>작업 계획 이행 평가</button>}
    </div>
    <section className="fw-panel"><div className="fw-panel-head"><h2>{w.hasPermission('farming_activity:review') ? '제출된 수행 기록 검토' : '제출한 수행 기록'}</h2><button className={button()} onClick={w.changed}>수행 기록 새로고침</button></div><Field label="수행 기록 상태"><select value={filter} onChange={e => setFilter(e.target.value)}><option value="">전체</option><option value="draft">검토 대기</option><option value="confirmed">확정</option><option value="cancelled">반려</option></select></Field><QueryStatus state={w.events} /><QueryStatus state={w.context} />
      {visible?.length === 0 && <p>조건에 맞는 수행 기록이 없습니다.</p>}{visible?.map(a => <article className="fw-record" key={a.event_id}><span className="fw-tag">{STATUS[a.status]}</span><h3>{a.title}</h3><p>{dateTime(a.started_at)} · 증빙 {a.evidence_count}장</p><p className="fw-muted">{w.context.data?.matches.filter(m => m.event_id === a.event_id).map(m => m.plan.title).join(', ') || '계획 미연결'}</p><button className={button()} onClick={() => w.navigate({ activity: a.event_id })}>수행 기록 상세·검토</button></article>)}
    </section>
  </div>
}
