import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/useApp'
import {
  apiActivityReviews, apiFarmingActivity, apiFarmingPlan, apiPlanMatches, apiPlanPreview,
  apiPlanSubmissions, apiReviewActivity,
} from '../lib/api'
import { canConfirmActivity, reviewActivity } from '../lib/activityReview'
import { activityTypeLabel, workflowDate, workflowError, workflowTime } from '../lib/workflow'
import { MutationStatus, QueryStatus, ReviewHistory, useWorkflowMutation, useWorkflowQuery } from '../components/WorkflowUI'
import PagedList from '../components/PagedList'
import RecordPhotos from './farming-workspace/RecordPhotos'
import { EvidenceDetail } from './farming-workspace/WorkspaceGallery'
import { EvidencePhoto, STATUS } from './farming-workspace/WorkspaceShared'
import './ActivityReviewPanel.css'

const assessmentLabels = { fulfilled: '이행', not_fulfilled: '미이행', unable_to_determine: '판단 불가' }

function PlanComparison({ activity, version, children }) {
  const { hasPermission } = useApp()
  const planId = activity.plan_id || activity.matched_plan_id
  const plan = useWorkflowQuery(async signal => {
    if (!planId || !hasPermission('farming_plan:read')) return null
    const data = await apiFarmingPlan(planId, signal)
    if (data.plant_id !== activity.plant_id || data.plan_id !== planId) {
      throw new Error('제출 기록과 계획의 발전소 또는 계획 번호가 일치하지 않습니다.')
    }
    return data
  }, [planId, activity.plant_id, activity.updated_at, version])
  const details = plan.data
  const reference = useWorkflowQuery(async signal => {
    if (!details) return null
    const [submissions, matches, assessment] = await Promise.allSettled([
      details.submission_id ? apiPlanSubmissions(activity.plant_id, signal) : [],
      hasPermission('farming_match:read') ? apiPlanMatches(planId, signal) : null,
      hasPermission('farming_assessment:read') ? apiPlanPreview(planId, signal) : null,
    ])
    const submission = submissions.value?.find(item => item.plant_id === activity.plant_id &&
      item.submission_id === details.submission_id && item.plans?.some(p => p.plan_id === planId))
    const match = matches.value?.find(item => item.plan_id === planId && item.event_id === activity.event_id)
    const preview = assessment.value
    return {
      crop: submission?.crop_name,
      connection: matches.value ? (match ? '연결 완료' : '미연결') : '미제공',
      assessment: preview?.plan_id === planId ? (assessmentLabels[preview.final_assessment] ||
        (preview.final_assessment === null ? '미평가' : '미제공')) : '미제공',
      failed: [submissions, matches, assessment].some(result => result.status === 'rejected'),
    }
  }, [details, activity.event_id, version])
  const day = activity.started_at ? workflowDate(activity.started_at) : ''
  const inPeriod = day && details?.planned_start_date && details.planned_end_date
    ? day >= details.planned_start_date && day <= details.planned_end_date : null
  return <div className="activity-comparison" role="group" aria-label="영농계획 및 활동 증빙 비교">
    <section>
      <h3>영농계획</h3>
      <QueryStatus state={plan} />
      {!plan.loading && !plan.error && !details && <p>{planId ? '계획 조회 권한이 없습니다.' : '제출 계획 미연결'}</p>}
      {details && <>
        <strong>{details.title}</strong>
        <p>{activityTypeLabel(details.activity_type)} · {details.status === 'cancelled' ? '취소된 계획' : '예정 작업'}</p>
        <p>예정 기간 {details.planned_start_date} ~ {details.planned_end_date}</p>
        <p>작물 {reference.data?.crop || '미제공'}</p>
        {details.description && <p className="workflow-copy">{details.description}</p>}
        <QueryStatus state={reference} />
        {reference.data && <><p>{reference.data.connection === '연결 완료' ? '연결된 계획: ' + details.title : '계획 연결 상태 · ' + reference.data.connection}</p>
          <p>서버 최종 평가 {reference.data.assessment}</p>
          {reference.data.failed && <p role="alert">일부 참고 정보 조회 실패 <button className="icon-btn" onClick={reference.reload}>다시 조회</button></p>}
        </>}
      </>}
    </section>
    <section>
      <h3>제출된 영농활동</h3>
      <strong>{activity.title}</strong>
      <p>{activityTypeLabel(activity.activity_type)}</p>
      <p>작업일 {workflowTime(activity.started_at)}{activity.ended_at && ' ~ ' + workflowTime(activity.ended_at)}</p>
      <p>등록자 {activity.created_by_name || activity.created_by_user_id || '미제공'}</p>
      <p>제출 계획 {activity.plan_id ? details?.title || activity.plan_id : '미연결'}</p>
      <p>최근 수정 {workflowTime(activity.updated_at)}</p>
      {inPeriod != null && <p className="text-muted">작업일 비교 · 계획 기간 {inPeriod ? '안' : '밖'} (참고)</p>}
      <p className="workflow-copy">{activity.description || '등록된 수행 내용이 없습니다.'}</p>
    </section>
    {children}
  </div>
}

