import { useEffect, useRef, useState } from 'react'
import { Upload, CalendarDays, Search } from 'lucide-react'
import { apiCameraDevices, apiVisionAnalyses, apiAssessmentAnalysis, apiVisionReviews, apiReviewVision, apiDetectTractor } from '../../lib/api'
import { ListPagination } from '../../components/PagedList'
import { usesActivityReview } from '../../lib/permissions'
import { canReviewVision, canRunVision } from '../../lib/uiPolicy'
import { usableWorkspaceEvidence } from '../../lib/farmingWorkspace'
import { photoAttachmentIssue, workflowClock, workflowDate } from '../../lib/workflow'
import { visionFilters } from '../../lib/camera'
import { QueryStatus, MutationStatus, ReviewHistory, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import { Field, PlanSelect, EvidencePhoto, STATUS, dateTime, button } from './WorkspaceShared'

const GALLERY_PAGE_SIZE = 6

function PhotoUpload({ workspace: w, close }) {
  const [files, setFiles] = useState([]), [messages, setMessages] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const active = useRef(null), alive = useRef(false)
  useEffect(() => { alive.current = true; return () => { alive.current = false; active.current?.abort() } }, [])
  async function upload() {
    if (active.current || !files.length || !canRunVision(w.user)) return
    if (files.length > 20 || files.some(f => !f.type.startsWith('image/') || f.size > 8 * 1024 * 1024)) { setError('이미지 파일을 최대 20장, 각 8MB 이하로 선택해 주세요.'); return }
    const abort = new AbortController(); active.current = abort; setBusy(true); setError(''); setMessages([])
    try {
      for (const file of files) {
        if (abort.signal.aborted) break
        await apiDetectTractor({ plantId: w.plantId, blob: file, threshold: .35, signal: abort.signal })
        if (alive.current) setFiles(remaining => remaining.filter(item => item !== file))
        if (alive.current) setMessages(previous => [...previous, `${file.name} · 분석 저장 완료`])
      }
      if (alive.current) setFiles([])
    } catch (e) { if (alive.current) setError(e.name === 'AbortError' || e.status === 0 ? '처리가 중단되었거나 저장 결과를 확인하지 못했습니다. 갤러리를 새로 조회한 뒤 미처리 사진만 다시 선택하세요.' : e.message) }
    finally { active.current = null; if (alive.current) { setBusy(false); w.changed() } }
  }
  return <section className="fw-panel"><div className="fw-panel-head"><h2>사진 업로드 · AI 분석</h2><button className={button()} disabled={busy} onClick={close}>사진 목록으로</button></div><div className="fw-guide-body"><p className="fw-muted">선택한 사진을 한 장씩 분석해 서버에 저장합니다. 계획에 첨부할 후보 또는 확정 사진을 사진 보관함에서 선택하세요.</p><Field label="분석할 사진"><input type="file" multiple accept="image/*" disabled={busy} onChange={e => { setFiles([...e.target.files]); e.target.value = ''; setError('') }} /></Field><p>{files.length}장 선택</p><button className={button(true)} disabled={busy || !files.length} onClick={upload}>{busy ? '사진 분석 중…' : '선택한 사진 분석'}</button>{messages.map(text => <p key={text} role="status">{text}</p>)}{error && <p role="alert" className="fw-error">{error}</p>}</div></section>
}

export function EvidenceDetail({ id, workspace: w, initialImageType, activity }) {
  const [version, setVersion] = useState(0), [chosenImage, setImageType] = useState(initialImageType), [decision, setDecision] = useState(''), [comment, setComment] = useState('')
  const state = useWorkflowQuery(async signal => {
    const result = await apiAssessmentAnalysis(id, signal)
    if (result.plant_id !== w.plantId) throw new Error('현재 발전소의 사진이 아닙니다.')
    return result
  }, [id, version, w.version])
  const devices = useWorkflowQuery(signal => state.data?.camera_id && w.hasPermission('device:read')
    ? apiCameraDevices(w.plantId, signal) : Promise.resolve([]), [w.plantId, state.data?.camera_id])
  const cameraId = state.data?.camera_id
  const camera = devices.data?.find(item => item.device_id === cameraId)?.name || (cameraId && '카메라 ID: ' + cameraId)
  const detections = state.data?.detections || []
  const scores = detections.map(d => d.confidence).filter(Number.isFinite)
  const imageType = chosenImage || (state.data?.status === 'candidate' ? 'source' : 'annotated')
  const owner = activity || w.usage?.data?.get(id)
  const protectedPhoto = owner?.status === 'confirmed'
  const reviews = useWorkflowQuery(signal => apiVisionReviews(id, signal), [id, version, w.version])
  const mutation = useWorkflowMutation()
  return <section className="fw-photo-detail" aria-label="운영 사진 상세"><QueryStatus state={state} />{state.data && <>
    <h3>사진 상세 · {STATUS[state.data.status] || state.data.status}</h3><div className="fw-actions"><button className={button(imageType === 'source')} onClick={() => setImageType('source')}>원본 사진</button><button className={button(imageType === 'annotated')} onClick={() => setImageType('annotated')}>AI 결과 사진</button></div>
    <p>{[{ camera: '카메라 촬영', upload: '직접 업로드' }[state.data.source_type] || state.data.source_type, camera].filter(Boolean).join(' · ')}</p>
    <p className="fw-muted">{[state.data.model_id, '탐지 ' + (state.data.detection_count ?? detections.length) + '개',
      scores.length ? '최대 신뢰도 ' + (Math.max(...scores) * 100).toFixed(1) + '%' : ''].filter(Boolean).join(' · ')}</p>
    {!activity && owner && w.hasPermission('farming_activity:read') && <button type="button" className={button()}
      onClick={() => w.navigate({ tab: 'records', activity: owner.event_id, plan: owner.plan_id || owner.matched_plan_id || null })}>수행 기록 보기 · {owner.title}</button>}
    <EvidencePhoto id={id} type={imageType} /><p>촬영 {dateTime(state.data.captured_at)} · 분석 {dateTime(state.data.analyzed_at)}</p><p>{state.data.status === 'candidate' && '미검수 예측 · 확정 통계 제외 · '}{state.data.detections?.length ? state.data.detections.map(d => `${d.label} ${Number.isFinite(d.confidence) ? (d.confidence * 100).toFixed(1) + '%' : ''}`).join(' · ') : '탐지된 객체 없음'}</p>
    <QueryStatus state={reviews} />{reviews.data && <ReviewHistory items={reviews.data} />}
    {protectedPhoto && !usesActivityReview(w.user) && <p>승인된 수행 기록에 첨부된 사진입니다. 사진을 반려하려면 먼저 일지 승인을 취소하세요.</p>}
    {!activity && canReviewVision(w.user) && <form className="fw-form" onSubmit={e => { e.preventDefault(); if (!decision || decision === 'rejected' && !comment.trim()) return; mutation.run(async () => {
      try { return await apiReviewVision(id, { status: decision, comment: comment.trim() || null }) }
      catch (e) { if (e.status === 409) { setDecision(''); w.changed(); throw new Error(e.message + ' · 연결된 일지의 승인 상태를 확인해 주세요.') } throw e }
    }, () => { setVersion(v => v + 1); setComment(''); setDecision(''); w.changed() }) }}><fieldset className="fw-live-fieldset" disabled={mutation.busy}><Field label="사진 검토 결과"><select required value={decision} onChange={e => setDecision(e.target.value)}><option value="">검토 결과 선택</option><option value="pending" disabled={state.data.status === 'pending'}>검토 대기</option><option value="confirmed" disabled={state.data.status === 'confirmed'}>확정</option><option value="rejected" disabled={protectedPhoto || state.data.status === 'rejected'}>반려</option></select></Field><Field label="사진 검토 의견"><textarea rows={3} required={decision === 'rejected'} maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></Field><button className={button(true)} disabled={!decision || (protectedPhoto && decision === 'rejected') || decision === state.data.status || (decision === 'rejected' && !comment.trim())}>사진 검토 저장</button></fieldset></form>}
    {w.user?.roleCode === 'PLANT_OPERATOR' && !canReviewVision(w.user) && <p className="fw-muted">사진을 확정하려면 계정에 사진 검토 권한이 필요합니다. 계획 기반 일지에는 후보 사진도 첨부할 수 있습니다.</p>}
    <MutationStatus state={mutation} />
    {!activity && (w.hasPermission('farming_activity:create') || w.hasPermission('farming_activity:review')) && <button className={button()} onClick={() => w.navigate({ tab: 'issues', view: 'note', issueEvidence: id })}>이 사진에 현장 메모 작성</button>}
  </>}</section>
}

export default function WorkspaceGallery({ workspace: w }) {
  const [values, setValues] = useState({ from: '', to: '', status: '', label: '' }), [filters, setFilters] = useState({}), [filterError, setFilterError] = useState('')
  const [skip, setSkip] = useState(0)
  const planPeriod = w.params.get('scope') === 'period' && w.plan
  const from = planPeriod?.planned_start_date
  const to = planPeriod?.planned_end_date
  const rows = useWorkflowQuery(signal => apiVisionAnalyses(w.plantId, skip, signal, from && to
    ? { ...filters, ...visionFilters({ from, to, label: '' }) } : filters, GALLERY_PAGE_SIZE), [w.plantId, skip, filters, from, to, w.version])
  const eligible = w.usage.data ? usableWorkspaceEvidence(rows.data?.items || [], w.usage.data, w.plantId, w.editing?.event_id, w.editing ? w.editing.plan_id : w.plan?.plan_id) : []
  const total = rows.data?.total
  useEffect(() => {
    if (skip > 0 && skip >= total) setSkip(Math.max(0, Math.ceil(total / GALLERY_PAGE_SIZE) - 1) * GALLERY_PAGE_SIZE)
  }, [skip, total])
  const canAttach = w.hasPermission('farming_plan:read') && w.hasPermission('farming_activity:read') &&
    (w.hasPermission('farming_activity:create') || !!w.editing && w.hasPermission('farming_activity:update'))
  const canChoose = canAttach && w.params.get('pick') === '1'
  const toggle = photo => w.updateDraft(current => {
    const id = photo.analysis_id
    const previous = current.selection || []
    const dates = { ...current.photoDays, [id]: workflowDate(photo.captured_at || photo.analyzed_at) }
    return { selection: previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id], photoDays: dates }
  })
  const firstDay = w.selection.map(id => w.draft.photoDays?.[id]).filter(Boolean).sort()[0]
  const selected = w.params.get('evidence')
  const back = <button className={button()} onClick={() => w.navigate({ view: null, evidence: null })}>사진 목록으로</button>
  if (selected && w.view === 'record-original') return <section className="fw-panel">
    <button className={button()} onClick={() => w.navigate({ tab: 'records', view: 'write', plan: w.planId, activity: w.editing?.event_id })}>수행 기록으로 돌아가기</button>
    <EvidenceDetail key={selected} id={selected} workspace={w} initialImageType="source" />
  </section>
  if (selected) return <section className="fw-panel">{back}<EvidenceDetail key={selected} id={selected} workspace={w} /></section>
  if (w.view === 'upload' && canRunVision(w.user)) return <PhotoUpload workspace={w} close={() => w.navigate({ view: null })} />
  const showPlanSelect = canChoose || !!planPeriod || w.params.get('periodPicker') === '1' && w.hasPermission('farming_plan:read')
  return <section className="fw-panel fw-gallery-panel">
    <div className="fw-panel-head">
      <div><h2>사진 보관함</h2><p>{canChoose ? '선택한 계획에 사용할 후보 또는 확정 사진을 고르세요.' : canReviewVision(w.user) ? '사진을 열어 원본과 분석 결과를 비교하고 검토 결과를 저장하세요.' : '작업 사진의 원본과 분석 결과를 확인할 수 있습니다.'}</p></div>
      <div className="fw-actions">
      {!canAttach && w.hasPermission('farming_plan:read') && !!w.plans.data?.length &&
        <button type="button" className={button()} aria-pressed={showPlanSelect}
          onClick={() => { setSkip(0); w.navigate({ periodPicker: showPlanSelect ? null : '1', scope: null }) }}>
          {showPlanSelect ? '계획 필터 닫기' : '계획별로 찾기'}
        </button>}
      {canAttach && <button type="button" className={button()} aria-pressed={canChoose} aria-label={canChoose ? '사진 선택 닫기' : '수행 기록용 사진 선택'}
        onClick={() => { setSkip(0); w.navigate({ pick: canChoose ? null : '1', scope: null }) }}>
        {canChoose ? '선택 닫기' : <span><span className="fw-wide-label">수행 기록용 </span>사진 선택</span>}</button>}
      {canRunVision(w.user) && <button aria-label="사진 업로드 · AI 분석" className={button(true)} onClick={() => w.navigate({ view: 'upload' })}><Upload size={16} aria-hidden="true" /><span>사진 업로드<span className="fw-wide-label"> · AI 분석</span></span></button>}
      </div>
    </div>
    <form className="fw-photo-filters" aria-label="사진 검색 조건" onSubmit={e => { e.preventDefault(); setFilterError(''); try { const next = visionFilters(planPeriod ? { ...values, from: '', to: '' } : values)
      if (planPeriod && filters.from) next.from = filters.from
      if (planPeriod && filters.to) next.to = filters.to
      setFilters(next); setSkip(0) } catch (error) { setFilterError(error.message) } }}>
      {showPlanSelect && <div className="fw-gallery-plan">
        <PlanSelect workspace={w} label={canChoose ? '연결할 작업 계획' : '조회할 작업 계획'} disabled={!!w.editing} onChange={id => { setSkip(0); w.navigate(id ? { plan: id } : { plan: '', scope: null }) }} />
        <button type="button" disabled={!w.plan} className={button(!!planPeriod)} aria-pressed={!!planPeriod} aria-label={planPeriod ? '계획 기간 필터 해제' : '선택한 계획 기간으로 조회'} onClick={() => {
          setSkip(0); w.navigate({ scope: planPeriod ? null : 'period' })
        }}><CalendarDays size={15} aria-hidden="true" />{planPeriod ? '계획 기간 해제' : '계획 기간 적용'}</button>
      </div>}
      {showPlanSelect && <QueryStatus state={w.plans} />}
      <div className="fw-gallery-criteria">
        <Field label="사진 시작일"><input type="date" readOnly={!!planPeriod} value={from || values.from} onChange={e => setValues(v => ({ ...v, from: e.target.value }))} /></Field>
        <Field label="사진 종료일"><input type="date" readOnly={!!planPeriod} value={to || values.to} onChange={e => setValues(v => ({ ...v, to: e.target.value }))} /></Field>
        <Field label="사진 검토 상태"><select value={values.status} onChange={e => setValues(v => ({ ...v, status: e.target.value }))}><option value="">전체</option>{['candidate', 'pending', 'confirmed', 'rejected'].map(s => <option key={s} value={s}>{STATUS[s]}</option>)}</select></Field>
        <Field label="사진 탐지 대상"><input value={values.label} maxLength={100} placeholder="tractor, person" onChange={e => setValues(v => ({ ...v, label: e.target.value }))} /></Field>
        <button className={button()}><Search size={15} aria-hidden="true" />사진 검색</button>
      </div>
      <p className="fw-muted">촬영일이 없는 사진은 분석일로 조회합니다.</p>
      {filterError && <p role="alert">{filterError}</p>}
    </form>
    <QueryStatus state={rows} /><QueryStatus state={w.usage} />
    <div className="fw-gallery">{rows.data?.items.map(photo => {
      const available = eligible.some(p => p.analysis_id === photo.analysis_id), occupied = w.usage.data?.get(photo.analysis_id)
      const issue = photoAttachmentIssue(photo, w.plan, firstDay)
      const selectedPhoto = w.selection.includes(photo.analysis_id)
      const photoTime = photo.captured_at || photo.analyzed_at
      return <article key={photo.analysis_id} className={`fw-photo-card ${canChoose && selectedPhoto ? 'selected' : ''}`}><button className="fw-photo-open" aria-label={`사진 ${photo.analysis_id} 상세`} onClick={() => w.navigate({ evidence: photo.analysis_id })}><EvidencePhoto id={photo.analysis_id} type={photo.status === 'candidate' ? 'source' : 'annotated'} /><span className="fw-photo-type">{photo.source_type === 'camera' ? '카메라 촬영' : '업로드'}</span></button><div className="fw-photo-body"><span className="fw-tag">{STATUS[photo.status] || photo.status}</span><p>{photo.captured_at ? '촬영' : '분석'} {workflowDate(photoTime || null) || '미등록'} {workflowClock(photoTime)} · <span className="fw-no-wrap">탐지 {photo.detection_count}개</span></p>{canChoose && <label className="fw-check"><input type="checkbox" aria-label={`운영 증빙 ${photo.analysis_id}`} checked={w.selection.includes(photo.analysis_id)} disabled={!selectedPhoto && (!!issue || w.usage.loading || !!w.usage.error || !available || w.selection.length >= 100)} onChange={() => toggle(photo)} />{issue || '수행 기록에 연결'}</label>}{occupied && <p className="fw-muted">사용된 수행 기록: {occupied.title}</p>}{photo.status !== 'confirmed' && canReviewVision(w.user) && <button className={button()} onClick={() => w.navigate({ evidence: photo.analysis_id })}>사진 검토</button>}</div></article>
    })}</div>
    {rows.data?.items.length === 0 && <div className="fw-empty">조건에 맞는 사진이 없습니다.</div>}
    {total > skip && <ListPagination label="영농 사진" total={total} size={GALLERY_PAGE_SIZE}
      page={skip / GALLERY_PAGE_SIZE + 1} onPageChange={n => setSkip((n - 1) * GALLERY_PAGE_SIZE)} />}

    {canChoose && <div className="fw-selection-bar" data-has-selection={w.selection.length > 0}>
      <span>선택한 사진 {w.selection.length}장 · {w.plan?.title || '연결할 계획을 선택해 주세요.'}</span>
      <button className={button(true)} disabled={!w.selection.length || !w.plan || w.plan.status === 'cancelled'} onClick={() => w.navigate({ tab: 'records', view: 'write', plan: w.planId, activity: w.editing?.event_id })}>수행 내용 작성</button>
    </div>}
  </section>
}
