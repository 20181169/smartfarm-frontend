import { useState } from 'react'
import { apiCropGuide, apiCropGuides, apiCreatePlanSubmission, apiUpdatePlan, apiPlanMatches } from '../../lib/api'
import { guideForm, planSubmissionPayload } from '../../lib/farmingWorkspace'
import { defaultGuideYear } from '../../lib/riceGuideSchedule'
import { activityTypeLabel, planActivityIssues, planPeriod } from '../../lib/workflow'
import { QueryStatus, MutationStatus, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import WorkspaceCameras from './WorkspaceCameras'
import { Field, button } from './WorkspaceShared'

function SubmissionEditor({ guide, workspace, onFinish, mutation }) {
  const { plantId, submissions, changed, hasPermission } = workspace
  const [year, setYear] = useState(defaultGuideYear())
  const [form, setForm] = useState(() => guideForm(guide, defaultGuideYear()))
  const [editableDates, setEditableDates] = useState(false)
  const [error, setError] = useState('')
  const duplicate = submissions.data?.find(s => s.plan_year === Number(year) && s.crop_name === guide.crop_name)
  const updateTask = (id, key, value) => setForm(f => ({ ...f, tasks: f.tasks.map(t => t.task_id === id ? { ...t, [key]: value } : t) }))
  return <form className="fw-form" aria-label="운영 연간계획 작성" onSubmit={e => {
    e.preventDefault(); setError('')
    if (year !== form.year) { setError('선택한 재배 연도의 가이드 일정을 먼저 적용해 주세요.'); return }
    if (duplicate) { setError('같은 연도·작물의 계획이 이미 있습니다. 등록된 계획을 선택해 주세요.'); return }
    let payload
    try { payload = planSubmissionPayload(form, guide, plantId) } catch (err) { setError(err.message); return }
    mutation.run(() => apiCreatePlanSubmission(payload), submission => { changed(); onFinish(submission.plans[0]?.plan_id) })
  }}>
    <fieldset disabled={mutation.busy} className="fw-live-fieldset">
      <div className="fw-guide-calendar"><h3>{form.year}년 {guide.crop_name} 재배 가이드 · v{guide.current_version.version_number}</h3><p>서버에 등록된 가이드의 일정과 작업 내용을 사용합니다.</p><ol>{guide.current_version.tasks.map(t => <li key={t.task_id}><span>{t.start_month}월{t.end_month !== t.start_month ? `~${t.end_month}월` : ''}</span><strong>{t.title}</strong><small>{activityTypeLabel(t.activity_type)}</small></li>)}</ol></div>
      <div className="fw-schedule-controls"><Field label="재배 연도"><select value={year} onChange={e => setYear(Number(e.target.value))}>{Array.from(new Set([year, ...Array.from({ length: 5 }, (_, i) => defaultGuideYear() - 2 + i)])).sort().map(y => <option key={y} value={y}>{y}년</option>)}</select></Field>
        <button type="button" className={button()} onClick={() => { const next = guideForm(guide, year); setForm(f => ({ ...f, year, tasks: next.tasks.map(t => ({ ...t, title: f.tasks.find(o => o.task_id === t.task_id)?.title || t.title, description: f.tasks.find(o => o.task_id === t.task_id)?.description ?? t.description })), scheduleReason: '' })); setEditableDates(false); setError('') }}>{year}년 가이드 일정 적용</button>
        <button type="button" className={button()} aria-expanded={editableDates} onClick={() => setEditableDates(v => !v)}>현장 사정으로 일정 조정</button>
      </div>
      <div className="fw-form-row"><Field label="가용 인력"><input type="number" min={0} value={form.available_manpower} onChange={e => setForm(f => ({ ...f, available_manpower: e.target.value }))} /></Field><Field label="사용 장비"><input maxLength={4000} value={form.equipment} onChange={e => setForm(f => ({ ...f, equipment: e.target.value }))} /></Field></div>
      <Field label="계획 설명·재배구역"><textarea rows={3} maxLength={4000} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></Field>
      {form.tasks.map(t => <details className="fw-guide-task" key={t.task_id}><summary><strong>{t.title}</strong><span className="fw-muted">{t.planned_start_date} ~ {t.planned_end_date}</span></summary><div className="fw-guide-body">
        <Field label={`${t.title} 작업명`}><input required maxLength={200} value={t.title} onChange={e => updateTask(t.task_id, 'title', e.target.value)} /></Field>
        <div className="fw-form-row"><Field label={`${t.title} 시작일`}><input required type="date" readOnly={!editableDates} value={t.planned_start_date} onChange={e => updateTask(t.task_id, 'planned_start_date', e.target.value)} /></Field><Field label={`${t.title} 종료일`}><input required type="date" readOnly={!editableDates} value={t.planned_end_date} onChange={e => updateTask(t.task_id, 'planned_end_date', e.target.value)} /></Field></div>
        <Field label={`${t.title} 작업 설명`}><textarea rows={3} maxLength={4000} value={t.description || ''} onChange={e => updateTask(t.task_id, 'description', e.target.value)} /></Field>
      </div></details>)}
      {editableDates && <Field label="일정 조정 사유"><textarea rows={2} maxLength={1000} value={form.scheduleReason} onChange={e => setForm(f => ({ ...f, scheduleReason: e.target.value }))} /></Field>}
      {duplicate && <div className="fw-notice">같은 연도·작물의 계획이 등록돼 있습니다. <button type="button" className={button()} onClick={() => onFinish(duplicate.plans[0]?.plan_id)}>기존 계획 선택</button></div>}
      {hasPermission('farming_plan:create') && <button className={button(true)} type="submit" disabled={!!duplicate || submissions.loading || !!submissions.error}>가이드 일정으로 영농계획 등록</button>}
    </fieldset>{error && <p className="fw-error" role="alert">{error}</p>}<MutationStatus state={mutation} />
  </form>
}

function PlanEdit({ plan, changed, close }) {
  const [error, setError] = useState('')
  const [unit, setUnit] = useState(plan.plan_granularity || 'period')
  const [start, setStart] = useState(plan.planned_start_date)
  const [end, setEnd] = useState(plan.planned_end_date)
  const period = planPeriod(unit, start, end)
  const mutation = useWorkflowMutation()
  return <><h2>작업 계획 수정</h2><button className={button()} disabled={mutation.busy} onClick={close}>수정 닫기</button><form className="fw-form" onSubmit={e => {
    e.preventDefault(); setError(''); const values = Object.fromEntries(new FormData(e.currentTarget))
    if (!period.start || !period.end || period.end < period.start) { setError('작업 시작일과 종료일을 확인해 주세요.'); return }
    const payload = {
      title: values.title.trim(), description: values.description.trim() || null,
      plan_granularity: unit, planned_start_date: start,
      ...(unit === 'period' && { planned_end_date: end }),
    }
    mutation.run(async () => {
      const matches = await apiPlanMatches(plan.plan_id)
      const revised = { ...plan, planned_start_date: period.start, planned_end_date: period.end }
      const issues = matches.filter(m => m.event_status === 'confirmed').flatMap(m => planActivityIssues(revised, { plant_id: plan.plant_id, activity_type: m.activity_type, started_at: m.event_started_at }))
      if (issues.length) throw new Error(`연결된 활동과 맞지 않는 수정입니다. ${issues[0]}`)
      const saved = await apiUpdatePlan(plan.plan_id, payload)
      if (saved.planned_start_date !== period.start || saved.planned_end_date !== period.end) {
        changed()
        throw new Error(`서버에 저장된 기간은 ${saved.planned_start_date} ~ ${saved.planned_end_date}입니다. 계획 단위와 날짜를 확인해 주세요.`)
      }
    }, () => { changed(); close() })
  }}><fieldset className="fw-live-fieldset" disabled={mutation.busy}>
    <Field label="작업 계획명"><input name="title" required maxLength={200} defaultValue={plan.title} /></Field>
    <Field label="계획 단위"><select value={unit} onChange={e => {
      if (e.target.value === 'period') { setStart(period.start); setEnd(period.end) }
      setUnit(e.target.value)
    }}><option value="day">일간</option><option value="week">주간</option><option value="month">월간</option><option value="period">기간 지정</option></select></Field>
    <div className="fw-form-row">
      <Field label={unit === 'period' ? '작업 시작일' : '기준일'}><input type="date" required value={start} onChange={e => setStart(e.target.value)} /></Field>
      {unit === 'period' && <Field label="작업 종료일"><input type="date" required min={start} value={end} onChange={e => setEnd(e.target.value)} /></Field>}
    </div>
    {period.start && period.end >= period.start && <p className="fw-guide-note" role="status">저장할 작업 기간 {period.start} ~ {period.end}</p>}
    <Field label="작업 계획 설명"><textarea name="description" rows={3} maxLength={4000} defaultValue={plan.description || ''} /></Field>
    <button className={button(true)}>작업 계획 저장</button>
  </fieldset></form>{error && <p role="alert">{error}</p>}<MutationStatus state={mutation} /></>
}

export default function WorkspacePlans({ workspace: w }) {
  const submission = useWorkflowMutation()
  const [guideId, setGuideId] = useState('')
  const creating = w.view === 'new-plan' && w.hasPermission('farming_plan:create') && w.hasPermission('crop_guide:read')
  const editing = w.view === 'edit-plan' && w.plan?.status === 'scheduled' && w.hasPermission('farming_plan:update') && w.hasPermission('farming_match:read')
  const guides = useWorkflowQuery(signal => creating && w.hasPermission('crop_guide:read') ? apiCropGuides(signal) : Promise.resolve([]), [creating])
  const selectedGuide = guideId || guides.data?.find(g => g.status === 'active')?.guide_id || ''
  const guide = useWorkflowQuery(signal => creating && selectedGuide ? apiCropGuide(selectedGuide, signal) : Promise.resolve(null), [creating, selectedGuide])
  const canConfigure = w.hasPermission('camera_runtime:read') || w.hasPermission('camera_capture:read')
  const close = () => w.navigate({ view: null })
  if (creating) return <section className="fw-panel">
    <div className="fw-panel-head"><h2>새 연간계획 작성</h2><button className={button()} disabled={submission.busy} onClick={close}>계획 작성 닫기</button></div>
    <QueryStatus state={w.submissions} /><QueryStatus state={guides} /><QueryStatus state={guide} />
    <Field label="재배 가이드"><select disabled={submission.busy} value={selectedGuide} onChange={e => setGuideId(e.target.value)}>
      <option value="">가이드 선택</option>
      {guides.data?.filter(g => g.status === 'active').map(g => <option key={g.guide_id} value={g.guide_id}>{g.crop_name} · v{g.current_version_number}</option>)}
    </select></Field>
    {guide.data?.current_version && guide.data.guide_id === selectedGuide && <SubmissionEditor mutation={submission} key={guide.data.current_version.guide_version_id} guide={guide.data} workspace={w}
      onFinish={id => w.navigate({ view: null, plan: id })} />}
    {guides.data && !selectedGuide && <p>사용 가능한 재배 가이드가 없습니다. 관리자에게 가이드 등록을 요청해 주세요.</p>}
  </section>
  if (editing) return <section className="fw-panel"><PlanEdit key={w.planId} plan={w.plan} changed={w.changed} close={close} /></section>
  if (w.view === 'cameras' && canConfigure) return <section className="fw-panel">
    <div className="fw-panel-head"><h2>카메라 · 자동 촬영 설정</h2><button className={button()} onClick={close}>계획 목록으로</button></div>
    <WorkspaceCameras workspace={w} />
  </section>
  return <section className="fw-panel"><div className="fw-panel-head"><h2>작물별 전체 영농계획</h2>
    {w.hasPermission('farming_plan:create') && w.hasPermission('crop_guide:read') && <button className={button(true)} onClick={() => w.navigate({ view: 'new-plan' })}>새 연간계획 작성</button>}
  </div>
    <QueryStatus state={w.submissions} /><QueryStatus state={w.plans} />
    {w.submissions.data?.map(s => <article className="fw-record" key={s.submission_id}><span className="fw-tag">{s.plan_year}년 · {s.crop_name} · 가이드 v{s.guide_version_number}</span><h3>{s.description || `${s.crop_name} 연간 재배계획`}</h3><p>인력 {s.available_manpower ?? '미등록'} · 장비 {s.equipment || '미등록'}</p><div className="fw-live-plan-list">{s.plans.map(p => <button key={p.plan_id} className={button(w.planId === p.plan_id)} onClick={() => w.navigate({ plan: p.plan_id })}>{p.title}<small>{p.planned_start_date} ~ {p.planned_end_date}</small></button>)}</div></article>)}
    {!w.submissions.loading && !w.submissions.error && !w.submissions.data?.length && <p className="fw-guide-note">등록된 연간 재배계획이 없습니다.</p>}
    {w.plan && <article className="fw-record"><Field label="작업 계획 선택"><select value={w.planId} onChange={e => w.navigate({ plan: e.target.value })}>{w.plans.data?.map(p => <option key={p.plan_id} value={p.plan_id}>{p.title} · {p.planned_start_date}~{p.planned_end_date}{p.status === 'cancelled' ? ' · 취소됨' : ''}</option>)}</select></Field><h3>{w.plan.title}</h3><p>{activityTypeLabel(w.plan.activity_type)} · {w.plan.planned_start_date} ~ {w.plan.planned_end_date}</p><p className="fw-prewrap">{w.plan.description}</p><div className="fw-actions"><button className={button(true)} onClick={() => w.navigate({ tab: 'gallery', plan: w.planId, scope: 'period' })}>이 계획의 사진 확인</button><button className={button()} onClick={() => w.go('records')}>수행 기록 · 검토</button><button className={button()} onClick={() => w.navigate({ tab: 'reports', view: 'prepare' })}>이 기간의 보고서</button></div>{w.hasPermission('farming_plan:update') && w.hasPermission('farming_match:read') && w.plan.status === 'scheduled' && <button className={button()} onClick={() => w.navigate({ view: 'edit-plan' })}>작업 계획 수정</button>}</article>}
    {canConfigure && <button className={button()} onClick={() => w.navigate({ view: 'cameras' })}>카메라 · 자동 촬영 설정</button>}
  </section>
}