function Decision({ activity, workspace, formRef, onChanged, onBusy, loading }) {
  const { hasPermission } = useApp()
  const mutation = useWorkflowMutation()
  const [decision, setDecision] = useState('')
  const [comment, setComment] = useState('')
  const label = workspace ? '수행 기록' : '활동'
  const canConfirm = canConfirmActivity(activity, hasPermission)
  const returning = decision === 'cancelled'
  const ready = returning ? !!comment.trim() : decision === 'confirmed' && canConfirm
  useEffect(() => {
    onBusy?.(mutation.busy)
    return () => onBusy?.(false)
  }, [mutation.busy, onBusy])
  const submit = event => {
    event.preventDefault()
    if (!ready || loading || mutation.busy) return
    mutation.run(async () => {
      try {
        await reviewActivity(activity, decision, comment, apiReviewActivity, hasPermission)
      } catch (error) {
        if ([0, 404, 409].includes(error.status) || error.status >= 500) {
          setDecision('')
          onChanged(error)
        }
        throw error
      }
    }, () => {
      setDecision('')
      setComment('')
      onChanged()
    })
  }
  return <form className="workflow-form fw-review-decision" tabIndex={-1} ref={formRef} onSubmit={submit}>
    <h3>영농활동 전체 검토</h3>
    <p className="text-muted">계획, 수행 내용과 제출 사진을 함께 검토해 활동 전체의 이행 여부를 판단해 주세요.</p>
    <fieldset disabled={mutation.busy || loading}>
      <label>{label} 검토 결과<select aria-label={label + ' 검토 결과'} required value={decision} onChange={e => setDecision(e.target.value)}>
        <option value="">결과 선택</option>
        {activity.evidence.length > 0 && <option value="confirmed" disabled={!canConfirm}>이행 확인</option>}
        <option value="cancelled">반려</option>
      </select></label>
      {!canConfirm && <p>{!activity.evidence.length ? '첨부 사진이 없어 이행 확인을 할 수 없습니다.'
        : !hasPermission('vision:read') ? '사진 조회 권한이 필요합니다.'
        : activity.evidence_count != null && activity.evidence_count !== activity.evidence.length ? '제출 사진 수를 확인할 수 없습니다. 최신 기록을 다시 조회해 주세요.'
        : '계획 기반 활동의 이행 확인에는 계획 매칭 수정 권한이 필요합니다.'}</p>}
      <label>{label} 검토 의견<textarea aria-label={label + ' 검토 의견'} value={comment} onChange={e => setComment(e.target.value)}
        required={returning} rows={3} maxLength={2000} placeholder={returning ? '반려 사유를 입력해 주세요.' : '검토 의견 입력 (선택)'} /></label>
      <button type="submit" className="btn-primary" disabled={!ready}>{mutation.busy ? '처리 중…' : label + ' 검토 저장'}</button>
    </fieldset>
    <MutationStatus state={mutation} />
  </form>
}

