import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, LayoutGrid, List, X } from 'lucide-react'
import { useApp } from '../context/useApp'
import { conditionLabels, plantCondition, loadPlantStatus, loadPowerHistory } from '../lib/oversight'
import { REVIEW_CHANGED } from '../lib/api'
import { workflowPath, workflowTime } from '../lib/workflow'
import { QueryStatus, useWorkflowQuery } from '../components/WorkflowUI'
import { ReviewCards, useQueue } from '../components/ReviewQueue'
import { PowerHistoryChart } from '../components/charts'
import PagedList from '../components/PagedList'
import './OversightPlants.css'

const columns = [
  ['name', '발전소명'], ['level', '종합 상태'], ['power', '현재 출력'], ['capacity', '설비 용량'],
  ['daily', '금일 발전량'], ['generation', '발전 상태'], ['agriculture', '영농 상태'], ['rate', '영농 이행률'],
]
const severity = { normal: 0, unknown: 1, warning: 2, error: 3 }
const number = (value, unit) => value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + ' ' + unit
const percent = ({ total, fulfilled }) => total ? fulfilled * 100 / total : null
const rate = row => row.farming ? percent(row.farming) : null
const farmingRate = row => row.farmingFailed ? '조회 실패' : number(rate(row), '%')

function Status({ level, children }) {
  return <span className="plant-status" data-level={level}>
    <i aria-hidden="true" />{children || conditionLabels[level]}
  </span>
}

function Summary({ rows, loading }) {
  const sum = (key, unit) => {
    const measured = rows.filter(row => row[key] != null)
    if (!measured.length) return '집계 미제공'
    const total = measured.reduce((value, row) => value + row[key], 0)
    const scope = measured.length < rows.length ? ' · ' + measured.length + '/' + rows.length + '곳' : ''
    return number(total, unit) + scope
  }
  const farming = rows.length && rows.every(row => row.farming) ? rows.reduce((sum, row) => ({
    total: sum.total + row.farming.total, fulfilled: sum.fulfilled + row.farming.fulfilled,
  }), { total: 0, fulfilled: 0 }) : null
  const counts = Object.keys(conditionLabels).map(level => [level, rows.filter(row => row.level === level).length])
  return <section className="oversight-summary" aria-label="발전소 요약">
    <div className="card">
      <h2>현재 총 발전 출력</h2>
      <strong>{loading ? '조회 중' : sum('power', 'kW')}</strong>
      <small>금일 누적 {sum('daily', 'kWh')}</small>
    </div>
    <div className="card">
      <h2>전체 영농 이행률</h2>
      <strong>{loading ? '조회 중' : farming?.total ? number(percent(farming), '%') : farming ? '계획 없음' : '집계 미제공'}</strong>
      {farming?.total > 0 && <progress value={farming.fulfilled} max={farming.total} aria-label="영농 이행률" />}
      <small>{farming ? '올해 이행 판정 ' + farming.fulfilled + '건 / 전체 계획 ' + farming.total + '건' : '올해 전체 계획 기준'}</small>
    </div>
    <div className="card">
      <h2>소속 발전소</h2><strong>{loading ? '조회 중' : rows.length + '개소'}</strong>
      <div className="condition-counts">{counts.map(([level, count]) =>
        (level !== 'unknown' || count > 0) && <Status key={level} level={level}>{conditionLabels[level]} {count}</Status>)}</div>
    </div>
  </section>
}

function PowerHistory({ row }) {
  const devices = row.live?.inverters.filter(iv => iv.deviceId) || []
  const [selected, setSelected] = useState('')
  const deviceId = devices.some(iv => iv.deviceId === selected) ? selected : devices[0]?.deviceId
  const history = useWorkflowQuery(signal => deviceId ? loadPowerHistory(row.plant.id, deviceId, signal) : [],
    [row.plant.id, deviceId])
  return <section>
    <h3>발전 출력 추이 · 최근 1시간</h3>
    {devices.length > 1 && <label>인버터<select className="input" value={deviceId} onChange={e => setSelected(e.target.value)}>
      {devices.map(iv => <option key={iv.deviceId} value={iv.deviceId}>인버터 {iv.externalSeq ?? iv.id}</option>)}
    </select></label>}
    <QueryStatus state={history} />
    {history.data && (history.data.length
      ? <div className="oversight-chart"><PowerHistoryChart rows={history.data} /></div>
      : <p className="text-muted">표시할 계측 이력이 없습니다.</p>)}
  </section>
}

