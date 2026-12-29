import PagedList from '../../components/PagedList'
import { useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { apiCropGuide, apiCropGuides, apiCropGuideVersions, apiCreatePlanSubmission, apiUpdatePlan, apiCancelPlan, apiPlanMatches } from '../../lib/api'
import { guideForm, guideTaskDescription, planSubmissionPayload } from '../../lib/farmingWorkspace'
import { defaultGuideYear } from '../../lib/riceGuideSchedule'
import { riceCultivationNotes } from '../../lib/riceCultivationNotes'
import { activityTypeLabel, planActivityIssues, planPeriod, ACTIVITY_TYPES } from '../../lib/workflow'
import { QueryStatus, MutationStatus, useWorkflowQuery, useWorkflowMutation } from '../../components/WorkflowUI'
import WorkspaceCameras from './WorkspaceCameras'
import AnnualPlanDetails from './AnnualPlanDetails'
import { Field, button } from './WorkspaceShared'

function GuidePlanCreation({ guide, workspace: w }) {
  const [year, setYear] = useState(defaultGuideYear)
  const mutation = useWorkflowMutation()
  const existing = w.submissions.data?.find(s => s.plan_year === year && s.crop_name === guide.crop_name)
  const open = submission => w.navigate({ view: null, plan: submission.plans[0]?.plan_id })
  const create = () => mutation.run(async () => {
    const payload = planSubmissionPayload(guideForm(guide, year), guide, w.plantId)
    try {
      return await apiCreatePlanSubmission(payload)
    } catch (error) {
      w.changed()
      throw error
    }
  }, submission => { w.changed(); open(submission) })
  return <div>
    <div className="fw-schedule-controls">
      <Field label="재배 연도"><select disabled={mutation.busy} value={year} onChange={e => setYear(Number(e.target.value))}>
        {Array.from({ length: 5 }, (_, i) => defaultGuideYear() - 2 + i).map(y => <option key={y} value={y}>{y}년</option>)}
      </select></Field>
      <button className={button(true)} disabled={mutation.busy || w.submissions.loading || !!w.submissions.error || !guide.current_version.tasks.length}
        onClick={existing ? () => open(existing) : create}>{existing ? '등록된 영농계획 보기' : '이 가이드로 영농계획 작성'}</button>
    </div>
    <QueryStatus state={w.submissions} /><MutationStatus state={mutation} />
  </div>
}

function CancelPlan({ plan, close, changed }) {
  const mutation = useWorkflowMutation()
  const [comment, setComment] = useState('')
  return <section className="fw-panel" aria-label="작업 계획 취소">
    <h2>작업 계획 취소</h2>
    <p><strong>{plan.title}</strong> · {plan.planned_start_date} ~ {plan.planned_end_date}</p>
    <p role="alert" className="fw-guide-note">취소한 작업은 이행 평가에서 제외되며 수행 기록을 새로 제출할 수 없습니다. 기존 기록과 평가 이력은 남습니다.</p>
    <form className="fw-form" onSubmit={e => {
      e.preventDefault()
      if (plan.status !== 'scheduled') return
      mutation.run(() => apiCancelPlan(plan.plan_id, { comment: comment.trim() || null }), () => { changed(); close() })
    }}>
      <Field label="취소 사유"><textarea rows={3} maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></Field>
      <div className="fw-actions"><button type="button" className={button()} disabled={mutation.busy} onClick={close}>돌아가기</button>
        <button className="fw-button fw-danger" disabled={mutation.busy}>계획 취소 확정</button></div>
      <MutationStatus state={mutation} />
    </form>
  </section>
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
      ...(values.activity_type !== plan.activity_type && { activity_type: values.activity_type }),
      plan_granularity: unit, planned_start_date: start,
      ...(unit === 'period' && { planned_end_date: end }),
    }
    mutation.run(async () => {
      const matches = await apiPlanMatches(plan.plan_id)
      const revised = { ...plan, ...payload, planned_start_date: period.start, planned_end_date: period.end }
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
    <Field label="작업 유형"><select name="activity_type" defaultValue={plan.activity_type} required>
      {!ACTIVITY_TYPES[plan.activity_type] && <option value={plan.activity_type}>{activityTypeLabel(plan.activity_type)}</option>}
      {Object.entries(ACTIVITY_TYPES).map(([code, name]) => <option value={code} key={code}>{name}</option>)}
    </select></Field>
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

function stageName(plan, crop) {
  if (crop === '벼' && ['sowing', 'seedling', 'transplanting'].includes(plan.activity_type)) return '파종·모내기'
  return activityTypeLabel(plan.activity_type)
}

function GuideTaskContent({ task, crop }) {
  const note = crop === '벼' && riceCultivationNotes[task.activity_type]
  return <>
    {task.description && <p className="fw-prewrap">{task.description}</p>}
    {note && <div className="fw-cultivation-note">
      <p>{note.advice}</p>
      <p><b>현장 기록</b> {note.record}</p>
      <a href={note.url} target="_blank" rel="noreferrer">{note.source} 원문</a>
    </div>}
  </>
}

function WorkDetail({ plan, workspace: w, guideTask, crop, guideState }) {
  return <>
    {plan.description && plan.description.trim() !== guideTask?.description?.trim() && (!guideTask || plan.description.trim() !== guideTaskDescription(guideTask, crop)) && <p className="fw-prewrap">{plan.description}</p>}
    {guideState && <QueryStatus state={guideState} />}
    {guideTask ? <section className="fw-inline-guide" aria-label={guideTask.title + ' 작업 가이드'}>
      <h4>재배 가이드 <span>· {guideTask.start_month}월{guideTask.start_month !== guideTask.end_month && ` ~ ${guideTask.end_month}월`}</span></h4>
      <GuideTaskContent task={guideTask} crop={crop} />
    </section> : guideState && !guideState.loading && !guideState.error && <p className="fw-muted">이 작업에 연결된 가이드 항목이 없습니다.</p>}
    <div className="fw-actions">
    {plan.status === 'scheduled' && w.hasPermission('vision:read') && w.hasPermission('farming_activity:read') && w.hasPermission('farming_activity:create') &&
      <button className={button(true)} onClick={() => w.navigate({ tab: 'records', view: 'write', plan: plan.plan_id })}>수행 기록 작성</button>}
    </div>
  </>
}

export default function WorkspacePlans({ workspace: w }) {
  const [collapsed, setCollapsed] = useState(null)
  const submissions = w.submissions.data || []
  const annual = submissions.find(s => s.plans.some(p => p.plan_id === w.planId))
  const taskGuide = w.view === 'task-guide' && w.hasPermission('crop_guide:read')
  const historical = taskGuide || (w.view === 'plan-guide' && w.hasPermission('crop_guide:read'))
  const reading = historical || (['guide', 'new-plan'].includes(w.view) && w.hasPermission('crop_guide:read'))
  const historyGuideId = (reading || !w.view) && w.hasPermission('crop_guide:read') && annual?.guide_version_id && annual.guide_id
  const history = useWorkflowQuery(signal => historyGuideId ? apiCropGuideVersions(historyGuideId, signal) : Promise.resolve(null), [historyGuideId])
  const [guideId, setGuideId] = useState('')
  const editing = w.view === 'edit-plan' && w.plan?.status === 'scheduled' && w.hasPermission('farming_plan:update') && w.hasPermission('farming_match:read')
  const needsGuide = reading && !historical
  const guides = useWorkflowQuery(signal => needsGuide ? apiCropGuides(signal) : Promise.resolve([]), [needsGuide])
  const selectedGuide = guideId || guides.data?.find(g => g.status === 'active')?.guide_id || ''
  const guide = useWorkflowQuery(signal => needsGuide && selectedGuide ? apiCropGuide(selectedGuide, signal) : Promise.resolve(null), [needsGuide, selectedGuide])
  const canConfigure = w.hasPermission('camera_runtime:read') || w.hasPermission('camera_capture:read')
  const close = () => w.navigate({ view: null })
  const guidePicker = (<Field label="재배 가이드"><select value={selectedGuide} onChange={e => setGuideId(e.target.value)}>
      <option value="">가이드 선택</option>
      {guides.data?.filter(g => g.status === 'active').map(g => <option key={g.guide_id} value={g.guide_id}>{g.crop_name} · v{g.current_version_number}</option>)}
    </select></Field>
  )
  if (w.view === 'cancel-plan' && w.plan?.status === 'scheduled' && w.hasPermission('farming_plan:cancel')) {
    return <CancelPlan key={w.planId} plan={w.plan} changed={w.changed} close={close} />
  }
  if (editing) return <section className="fw-panel"><PlanEdit key={w.planId} plan={w.plan} changed={w.changed} close={close} /></section>
  if (w.view === 'cameras' && canConfigure) return <section className="fw-panel">
    <div className="fw-panel-head"><h2>카메라 · 자동 촬영 설정</h2><button className={button()} onClick={close}>계획 목록으로</button></div>
    <WorkspaceCameras workspace={w} />
  </section>
  const annualIds = new Set(submissions.flatMap(s => s.plans.map(p => p.plan_id)))
  const individual = (w.plans.data || []).filter(p => !annualIds.has(p.plan_id))
  const plansById = new Map(w.plans.data?.map(p => [p.plan_id, p]))
  const tasks = annual ? annual.plans.map(p => plansById.get(p.plan_id) || p).sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date)) : individual
  const savedVersion = history.data?.items.find(item => item.guide_version_id === annual?.guide_version_id)
  const version = historical
    ? savedVersion
    : guide.data?.guide_id === selectedGuide && guide.data.current_version
  const selectedPlan = tasks.find(p => p.plan_id === w.planId)
  const sourceId = selectedPlan?.source_guide_task_id || annual?.plans.find(p => p.plan_id === w.planId)?.source_guide_task_id
  const sameType = savedVersion?.tasks.filter(t => t.activity_type === selectedPlan?.activity_type)
  const sourceTask = sourceId ? savedVersion?.tasks.find(t => t.task_id === sourceId) : sameType?.length === 1 ? sameType[0] : undefined
  const guideTasks = taskGuide ? (sourceTask ? [sourceTask] : []) : [...(version?.tasks || [])].sort((a, b) => a.display_order - b.display_order)
  const crop = historical ? annual?.crop_name : guide.data?.crop_name
  const canCreate = w.hasPermission('farming_plan:create') && w.hasPermission('crop_guide:read')
  return <section className="fw-panel fw-plan-page">
    <nav className="fw-plan-views" aria-label="계획 보기">
      {w.hasPermission('crop_guide:read') && <button aria-current={reading ? 'page' : undefined} onClick={() => w.navigate({ view: 'guide' })}>재배 가이드</button>}
      <button aria-current={!reading ? 'page' : undefined} onClick={close}>내 영농계획</button>
    </nav>
    <div className="fw-plan-panes">
      {reading && <section key={taskGuide ? w.planId : w.view} className="fw-guide-pane" aria-label="재배 가이드" hidden={!reading} tabIndex={0}>
        {historical ? <>
          <div className="fw-panel-head"><h2>{taskGuide ? (selectedPlan ? selectedPlan.title + ' 작업 가이드' : '작업 가이드') : `${annual?.plan_year ?? ''}년 계획에 사용한 재배 가이드`}</h2>
            {taskGuide ? <button autoFocus className={button()} onClick={close}>작업으로 돌아가기</button> : <button className={button()} onClick={() => w.navigate({ view: 'guide' })}>최신 재배 가이드 보기</button>}
          </div>
          <QueryStatus state={w.submissions} /><QueryStatus state={history} />
          {!w.submissions.loading && !w.submissions.error && (!historyGuideId || history.data && !version) && <p>이 계획에 사용한 가이드 버전을 찾을 수 없습니다.</p>}
        </> : <>
          {guidePicker}<QueryStatus state={guides} /><QueryStatus state={guide} />
          {guides.data && !selectedGuide && <p>등록된 재배 가이드가 없습니다.</p>}
        </>}
        {version && <article className="fw-guide-reading">
          <div className="fw-panel-head"><h2>{crop} {historical ? '재배 가이드' : '최신 재배 가이드'} · v{version.version_number}</h2>
          </div>
          {!historical && canCreate && <GuidePlanCreation key={version.guide_version_id} guide={guide.data} workspace={w} />}
          {!taskGuide && version.description && <p className="fw-prewrap">{version.description}</p>}
          {taskGuide && !sourceTask ? <p>이 작업에 연결된 가이드 항목을 찾을 수 없습니다.</p> : <h3>권장 작업 일정</h3>}
          <ol>{guideTasks.map(t => <li key={t.task_id}>
            <span>{t.start_month}월{t.end_month !== t.start_month && ' ~ '+t.end_month+'월'}</span>
            <div><strong>{t.title}</strong><GuideTaskContent task={t} crop={crop} /></div>
          </li>)}</ol>
        </article>}
      </section>}
      <div className="fw-plans-pane" inert={reading ? '' : undefined}>
        <div className="fw-panel-head"><h2>내 영농계획</h2>
          <div className="fw-actions">
            {w.plan?.status === 'scheduled' && w.hasPermission('farming_plan:cancel') &&
              <button className="fw-button fw-danger-link" onClick={() => w.navigate({ plan: w.planId, view: 'cancel-plan' })}>계획 취소</button>}
            {w.plan?.status === 'scheduled' && w.hasPermission('farming_plan:update') && w.hasPermission('farming_match:read') &&
              <button className={button()} title={w.plan.title} onClick={() => w.navigate({ plan: w.planId, view: 'edit-plan' })}>선택한 작업 수정</button>}
            {canCreate && <button className={button(true)} onClick={() => w.navigate({ view: 'guide' })}>가이드로 영농계획 작성</button>}
          </div>
        </div>
        <QueryStatus state={w.submissions} /><QueryStatus state={w.plans} />
        {(submissions.length > 0 || individual.length > 0) && <div className="fw-plan-filter"><Field label="계획 목록"><select value={annual?.submission_id || 'individual'} onChange={e => {
          const group = submissions.find(s => s.submission_id === e.target.value)
          const first = (group ? group.plans : individual)[0]
          if (first) { setCollapsed(null); w.navigate({ plan: first.plan_id }) }
        }}>
          {submissions.map(s => <option key={s.submission_id} value={s.submission_id} disabled={!s.plans.length}>{s.plan_year}년 {s.crop_name} 연간계획</option>)}
          {individual.length > 0 && <option value="individual">연간계획 미연결 작업</option>}
        </select></Field></div>}
        {annual && (annual.guide_version_id || annual.guide_version_number != null) && <div className="fw-plan-origin">
          <span>작성 기준 · {annual.crop_name} 재배 가이드{annual.guide_version_number != null && ` v${annual.guide_version_number}`}</span>
          {annual.guide_version_id && annual.guide_id && w.hasPermission('crop_guide:read') && <button className={button()} onClick={() => w.navigate({ view: 'plan-guide', plan: w.planId })}>이 계획에 사용한 가이드 보기</button>}
        </div>}
        {annual && <AnnualPlanDetails key={'annual-details-' + annual.submission_id} annual={annual} workspace={w} />}
        {tasks.length > 0 && <PagedList items={tasks} label="작업 계획" key={annual?.submission_id || 'individual'} selectedIndex={tasks.findIndex(p => p.plan_id === w.planId)}>{(pageItems, start) => {
          const groups = []
          for (const plan of pageItems) {
            const name = annual ? stageName(plan, annual.crop_name) : ''
            if (!groups.length || groups.at(-1).name !== name) groups.push({ name, plans: [] })
            groups.at(-1).plans.push(plan)
          }
          return <div className="fw-task-list" key={start}>{groups.map(group => <section key={group.plans[0].plan_id} className={annual ? 'fw-stage-block' : undefined}>
            {annual && <h3 className="fw-stage-heading">{group.name}</h3>}
            {group.plans.map(p => {
              const open = p.plan_id === w.planId && collapsed !== p.plan_id
              return <article className="fw-task-row" key={p.plan_id}>
                <button className="fw-task-toggle" aria-expanded={open} aria-controls={'task-'+p.plan_id} onClick={() => {
                  setCollapsed(open ? p.plan_id : null)
                  if (w.planId !== p.plan_id) w.navigate({ plan: p.plan_id })
                }}>
                  <strong>{p.title}{p.status === 'cancelled' && ' · 취소됨'}</strong>
                  <span className="fw-task-period"><CalendarDays size={15} aria-hidden="true" />{p.planned_start_date}{p.planned_start_date !== p.planned_end_date && ` ~ ${p.planned_end_date}`}</span>
                  <ChevronDown className="fw-task-chevron" size={18} aria-hidden="true" />
                </button>
                <div id={'task-'+p.plan_id} hidden={!open} className="fw-task-body">
                  {open && <WorkDetail plan={p} workspace={w} guideTask={historyGuideId ? sourceTask : undefined} crop={annual?.crop_name} guideState={historyGuideId ? history : null} />}
                </div>
              </article>
            })}
          </section>)}</div>
        }}</PagedList>}

        {!w.plans.loading && !w.submissions.loading && !w.plans.error && !w.submissions.error && !tasks.length && <p>표시할 작업 계획이 없습니다.</p>}
        {canConfigure && <button className={button()} onClick={() => w.navigate({ view: 'cameras' })}>카메라 · 자동 촬영 설정</button>}
      </div>
    </div>
  </section>
}