export default function ActivityReviewPanel({ id, plantId, workspace = false, onBusy, onChanged }) {
  const { user, hasPermission } = useApp()
  const [version, setVersion] = useState(0)
  const [photo, setPhoto] = useState('')
  const [savedVersion, setSavedVersion] = useState(null)
  const [error, setError] = useState(null)
  const panel = useRef(null)
  const form = useRef(null)
  const state = useWorkflowQuery(async signal => {
    const data = await apiFarmingActivity(id, signal)
    if (data.plant_id !== plantId || data.event_id !== id || !Array.isArray(data.evidence) || data.evidence.some(item => !item.analysis_id)) {
      throw new Error('현재 발전소의 수행 기록과 첨부 사진을 확인할 수 없습니다.')
    }
    return data
  }, [id, plantId, version], true, { pollWhileVisible: true })
  const activity = state.data
  const reviews = useWorkflowQuery(signal => activity ? apiActivityReviews(id, signal) : [],
    [id, activity?.status, activity?.updated_at, version])
  const rejection = reviews.data?.find(item => item.new_status === 'cancelled')
  const canReview = !state.error && hasPermission('farming_activity:review') && activity?.status === 'draft' && !!activity.updated_at
  const refresh = error => {
    setSavedVersion(error ? null : activity.updated_at)
    setError(error ? workflowError(error, true) : null)
    setVersion(v => v + 1)
    onChanged()
  }
  useEffect(() => {
    if (!workspace) panel.current?.scrollIntoView({ block: 'start' })
  }, [id, workspace])
  useEffect(() => { setPhoto('') }, [activity?.updated_at])
  const showingPhoto = photo && activity?.evidence.some(item => item.analysis_id === photo)
  return <>
  {showingPhoto && <section className="fw-panel">
    <button className="fw-button" onClick={() => setPhoto('')}>수행 기록 검토로 돌아가기</button>
    <EvidenceDetail key={photo} id={photo} activity={activity} workspace={{ user, plantId, hasPermission, version }} />
  </section>}
  <section hidden={!!showingPhoto} ref={panel} className="card fw-activity-detail activity-review" aria-label={workspace ? '운영 수행 기록 상세' : '영농활동 상세'}>
    <QueryStatus state={state} />
    {activity && <>
      <div className="fw-panel-head workflow-card-heading">
        <h2>{activity.title}</h2>
        <span className="fw-tag" data-status={activity.status}>{activity.status === 'confirmed' ? '이행 확인' : STATUS[activity.status] || '상태 확인 필요'}</span>
        {canReview && <button className="icon-btn" onClick={() => { form.current?.focus(); form.current?.scrollIntoView({ block: 'nearest' }) }}>
          {workspace ? '검토 결과 입력' : '검토 결과 입력으로 이동'}
        </button>}
      </div>
      <PlanComparison activity={activity} version={version}>
        <section className="activity-photos">
          <h3>제출 증빙 사진 ({activity.evidence.length}장)</h3>
          {hasPermission('vision:read') ? <RecordPhotos photos={activity.evidence} onDetail={setPhoto} /> : <p>사진 조회 권한이 없습니다.</p>}
          {hasPermission('vision:read') && <PagedList items={activity.evidence} label="제출 증빙 사진" size={6}>
            {(photos, start) => <div className="review-photo-list">{photos.map((item, index) =>
              <button type="button" key={item.analysis_id} onClick={() => setPhoto(item.analysis_id)}>
                <EvidencePhoto id={item.analysis_id} type="source" />
                <span>사진 {start + index + 1} · {STATUS[item.vision_status] || '상태 미제공'}</span>
                <small>{workflowTime(item.evidence_at)}</small>
              </button>)}</div>}
          </PagedList>}
          <p className="text-muted">사진과 AI 분석은 활동 전체를 검토할 때 참고합니다.</p>
        </section>
      </PlanComparison>
      {activity.status === 'cancelled' && rejection && <div className="workflow-error"><b>반려 사유</b><p>{rejection.comment}</p></div>}
      {activity.status === 'draft' && !activity.updated_at && <p role="alert">수정 시각을 확인할 수 없어 검토를 저장할 수 없습니다.</p>}
      {error && <p role="alert" className="workflow-error">{error}</p>}
      {canReview && savedVersion === activity.updated_at && !state.loading && <p role="status">저장한 결과가 아직 반영되지 않았습니다. 최신 기록을 다시 확인해 주세요. <button className="icon-btn" onClick={state.reload}>다시 조회</button></p>}
      {canReview && <Decision key={activity.updated_at + ':' + version} activity={activity} workspace={workspace}
        formRef={form} loading={state.loading || savedVersion === activity.updated_at} onChanged={refresh} onBusy={onBusy} />}
      <QueryStatus state={reviews} />
      {reviews.data && <ReviewHistory items={reviews.data} activity />}
    </>}
  </section>
  </>
}
