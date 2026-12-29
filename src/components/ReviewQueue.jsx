import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, ClipboardCheck, FileCheck2, Stamp } from 'lucide-react'
import { useApp } from '../context/useApp'
import { REVIEW_CHANGED } from '../lib/api'
import { loadQueues, queueLabels } from '../lib/oversight'
import { reportReviewStage } from '../lib/permissions'
import { archivedReportFilename, workflowPath, workflowTime } from '../lib/workflow'
import PagedList from './PagedList'
import { QueryStatus, useWorkflowQuery } from './WorkflowUI'

const cards = [
  { key: 'draft', path: '/my-compliance', icon: ClipboardCheck },
  { key: 'pending_review', path: '/compliance-report', icon: FileCheck2 },
  { key: 'pending_final_approval', path: '/compliance-report', icon: Stamp },
]

function useQueue(filter) {
  const { user, backendPlants } = useApp()
  const queue = useWorkflowQuery(signal => loadQueues(backendPlants, user, signal, filter),
    [user, backendPlants, filter], false, { pollWhileVisible: true, pollIntervalMs: 60000 })
  useEffect(() => {
    window.addEventListener(REVIEW_CHANGED, queue.reload)
    return () => window.removeEventListener(REVIEW_CHANGED, queue.reload)
  }, [queue.reload])
  return queue
}

export function ReviewCards() {
  const { user, hasPermission } = useApp()
  const queue = useQueue()
  const stage = reportReviewStage(user)
  const canProcess = {
    draft: hasPermission('farming_activity:read') && hasPermission('farming_activity:review'),
    pending_review: stage === 'review',
    pending_final_approval: stage === 'final',
  }
  const mine = cards.filter(card => canProcess[card.key])
  const ready = mine.every(card => Array.isArray(queue.data?.[card.key]))
  const total = ready ? mine.reduce((sum, card) => sum + queue.data[card.key].filter(row => row.actionable).length, 0) : null
  return <section className="card review-cards" aria-label="처리 대기 업무">
    <div className="workflow-card-heading">
      <h2>{mine.length ? '처리 대기 업무' : '영농·보고서 진행 현황'}</h2>
      <span role="status">{!mine.length ? '조회 가능한 발전소 전체 · 조회 전용' : queue.loading ? '업무 집계 중…'
        : total == null ? '내가 처리할 업무 · 집계 미제공' : '내가 처리할 업무 ' + total + '건'}</span>
    </div>
    <div className="review-card-grid">
      {cards.map(({ key, path, icon: Icon }) => {
        const rows = queue.data?.[key]
        const count = rows?.length
        const actions = rows?.filter(row => row.actionable).length
        const text = queue.loading ? '조회 중' : count == null ? '집계 미제공' : count + '건'
        const canRead = hasPermission(key === 'draft' ? 'farming_activity:read' : 'report:read')
        const content = <><span><Icon size={19} />{queueLabels[key]}</span><strong>{text}</strong>
          {canRead && <span>{actions ? '처리 가능 ' + actions + '건' : '목록 보기'}<ChevronRight size={16} /></span>}</>
        return canRead ? <Link key={key} className="review-card" data-actionable={!!actions}
          to={path + '?queue=' + key}>{content}</Link> : <div key={key} className="review-card">{content}</div>
      })}
    </div>
    {queue.data?.failed && <p role="alert" className="workflow-warning">일부 업무의 전체 건수를 확인하지 못했습니다. <button type="button" className="icon-btn" onClick={queue.reload}>다시 조회</button></p>}
  </section>
}

export function ReviewQueue({ filter }) {
  const { backendPlants } = useApp()
  const queue = useQueue(filter)
  const [plantId, setPlantId] = useState('')
  const [search, setSearch] = useState('')
  const reports = filter !== 'draft'
  const names = new Map(backendPlants.map(plant => [plant.id, plant.name]))
  const rows = queue.data?.[filter]
  const visible = rows?.filter(row => {
    const title = reports ? archivedReportFilename(row) : row.title
    return (!plantId || row.plant_id === plantId) &&
      [title, names.get(row.plant_id), reports ? row.file_name : ''].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  })
  return <div className="view stack">
    <div className="workflow-card-heading"><h1 className="view-title">{queueLabels[filter]}</h1>
      <Link className="icon-btn" to="/oversight">통합관제</Link>
    </div>
    <section className="card" aria-label={queueLabels[filter]}>
      <div className="workflow-context-controls">
        <label>발전소<select value={plantId} onChange={e => setPlantId(e.target.value)}>
          <option value="">조회 가능한 발전소 전체</option>
          {backendPlants.map(plant => <option key={plant.id} value={plant.id}>{plant.name}</option>)}
        </select></label>
        <label>검색<input className="input" type="search" value={search} onChange={e => setSearch(e.target.value)}
          placeholder={reports ? '발전소명 또는 보고서명' : '발전소명 또는 활동명'} /></label>
      </div>
      <QueryStatus state={queue} />
      {queue.data && !rows && <p role="alert">집계 미제공 · 전체 목록을 확인하지 못했습니다. <button className="icon-btn" onClick={queue.reload}>다시 조회</button></p>}
      {visible && <><p role="status">{visible.length}건</p>
        {visible.length === 0 ? <p>해당하는 대기 업무가 없습니다.</p> :
          <PagedList items={visible} label={queueLabels[filter]} key={plantId + search}>{items =>
            <ul className="workflow-list">{items.map(row => {
              const target = reports
                ? '/farming-workspace?' + new URLSearchParams({ tab: 'reports', plant: row.plant_id, report: row.report_id })
                : workflowPath('/my-compliance', { plantId: row.plant_id, eventId: row.event_id, review: true })
              return <li key={row.report_id || row.event_id} className="workflow-card-heading">
                <div><strong>{reports ? archivedReportFilename(row) : row.title}</strong>
                  <p>{names.get(row.plant_id)} · {workflowTime(reports ? row.issued_at : row.started_at)}</p>
                </div>
                <Link className="icon-btn" to={target}>{row.actionable ? (filter === 'pending_final_approval' ? '최종 승인 대상 보기' : '검토 대상 보기') : '상세 보기'}</Link>
              </li>
            })}</ul>
          }</PagedList>}
      </>}
    </section>
  </div>
}