function Detail({ row, close }) {
  const { hasPermission } = useApp()
  const { plant, info, farming, status } = row
  const cameras = info?.devices?.cameras
  const detail = useRef(null)
  useEffect(() => {
    detail.current.focus({ preventScroll: true })
    detail.current.scrollIntoView({ block: 'nearest' })
  }, [])
  return <aside ref={detail} tabIndex={-1} className="card oversight-detail" aria-label="발전소 상세">
    <div className="detail-hero" data-level={row.level}>
      <div className="workflow-card-heading"><h2>{plant.name}</h2>
        <button className="icon-btn" aria-label="발전소 상세 닫기" onClick={close}><X size={17} /></button>
      </div>
      <p className="text-muted">{plant.address || '주소 미등록'}</p>
      <Status level={row.level}>종합 상태 · {conditionLabels[row.level]}</Status>
    </div>
    <dl className="oversight-values">
      <div><dt>영농 상태</dt><dd><Status level={row.agriculture.level}>{row.agriculture.label}</Status></dd></div>
      <div><dt>계측 상태</dt><dd><Status level={row.generation.level}>{status}</Status></dd></div>
      <div><dt>설비 용량</dt><dd>{number(plant.capacityKw, 'kW')}</dd></div>
      <div><dt>현재 출력</dt><dd>{number(row.power, 'kW')}</dd></div>
      <div><dt>금일 발전량</dt><dd>{number(row.daily, 'kWh')}</dd></div>
      <div><dt>최근 수신</dt><dd>{workflowTime(info?.data_status?.last_updated_at)}</dd></div>
    </dl>
    {hasPermission('telemetry:read') && <PowerHistory row={row} />}
    <section><h3>CCTV 현황</h3>
      <p>{cameras == null ? '등록 정보 미제공' : cameras === 0 ? '등록된 카메라 없음' : '등록 카메라 ' + cameras + '대'}</p>
      {hasPermission('vision:read') && <Link to={workflowPath('/cctv', { plantId: plant.id })}>CCTV · 증빙 보기</Link>}
    </section>
    <section><h3>영농 현황</h3>
      <p>{farming ? '올해 계획 ' + farming.total + '건 · 이행 판정 ' + farming.fulfilled + '건' : row.farmingFailed ? '평가 조회 실패' : '평가 집계 미제공'}</p>
      {hasPermission('farming_activity:read') && <Link to={workflowPath('/my-compliance', { plantId: plant.id })}>영농활동 보기</Link>}
    </section>
  </aside>
}

function PlantCard({ row, selected, select }) {
  const { plant, level, generation, agriculture } = row
  return <button type="button" data-level={level} aria-pressed={selected} onClick={select}>
    <span className="plant-title"><strong>{plant.name}</strong><Status level={level} /></span>
    <small>{plant.address || '주소 미등록'}</small>
    <span className="plant-power">현재 출력 <b>{number(row.power, 'kW')}</b></span>
    <span>금일 발전량 <b>{number(row.daily, 'kWh')}</b></span>
    <span className="plant-divider">발전 상태 <Status level={generation.level}>{generation.label}</Status></span>
    <span>영농 상태 <Status level={agriculture.level}>{agriculture.label}</Status></span>
    <span>영농 이행률 <b>{farmingRate(row)}</b></span>
  </button>
}

