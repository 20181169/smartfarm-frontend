import PagedList from '../../components/PagedList'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CalendarDays, ChevronRight, FileText } from 'lucide-react'
import { apiAvailableEvidence, apiCreateActivity, apiResubmitActivity, apiFarmingActivity, apiActivityReviews } from '../../lib/api'
import { activityPayload, activityStartFromEvidence, planActivityIssues, photoAttachmentIssue, workflowClock, workflowDate } from '../../lib/workflow'
import ActivityReviewPanel from '../ActivityReviewPanel'
import { usesActivityReview } from '../../lib/permissions'
import { QueryStatus, MutationStatus, ReviewHistory, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import { EvidenceDetail } from './WorkspaceGallery'
import { Field, STATUS, EvidencePhoto, dateTime, button } from './WorkspaceShared'
import RecordPhotos from './RecordPhotos'
import EvidenceDuplicateNotice from './EvidenceDuplicateNotice'

function RecordForm({ workspace: w }) {
  const [error, setError] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const title = w.draft.title ?? (w.plan ? w.plan.title + ' 수행' : '')
  const description = w.draft.description ?? ''
  const mutation = useWorkflowMutation()
  const canAttach = w.plan?.status === 'scheduled' && (!w.editing?.plan_id || w.editing.plan_id === w.plan.plan_id)
  const submittedPlanId = w.editing ? w.editing.plan_id : w.plan?.plan_id
  const available = useWorkflowQuery(signal => canAttach ? apiAvailableEvidence(w.plantId, w.editing?.event_id, signal, submittedPlanId) : Promise.resolve(null), [canAttach, w.plantId, w.editing?.event_id, submittedPlanId, w.version])
  const attach = w.params.get('attach')
  useEffect(() => {
    if (!attach || !available.data || !canAttach) return
    const photo = available.data.find(p => p.analysis_id === attach)
    const issue = photo ? photoAttachmentIssue(photo, w.plan) : '이 사진을 첨부할 수 없습니다. 다른 사진을 선택해 주세요.'
    if (issue) setError(issue)
    else w.updateDraft(d => ({ selection: [...new Set([...(d.selection || []), attach])].slice(0, 100), allDates: true }))
    w.navigate({ attach: null }, { replace: true })
  }, [attach, available.data, canAttach])
  const photos = w.selection.map(id => available.data?.find(p => p.analysis_id === id))
  const startedAt = activityStartFromEvidence(photos)
  const evidenceDay = startedAt ? workflowDate(startedAt) : ''
  const today = workflowDate()
  const defaultDay = w.plan && (today < w.plan.planned_start_date || today > w.plan.planned_end_date) ? w.plan.planned_start_date : today
  const workDay = w.draft.workDay ?? (evidenceDay || defaultDay)
  const allDates = !!w.draft.allDates
  const choices = (available.data || []).filter(photo => allDates || workflowDate(photo.captured_at || photo.analyzed_at || null) === workDay)
  const listedPhotos = selectedOnly ? w.selection.map((id, index) => photos[index] || { analysis_id: id, unavailable: true }) : choices
  function togglePhoto(id, selected) {
    setError('')
    if (selected && w.selection.length === 1) setSelectedOnly(false)
    w.updateDraft(current => ({
      selection: selected ? current.selection.filter(value => value !== id) : [...(current.selection || []), id],
      photoDays: { ...current.photoDays, [id]: workflowDate(activityStartFromEvidence([available.data?.find(p => p.analysis_id === id)])) },
    }))
  }
  const openOriginal = id => w.navigate({ tab: 'gallery', view: 'record-original', evidence: id, plan: w.planId })
  const planIssues = w.plan && available.data && photos.length && photos.every(Boolean)
    ? planActivityIssues(w.plan, { plant_id: w.plantId, activity_type: w.plan.activity_type, started_at: startedAt })
    : []
  if (photos.some(photo => photo && !workflowDate(photo.captured_at || photo.analyzed_at || null))) planIssues.push('날짜를 확인할 수 없는 사진이 있습니다.')
  if (workDay && evidenceDay && workDay !== evidenceDay) planIssues.push(`선택한 증빙의 활동 시작일은 ${evidenceDay}입니다. 작업일 또는 첨부 사진을 확인해 주세요.`)
  if (!canAttach) {
    const scheduled = w.plans.data?.filter(plan => plan.status === 'scheduled')
    return <section className="fw-panel fw-record-editor">
      <h2>수행 기록 작성</h2>
      <QueryStatus state={w.plans} />
      {w.editing && scheduled && <p>{w.editing.plan_id ? '제출한 작업 계획이 예정 상태여야 보완할 수 있습니다.' : '수행 기록 상세에서 보완할 작업 계획을 선택해 주세요.'}</p>}
      {!w.editing && scheduled?.length > 0 && <Field label="작업 선택"><select value="" onChange={e => w.navigate({ plan: e.target.value })}>
        <option value="">작업을 선택하세요</option>
        {scheduled.map(plan => <option key={plan.plan_id} value={plan.plan_id}>{plan.title} · {plan.planned_start_date} ~ {plan.planned_end_date}</option>)}
      </select></Field>}
      {!w.editing && scheduled?.length === 0 && <>
        <p>수행 기록을 작성할 작업 계획이 없습니다.</p>
        {w.hasPermission('farming_plan:create') && w.hasPermission('crop_guide:read') && <button className={button(true)} onClick={() => w.navigate({ tab: 'plan', view: 'new-plan' })}>가이드로 영농계획 작성</button>}
      </>}
    </section>
  }
  return <section className="fw-panel fw-record-editor" aria-label="수행 내용 작성">
    <header><h2>{w.plan.title} {w.editing ? '수행 기록 보완' : '수행 기록 작성'}</h2>
      <p className="fw-muted">작업 기간 {w.plan.planned_start_date} ~ {w.plan.planned_end_date}</p>
    </header>
    {w.editing && <ReviewHistory items={w.draft.reviews || []} />}
    <QueryStatus state={w.plans} /><QueryStatus state={available} />
    <form className="fw-form" onSubmit={e => {
      e.preventDefault(); setError('')
      let payload
      try {
        if (!w.plan || w.plan.status !== 'scheduled') throw new Error('취소되지 않은 작업 계획을 선택해 주세요.')
        if (photos.some(p => !p)) throw new Error('사용할 수 없는 사진이 있습니다. 사진을 새로 조회하고 선택을 확인해 주세요.')
        if (planIssues.length) throw new Error(planIssues.join(' · '))
        payload = activityPayload({ title, description, activity_type: w.plan.activity_type }, w.selection, w.editing ? null : w.plantId, submittedPlanId)
      } catch (err) { setError(err.message); return }
      mutation.run(async () => {
        try { return await (w.editing ? apiResubmitActivity(w.editing.event_id, payload) : apiCreateActivity(payload)) }
        catch (e) { if ([0, 404, 409].includes(e.status) || e.status >= 500) w.changed(); throw e }
      }, activity => {
        w.clearDraft(); w.changed(); w.navigate({ activity: activity.event_id, view: null, tab: 'records' })
      })
    }}><fieldset className="fw-live-fieldset" disabled={mutation.busy || available.loading || !!available.error}>
      <Field label="작업일"><input required type="date" min={w.plan?.planned_start_date} max={w.plan?.planned_end_date} value={workDay}
        onChange={e => { const workDay = e.target.value; setError(''); setSelectedOnly(false); w.updateDraft(() => ({ workDay, allDates: false })) }} /></Field>
      <section className="fw-record-evidence" aria-label="첨부 사진">
        <PagedList key={selectedOnly ? 'selected' : allDates ? 'all' : workDay} items={listedPhotos} size={6} label="첨부 가능한 사진">{pageItems => <>
        <div className="fw-record-evidence-head">
          <h3>첨부 사진 <span>{w.selection.length}장</span></h3>
          <div className="fw-actions">
            {(selectedOnly || available.data && w.selection.some(id => !pageItems.some(photo => photo.analysis_id === id))) &&
              <button type="button" className={button()} onClick={() => setSelectedOnly(!selectedOnly)}>{selectedOnly ? '사진 목록으로' : '선택한 사진 보기'}</button>}
            {!selectedOnly && <button type="button" className={button()} aria-pressed={allDates} onClick={() => w.updateDraft(() => ({ allDates: !allDates }))}>{allDates ? '작업일 사진만 보기' : '다른 날짜에서 찾기'}</button>}
          </div>
        </div>
        {startedAt && <p className="fw-record-date"><strong>활동 시작일 {workflowDate(startedAt)}</strong> · 가장 이른 촬영일 기준이며, 촬영일이 없으면 분석일을 사용합니다.</p>}
        {planIssues.length > 0 && <p className="fw-error" role="alert">{planIssues.join(' · ')}</p>}
        <EvidenceDuplicateNotice ids={w.selection} />
        {available.data && !listedPhotos.length && <p className="fw-muted">{allDates ? '첨부 가능한 사진이 없습니다.' : '이 작업일에 첨부할 수 있는 사진이 없습니다.'}</p>}
        <div className="fw-record-photo-grid">{pageItems.map(photo => {
          const id = photo.analysis_id
          const issue = photoAttachmentIssue(photo, w.plan, evidenceDay)
          const selected = w.selection.includes(id)
          return <article className="fw-photo-card" key={id}>
            <button type="button" className="fw-photo-open" aria-label={`사진 ${id} 원본 보기`} onClick={() => openOriginal(id)}>
              <EvidencePhoto id={id} type="source" /><span className="fw-photo-type">원본 보기</span>
            </button>
            <div className="fw-photo-body"><span className="fw-tag">{STATUS[photo.status]}</span><p>{photo.unavailable ? '사용할 수 없는 사진' : `${photo.captured_at ? '촬영일' : '분석일 기준'} · ${dateTime(photo.captured_at || photo.analyzed_at)}`}</p>
              <label className="fw-check"><input type="checkbox" aria-label={`수행 증빙 ${id}`} checked={selected} disabled={!selected && (!!issue || w.selection.length >= 100)}
                onChange={() => togglePhoto(id, selected)} />{photo.unavailable ? '첨부 해제' : issue || '수행 기록에 첨부'}</label>
            </div>
          </article>
        })}</div></>}</PagedList>
      </section>
      <Field label="수행 기록 제목"><input required maxLength={200} value={title} onChange={e => { const value = e.target.value; w.updateDraft(() => ({ title: value })) }} /></Field>
      <Field label="수행 내용"><textarea rows={4} maxLength={4000} value={description} onChange={e => { const value = e.target.value; w.updateDraft(() => ({ description: value })) }} /></Field>
      <footer className="fw-record-submit">
        <button type="button" className={button()} onClick={() => { w.clearDraft(); w.navigate({ view: null }) }}>작성 취소</button>
        <button type="submit" className={button(true)} disabled={!w.selection.length || !w.plan || !!planIssues.length || photos.some(p => !p)}>{w.editing ? '보완 후 다시 제출' : '수행 기록 제출'}</button>
      </footer>
    </fieldset></form>{error && <p className="fw-error" role="alert">{error}</p>}<MutationStatus state={mutation} />
  </section>
}

function PlanCandidates({ plans, record }) {
  const candidates = plans.filter(plan => !planActivityIssues(plan, record).length)
  const links = candidates.map(plan =>
    <Link key={plan.plan_id} to={'/farming-workspace?' + new URLSearchParams({ tab: 'plan', plan: plan.plan_id })}>
      <strong>{plan.title}</strong><small>계획 기간 {plan.planned_start_date} ~ {plan.planned_end_date}</small>
    </Link>)
  return <div className="review-plan-context">
    {candidates.length > 1
      ? <details><summary>연결 후보 계획 {candidates.length}건</summary>{links}</details>
      : <><span>연결 후보 계획</span>{candidates.length ? links : <p>작업 유형과 작업일이 맞는 계획이 없습니다.</p>}</>}
  </div>
}

function RequestedPlan({ activity, plans }) {
  if (!activity.plan_id || activity.plan_id === activity.matched_plan_id && activity.status !== 'draft') return null
  const plan = plans?.find(row => row.plan_id === activity.plan_id)
  return <p>제출 계획 · {plan ? <Link to={'/farming-workspace?' + new URLSearchParams({ tab: 'plan', plan: plan.plan_id })}>{plan.title}</Link> : activity.plan_id}</p>
}

function activityMatches(activity, plans) {
  const id = activity?.matched_plan_id
  if (!id) return []
  return [{ plan_id: id, plan: plans?.find(p => p.plan_id === id) || { title: id } }]
}

function MatchedPlans({ matches, status, reviewer }) {
  if (status === 'cancelled' && matches.length) return <p>이전 연결 · {matches.map(m => m.plan.title).join(', ')} (이행 집계 제외)</p>
  if (reviewer && matches.length) return <p className="fw-muted">연결된 계획: {matches.map(m => m.plan.title).join(', ')}</p>
  if (status !== 'confirmed' || !matches.length) return null
  return <>{matches.map(({ plan }) =>
    <Link key={plan.plan_id} className={button()} to={{ search: '?' + new URLSearchParams({ tab: 'plan', plan: plan.plan_id }) }}>{plan.title} 계획 보기</Link>
  )}</>
}

function RecordDetail({ id, workspace: w }) {
  const state = useWorkflowQuery(async signal => {
    const data = await apiFarmingActivity(id, signal)
    if (data.plant_id !== w.plantId) throw new Error('현재 발전소의 수행 기록이 아닙니다.')
    return data
  }, [id, w.version], true, { pollWhileVisible: true })
  const activity = state.data
  const reviews = useWorkflowQuery(signal => apiActivityReviews(id, signal), [id, w.version, activity?.status, activity?.updated_at], true)
  const [evidence, setEvidence] = useState('')
  const canReadLinks = w.hasPermission('farming_match:read') && w.hasPermission('farming_plan:read')
  const bound = !!activity?.plan_id
  const matches = activityMatches(activity, w.plans.data)
  const reportPlan = matches.find(match => match.plan_id === w.planId) || matches[0]
  const candidates = activity ? (w.plans.data || []).filter(plan => !planActivityIssues(plan, activity).length) : []
  const [revisionTarget, setRevisionTarget] = useState('')
  const scheduled = (w.plans.data || []).filter(p => p.status === 'scheduled')
  const revisionPlan = activity?.plan_id || revisionTarget || matches[0]?.plan_id || (candidates.length === 1 ? candidates[0].plan_id : '')
  if (evidence) return <section className="fw-panel">
    <button className={button()} onClick={() => setEvidence('')}>수행 기록 검토로 돌아가기</button>
    <EvidenceDetail key={evidence} id={evidence} workspace={w} activity={activity} />
  </section>
  return <section className="fw-panel fw-activity-detail" aria-label="운영 수행 기록 상세"><QueryStatus state={state} />{activity && <>
    <header className="fw-activity-header">
      <div className="fw-panel-head"><h2>{activity.title}</h2><span className="fw-tag" data-status={activity.status}>{activity.status === 'cancelled' && (matches.length || reviews.data?.[0]?.previous_status === 'confirmed') ? '확정 취소' : STATUS[activity.status] || activity.status}</span></div>
      <p><CalendarDays size={15} aria-hidden="true" />작업일 <time dateTime={activity.started_at}>{dateTime(activity.started_at)}</time></p>
      {reportPlan && activity.status === 'confirmed' && w.hasPermission('report:read') && <button className={button(true) + ' fw-record-report'} onClick={() => w.navigate({ tab: 'reports', view: 'prepare', plan: reportPlan.plan_id })}><FileText size={16} />{w.hasPermission('report:generate') ? '기간 보고서 작성' : '기간별 이행 현황 조회'}</button>}
    </header>
    <section className="fw-activity-notes">
      <h3>수행 내용</h3>
      <p className="fw-prewrap">{activity.description || '등록된 수행 내용이 없습니다.'}</p>
      <div className="fw-record-resources">
        {w.hasPermission('vision:read')
          ? <RecordPhotos photos={activity.evidence} onDetail={setEvidence} />
          : <span className="fw-muted">사진 조회 권한이 없습니다.</span>}

    {w.hasPermission('farming_plan:read') && <RequestedPlan activity={activity} plans={w.plans.data} />}
    {canReadLinks && <MatchedPlans matches={matches} status={activity.status} reviewer={false} />}
      </div>
    {w.hasPermission('vision:read') && <EvidenceDuplicateNotice ids={activity.evidence.map(p => p.analysis_id)} />}
    </section>
    {activity.status === 'cancelled' && w.hasPermission('farming_activity:update') && <>
      {!bound && <Field label="보완할 작업 계획"><select value={revisionPlan} onChange={e => setRevisionTarget(e.target.value)}><option value="">계획 선택</option>{scheduled.map(p => <option key={p.plan_id} value={p.plan_id}>{p.title}</option>)}</select></Field>}
      <button className={button(true)} disabled={!revisionPlan} onClick={() => {
        w.updateDraft(() => ({ editing: activity, title: activity.title, description: activity.description || '', selection: activity.evidence.map(p => p.analysis_id), reviews: reviews.data || [] }), revisionPlan)
        w.navigate({ view: 'write', plan: revisionPlan, activity: id })
      }}>수행 기록 보완·재제출</button>
    </>}
    <div className="fw-activity-history">
    <QueryStatus state={reviews} />{reviews.data && <ReviewHistory items={reviews.data} />}
    {activity.status === 'draft' && activity.updated_at && reviews.data?.some(r => r.new_status === 'cancelled') &&
      <p>보완 후 검토 대기 · 최근 수정 {dateTime(activity.updated_at)}</p>}
    </div>
  </>}</section>
}

export default function WorkspaceRecords({ workspace: w }) {
  const scoped = w.params.get('scope') === 'plan'
  const canReadLinks = w.hasPermission('farming_match:read') && w.hasPermission('farming_plan:read')
  const scope = scoped ? 'plan' : 'plant'
  const reviewer = w.hasPermission('farming_activity:review')
  const [filters, setFilters] = useState({ plan: '', plant: reviewer ? 'draft' : '' })
  const showCandidates = reviewer && w.hasPermission('farming_plan:read')
  const filter = filters[scope]
  const canCreate = (w.hasPermission('farming_activity:create') || w.editing && w.hasPermission('farming_activity:update')) && w.hasPermission('vision:read') && w.hasPermission('farming_plan:read')
  const records = w.events.data
  const visible = filter ? records?.filter(e => e.status === filter) : records
  const activityId = w.params.get('activity')
  const hasDraft = Object.keys(w.draft).length > 0
  const list = () => w.navigate({ view: null, activity: null, attach: null })
  const back = w.params.get('origin') === 'assessment'
    ? <button className={button()} onClick={() => w.go('assessment')}><ArrowLeft size={16} />평가로 돌아가기</button>
    : <button className={button()} onClick={list}><ArrowLeft size={16} aria-hidden="true" />수행 기록 목록으로</button>
  if (canCreate && w.view === 'write' && (!activityId || w.editing?.event_id === activityId)) return <div className="fw-live-stack fw-record-write">{back}
    <RecordForm key={w.planId} workspace={w} />
  </div>
  if (activityId) return <div className="fw-live-stack fw-activity-page">{back}{usesActivityReview(w.user) ? <ActivityReviewPanel key={activityId} id={activityId} plantId={w.plantId} workspace onChanged={w.changed} /> : <RecordDetail key={activityId} id={activityId} workspace={w} />}</div>
  return <div className="fw-live-stack">
    <section className="fw-panel fw-record-list"><div className="fw-panel-head">
      <h2>{scoped ? '이 계획의 수행 기록' : reviewer ? '수행 기록 검토' : '수행 기록'}</h2>
      <div className="fw-actions">
        {canCreate && <button className={button(true)} onClick={() => w.navigate({ view: 'write', plan: scoped || hasDraft ? w.planId : '' })}>{hasDraft ? '작성 이어가기' : '수행 기록 작성'}</button>}
        {w.user.roleCode !== 'INSPECTOR' && w.hasPermission('farming_plan:read') && w.hasPermission('farming_assessment:read') && <button className={button()} onClick={() => w.go('assessment')}>이행 평가 결과</button>}
        {(w.plan || scoped) && <button className={button()} onClick={() => w.navigate({ scope: scoped ? null : 'plan', plan: w.planId })}>{scoped ? '발전소 전체 기록 보기' : '선택한 계획의 기록 보기'}</button>}
      </div>
    </div>
      {scoped && w.plan && <p>{w.plan.title} · {w.plan.planned_start_date} ~ {w.plan.planned_end_date}</p>}
      {reviewer ? <div className="fw-review-filters" role="group" aria-label="수행 기록 상태">
        {['draft', 'confirmed', 'cancelled', ''].map(status => <button type="button" key={status} aria-pressed={filter === status}
          onClick={() => setFilters({ ...filters, [scope]: status })}>{STATUS[status] || '전체'} {records && <strong>{status ? records.filter(row => row.status === status).length : records.length}</strong>}</button>)}
      </div> : <Field label="수행 기록 상태"><select value={filter} onChange={e => setFilters({ ...filters, [scope]: e.target.value })}><option value="">전체</option><option value="draft">검토 대기</option><option value="confirmed">확정</option><option value="cancelled">반려</option></select></Field>}
      <QueryStatus state={w.events} />
      {showCandidates && visible?.some(a => a.status === 'draft') && <QueryStatus state={w.plans} />}
      {visible?.length === 0 && <p>{scoped && !filter ? '이 계획에 연결된 수행 기록이 없습니다.' : '조건에 맞는 수행 기록이 없습니다.'}</p>}
      <PagedList items={visible} label="수행 기록" key={scope + w.planId + filter}>{pageItems => pageItems?.map(a => <article className="fw-record fw-review-row" key={a.event_id}>
        <span className="fw-tag" data-status={a.status}>{a.status === 'cancelled' && a.matched_plan_id ? '확정 취소' : STATUS[a.status]}</span>
        <div className="fw-record-info">
          <h3>{a.title}</h3>
          <p>작업일 {workflowDate(a.started_at || null) || '미등록'} {workflowClock(a.started_at)} · <span className="fw-no-wrap">증빙 {a.evidence_count}장</span></p>
          {w.hasPermission('farming_plan:read') && <RequestedPlan activity={a} plans={w.plans.data} />}
          {canReadLinks && (reviewer || a.status === 'cancelled') && <MatchedPlans matches={activityMatches(a, w.plans.data)} status={a.status} reviewer={reviewer} />}
          {showCandidates && !a.plan_id && a.status === 'draft' && w.plans.data && !w.plans.error && !w.plans.loading &&
            <PlanCandidates plans={w.plans.data} record={a} />}
        </div>
        <div className="fw-actions">
          {canReadLinks && !reviewer && a.status === 'confirmed' && <MatchedPlans matches={activityMatches(a, w.plans.data)} status={a.status} reviewer={false} />}
          <button className={button(reviewer && a.status === 'draft')} onClick={() => w.navigate({ activity: a.event_id })}>{reviewer ? '수행 기록 상세·검토' : '상세 보기'}</button>
        </div>
      </article>)}</PagedList>
    </section>
  </div>
}
