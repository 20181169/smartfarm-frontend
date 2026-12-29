import { usesActivityReview } from '../../lib/permissions'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import PagedList from '../../components/PagedList'
import { MutationStatus, QueryStatus, useWorkflowMutation, useWorkflowQuery } from '../../components/WorkflowUI'
import { apiFarmingActivity, apiMatchActivity, apiMatchCandidates, apiPlanAssessments, apiPlanMatches, apiPlanPreview, apiSavePlanAssessment } from '../../lib/api'
import { farmingPath } from '../../lib/farmingRoutes'
import { activityTypeLabel, planActivityIssues, workflowDate } from '../../lib/workflow'
import { button, dateTime, Field, PlanSelect, STATUS } from './WorkspaceShared'

const results = { fulfilled: '이행', not_fulfilled: '미이행', unable_to_determine: '판단 불가' }
const phases = { waiting: '대기', monitoring: '관찰 중', review_required: '검토 필요', excluded: '평가 제외' }

function MatchRecord({ workspace: w, matches, close }) {
  const candidates = useWorkflowQuery(signal => apiMatchCandidates(w.planId, signal), [w.planId, w.version])
  const mutation = useWorkflowMutation()
  const [id, setId] = useState('')
  const [comment, setComment] = useState('')
  const eligible = row => row.status === 'confirmed' && row.plant_id === w.plantId && !row.plan_id && !row.matched_plan_id &&
    !matches.some(m => m.event_id === row.event_id) && !planActivityIssues(w.plan, row).length
  const rows = candidates.data?.filter(eligible)
  const selected = rows?.some(row => row.event_id === id)
  return <form className="fw-form fw-legacy-match" onSubmit={e => {
    e.preventDefault()
    if (!selected || mutation.busy) return
    mutation.run(async () => {
      const current = await apiFarmingActivity(id)
      if (!eligible(current)) {
        setId(''); candidates.reload()
        throw new Error('연결 상태가 변경되었습니다. 수행 기록을 다시 선택해 주세요.')
      }
      return apiMatchActivity(w.planId, { event_id: id, comment: comment.trim() || null })
    }, () => { w.changed(); close() })
  }}>
    <p>작업 유형과 기간이 맞고 아직 계획에 연결되지 않은 확정 기록만 표시합니다.</p>
    <QueryStatus state={candidates} />
    {rows?.length === 0 && <p>연결 가능한 수행 기록이 없습니다.</p>}
    {!!rows?.length && <>
      <Field label="연결할 수행 기록"><select value={id} required onChange={e => setId(e.target.value)}>
        <option value="">기록 선택</option>
        {rows.map(row => <option key={row.event_id} value={row.event_id}>{row.title} · {dateTime(row.started_at)}</option>)}
      </select></Field>
      <Field label="연결 의견"><textarea value={comment} maxLength={2000} rows={2} onChange={e => setComment(e.target.value)} /></Field>
    </>}
    <div className="fw-actions">
      <button type="button" className={button()} disabled={mutation.busy} onClick={close}>닫기</button>
      <button type="submit" className={button(true)} disabled={!selected || mutation.busy}>수행 기록 연결</button>
    </div>
    <MutationStatus state={mutation} />
  </form>
}