function PlantTable({ items, selected, select, sort, setSort }) {
  return <div className="table-wrap" role="region" aria-label="발전소 운영 현황 테이블" tabIndex={0}>
    <table className="data"><thead><tr>{columns.map(([key, title]) =>
      <th key={key} aria-sort={key === sort.key ? sort.direction === 1 ? 'ascending' : 'descending' : undefined}>
        <button onClick={() => setSort({ key, direction: sort.key === key ? -sort.direction : 1 })}>
          {title}{sort.key === key ? sort.direction === 1 ? ' ↑' : ' ↓' : ''}
        </button>
      </th>)}</tr></thead>
      <tbody>{items.map(row => <tr key={row.plant.id} data-level={row.level}>
        <td><button className="icon-btn" aria-pressed={selected === row.plant.id} onClick={event => select(row, event)}>
          <span>{row.plant.name}<small>{row.plant.address}</small></span><ChevronRight size={14} />
        </button></td>
        <td><Status level={row.level} /></td>
        <td>{number(row.power, 'kW')}</td><td>{number(row.plant.capacityKw, 'kW')}</td><td>{number(row.daily, 'kWh')}</td>
        <td><Status level={row.generation.level}>{row.generation.label}</Status></td>
        <td><Status level={row.agriculture.level}>{row.agriculture.label}</Status></td>
        <td>{farmingRate(row)}{row.farming && <small>{row.farming.fulfilled}/{row.farming.total}건</small>}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

function sortValue(row, key) {
  if (key === 'name') return row.plant.name
  if (key === 'capacity') return row.plant.capacityKw
  if (key === 'rate') return rate(row)
  if (key === 'level') return severity[row.level]
  if (key === 'generation' || key === 'agriculture') return severity[row[key].level]
  return row[key]
}

function PlantList({ rows }) {
  const [params, setParams] = useSearchParams()
  const status = params.get('status')
  const filter = Object.hasOwn(conditionLabels, status) || ['attention', 'farming'].includes(status) ? status : ''
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState('card')
  const [sort, setSort] = useState({ key: 'name', direction: 1 })
  const [selected, setSelected] = useState('')
  const matches = (row, key) => !key || row.level === key ||
    (key === 'attention' && ['warning', 'error'].includes(row.level)) ||
    (key === 'farming' && ['warning', 'error'].includes(row.agriculture.level))
  const visible = rows.filter(row => matches(row, filter) &&
    [row.plant.name, row.plant.address].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  visible.sort((a, b) => {
    const left = sortValue(a, sort.key), right = sortValue(b, sort.key)
    if (left == null || right == null) return Number(left == null) - Number(right == null)
    return sort.direction * (typeof left === 'number' ? left - right : left.localeCompare(right, 'ko'))
  })
  const detail = visible.find(row => row.plant.id === selected)
  const filters = { '': '전체', ...conditionLabels }
  const trigger = useRef(null)
  const select = (row, event) => {
    trigger.current = event.currentTarget
    setSelected(row.plant.id)
  }
  const close = () => {
    setSelected('')
    trigger.current?.focus()
  }
  return <div className={detail ? 'oversight-split' : ''}>
    <section className="card oversight-plants" aria-label="발전소별 운영 상태">
      <div className="workflow-card-heading">
        <div><h2>발전소별 운영 상태 <small>{visible.length}개소</small></h2>
          <small>발전소를 선택하면 상세 정보를 확인할 수 있습니다.</small></div>
        <div className="segmented" role="group" aria-label="발전소 보기 방식">
          <button aria-pressed={mode === 'card'} className={mode === 'card' ? 'active' : ''} onClick={() => setMode('card')}><LayoutGrid size={15} />카드</button>
          <button aria-pressed={mode === 'table'} className={mode === 'table' ? 'active' : ''} onClick={() => setMode('table')}><List size={15} />표</button>
        </div>
      </div>
      {['attention', 'farming'].includes(filter) && <h3 className="plant-filter-title">{filter === 'attention' ? '주의·이상 발전소' : '영농 확인 필요'}</h3>}
      <div className="workflow-actions oversight-filters" role="group" aria-label="발전소 상태 필터">
        {Object.entries(filters).map(([key, label]) => {
          const count = rows.filter(row => matches(row, key)).length
          if (key === 'unknown' && !count) return null
          return <button key={key} className="icon-btn" aria-pressed={filter === key}
            onClick={() => setParams(key ? { status: key } : {}, { replace: true })}>
            {key ? <Status level={key}>{label} {count}</Status> : label + ' ' + count}
          </button>
        })}
        <input className="input" type="search" value={search} aria-label="발전소 검색" placeholder="발전소명 또는 위치 검색" onChange={e => setSearch(e.target.value)} />
        <select aria-label="정렬" value={sort.key} onChange={e => setSort({ key: e.target.value, direction: e.target.value === 'name' ? 1 : -1 })}>
          {columns.map(([key, title]) => <option key={key} value={key}>{title}순</option>)}
        </select>
      </div>
      {!visible.length ? <p>조건에 맞는 발전소가 없습니다.</p> :
        <PagedList items={visible} key={filter + search + sort.key + sort.direction} label="발전소" size={9}>{items => mode === 'card'
          ? <div className="oversight-grid">{items.map(row => <PlantCard key={row.plant.id} row={row} selected={selected === row.plant.id} select={event => select(row, event)} />)}</div>
          : <PlantTable items={items} selected={selected} select={select} sort={sort} setSort={setSort} />
        }</PagedList>}
    </section>
    {detail && <Detail key={detail.plant.id} row={detail} close={close} />}
  </div>
}

export default function OversightPlants() {
  const { user, backendPlants } = useApp()
  const data = useWorkflowQuery(signal => loadPlantStatus(backendPlants, user, signal),
    [backendPlants, user], true, { pollWhileVisible: true, pollIntervalMs: 60000 })
  useEffect(() => {
    window.addEventListener(REVIEW_CHANGED, data.reload)
    return () => window.removeEventListener(REVIEW_CHANGED, data.reload)
  }, [data.reload])
  const queue = useQueue()
  const pending = new Map()
  for (const item of queue.data?.draft || []) pending.set(item.plant_id, (pending.get(item.plant_id) || 0) + 1)
  const rows = (data.data || []).map(row => {
    const count = queue.data?.draft ? pending.get(row.plant.id) || 0 : null
    const { level, power, farming } = plantCondition(row, count)
    return { ...row, level, generation: power, agriculture: farming }
  })
  return <>
    <Summary rows={rows} loading={data.loading} />
    <ReviewCards queue={queue} />
    <QueryStatus state={data} />
    {data.data && <PlantList rows={rows} />}
  </>
}