function AssessmentDetails({ workspace: w }) {
  const [result, setResult] = useState(''), [comment, setComment] = useState('')
  const [matching, setMatching] = useState(false)
  const mutation = useWorkflowMutation()
  const canRead = w.hasPermission('farming_match:read')
  const canAssess = w.hasPermission('farming_assessment:update')
  const preview = useWorkflowQuery(signal => apiPlanPreview(w.planId, signal), [w.planId, w.version])
  const links = useWorkflowQuery(signal => canRead ? apiPlanMatches(w.planId, signal) : Promise.resolve([]), [canRead, w.planId, w.version])
  const history = useWorkflowQuery(signal => apiPlanAssessments(w.planId, signal), [w.planId, w.version])
  const data = preview.data
  const plan = w.plan
  const excluded = plan.status !== 'scheduled' || data?.phase === 'excluded'
  const ready = data && !excluded && !matching && !mutation.busy && workflowDate() > plan.planned_end_date
  const eligible = key => !!results[key] && key !== data?.final_assessment && (key !== 'fulfilled' || data?.valid_event_count > 0)
  const nextDate = new Date(plan.planned_end_date + 'T00:00:00Z')
  nextDate.setUTCDate(nextDate.getUTCDate() + 1)
  const valid = new Set(data?.valid_event_ids || [])
  const canLink = !usesActivityReview(w.user) && !excluded && canRead && w.hasPermission('farming_match:update') && w.hasPermission('farming_activity:read')
  const entries = [...(history.data || [])].sort((a, b) => new Date(b.assessed_at) - new Date(a.assessed_at))
  return <>
    <QueryStatus state={preview} />
    {data && <dl className="fw-assessment-summary">
      <div><dt>진행 단계</dt><dd>{excluded ? '평가 제외' : phases[data.phase] || '확인 필요'}</dd></div>
      <div><dt>유효 기록</dt><dd>{data.valid_event_count ?? '—'}건</dd></div>
      <div><dt>무효 기록</dt><dd>{data.invalidated_event_count ?? '—'}건</dd></div>
      <div><dt>최종 평가</dt><dd>{results[data.final_assessment] || '미평가'}</dd></div>
    </dl>}
    <section className="fw-assessment-block" aria-label="연결된 수행 기록">
      <div className="fw-panel-head"><h3>연결된 수행 기록</h3>
        {canLink && links.data && data && !matching && <button className={button()} disabled={mutation.busy} onClick={() => setMatching(true)}>기존 기록 연결</button>}
      </div>
      {canLink && matching && links.data && <MatchRecord workspace={w} matches={links.data} close={() => setMatching(false)} />}
      <QueryStatus state={links} />
      {!canRead ? <p>연결된 기록을 조회할 권한이 없습니다.</p> : links.data?.length === 0 ? <p className="fw-muted">연결된 수행 기록이 없습니다.</p> :
        <PagedList items={links.data} label="연결된 수행 기록">{rows => rows.map(m => {
          const issues = planActivityIssues(plan, { plant_id: plan.plant_id, activity_type: m.activity_type, started_at: m.event_started_at })
          const status = m.event_status === 'cancelled' ? '집계 제외' : issues.length ? '연결 조건 확인 필요'
            : valid.has(m.event_id) ? '유효 증빙' : data ? '유효 증빙에서 제외' : '평가 정보 확인 필요'
          return <article key={m.match_id || m.event_id} className="fw-assessment-row">
            <div><strong>{m.event_title}</strong><p>{activityTypeLabel(m.activity_type)} · {dateTime(m.event_started_at)} · {m.event_status === 'cancelled' ? '승인 취소' : STATUS[m.event_status] || m.event_status}</p>
              {m.comment && <p>{m.comment}</p>}{issues.map(text => <p key={text} className="fw-error">{text}</p>)}</div>
            <span className="fw-tag">{status}</span>
            {w.hasPermission('farming_activity:read') && <Link className={button()} to={farmingPath('records', { plan: w.planId, activity: m.event_id, origin: 'assessment' })}>기록·증빙 확인</Link>}
          </article>
        })}</PagedList>}
    </section>
    {canAssess && data && <section className="fw-assessment-block">
      <h3>최종 평가</h3>
      {excluded ? <p>이 계획은 평가 대상에서 제외되었습니다.</p> : <>
        {workflowDate() <= plan.planned_end_date && <p className="fw-guide-note">계획 종료 다음 날인 <b>{nextDate.toISOString().slice(0, 10)}</b>부터 평가할 수 있습니다.</p>}
        {!data.valid_event_count && <p className="fw-muted">이행 판정에는 유효한 수행 기록이 1건 이상 필요합니다.</p>}
        <form className="fw-form" onSubmit={e => {
          e.preventDefault()
          if (ready && eligible(result) && comment.trim()) mutation.run(() => apiSavePlanAssessment(w.planId, { result, comment: comment.trim() }),
            () => { setComment(''); setResult(''); w.changed() })
        }}>
          <fieldset className="fw-live-fieldset" disabled={!ready}>
            <Field label="평가 결과"><select required value={result} onChange={e => setResult(e.target.value)}>
              <option value="">결과 선택</option>
              {Object.entries(results).map(([key, text]) => <option key={key} value={key} disabled={!eligible(key)}>{text}</option>)}
            </select></Field>
            <Field label="평가 의견"><textarea rows={3} required maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></Field>
            <div className="fw-record-submit"><button className={button(true)} disabled={!eligible(result) || !comment.trim()}>평가 저장</button></div>
          </fieldset>
        </form>
        <MutationStatus state={mutation} />
      </>}
    </section>}
    <section className="fw-assessment-block" aria-label="평가 이력">
      <h3>평가 이력</h3><QueryStatus state={history} />
      {history.data && !entries.length && <p className="fw-muted">아직 등록된 평가가 없습니다.</p>}
      <PagedList items={entries} label="평가 이력">{rows => rows.map(entry => <article className="fw-record" key={entry.assessment_id}>
        <strong>{results[entry.previous_result] || '미평가'} → {results[entry.new_result] || entry.new_result}</strong>
        <p className="fw-prewrap">{entry.comment || '의견 없음'}</p>
        <p>{entry.reviewer_name && entry.reviewer_name + ' · '}{dateTime(entry.assessed_at)} · 유효 {entry.valid_event_count ?? '—'}건 · 무효 {entry.invalidated_event_count ?? '—'}건</p>
      </article>)}</PagedList>
    </section>
  </>
}

export default function WorkspaceAssessment({ workspace: w }) {
  return <section className="fw-panel fw-assessment">
    <div className="fw-panel-head"><h2><ClipboardCheck size={21} /> 영농계획 평가</h2>
      {w.plan && <button className={button()} onClick={() => w.go('plan')}>계획 상세</button>}</div>
    <QueryStatus state={w.plans} />
    {!!w.plans.data?.length && <PlanSelect label="평가할 작업 계획" workspace={w} onChange={id => w.navigate({ plan: id })} />}
    {w.plans.data?.length === 0 && <><p>평가할 작업 계획이 없습니다.</p>
      {w.hasPermission('farming_plan:create') && w.hasPermission('crop_guide:read') &&
        <button className={button(true)} onClick={() => w.navigate({ tab: 'plan', view: 'new-plan' })}>가이드로 영농계획 작성</button>}</>}
    {w.plan && <AssessmentDetails workspace={w} />}
  </section>
}
