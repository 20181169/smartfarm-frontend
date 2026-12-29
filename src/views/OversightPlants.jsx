import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, LayoutGrid, List, X } from 'lucide-react'
import { useApp } from '../context/useApp'
import { loadPlantStatus, loadPowerHistory } from '../lib/oversight'
import { REVIEW_CHANGED } from '../lib/api'
import { workflowPath, workflowTime } from '../lib/workflow'
import { QueryStatus, useWorkflowQuery } from '../components/WorkflowUI'
import { ReviewCards } from '../components/ReviewQueue'
import { PowerHistoryChart } from '../components/charts'
import PagedList from '../components/PagedList'
import './OversightPlants.css'

const columns = [
  ['name', '발전소명'], ['status', '계측 상태'], ['power', '현재 출력'], ['daily', '금일 발전량'], ['rate', '영농 이행률'],
]
const number = (value, unit) => value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + ' ' + unit
const percent = ({ total, fulfilled }) => total ? fulfilled * 100 / total : null
const rate = row => row.farming ? percent(row.farming) : null
const display = row => [row.plant.name, row.status, number(row.power, 'kW'), number(row.daily, 'kWh'), row.farmingFailed ? '조회 실패' : number(rate(row), '%')]

function Summary({ rows, loading }) {
  const allPower = rows.length && rows.every(row => row.power != null)
  const allFarming = rows.length && rows.every(row => row.farming)
  const power = allPower ? rows.reduce((sum, row) => sum + row.power, 0) : null
  const farming = allFarming ? rows.reduce((sum, row) => ({
    total: sum.total + row.farming.total, fulfilled: sum.fulfilled + row.farming.fulfilled,
  }), { total: 0, fulfilled: 0 }) : null
  const metrics = [
    ['현재 총 발전 출력', allPower ? number(power, 'kW') : '집계 미제공', '전체 발전소 기준'],
    ['영농 이행률', farming?.total ? number(percent(farming), '%') : farming ? '계획 없음' : '집계 미제공',
      farming ? '올해 이행 판정 ' + farming.fulfilled + '건 / 전체 계획 ' + farming.total + '건' : '올해 전체 계획 중 이행 판정 비율'],
    ['발전소 상태', rows.length + '곳', '계측 중 ' + rows.filter(row => row.status === '계측 중').length + '곳 · 그 외 ' + rows.filter(row => row.status !== '계측 중').length + '곳'],
  ]
  return <section className="oversight-summary" aria-label="발전소 요약">
    {metrics.map(([title, value, description]) => <div className="card" key={title}>
      <h2>{title}</h2><strong>{loading ? '조회 중' : value}</strong>
      <small>{loading ? '발전소 자료 확인 중' : description}</small>
    </div>)}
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
  return <aside className="card oversight-detail" aria-label="발전소 상세">
    <div className="workflow-card-heading"><h2>{plant.name}</h2>
      <button className="icon-btn" aria-label="발전소 상세 닫기" onClick={close}><X size={17} /></button>
    </div>
    <p className="text-muted">{plant.address || '주소 미등록'}</p>
    <dl className="oversight-values">
      <div><dt>계측 상태</dt><dd>{status}</dd></div>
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

function PlantList({ rows }) {
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState('card')
  const [sort, setSort] = useState({ key: 'name', direction: 1 })
  const [selected, setSelected] = useState('')
  const visible = rows.filter(row => (!filter || row.status === filter) &&
    [row.plant.name, row.plant.address].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const value = row => sort.key === 'name' ? row.plant.name : sort.key === 'rate' ? rate(row) : row[sort.key]
  visible.sort((a, b) => {
    const left = value(a), right = value(b)
    if (left == null || right == null) return Number(left == null) - Number(right == null)
    return sort.direction * (typeof left === 'number' ? left - right : left.localeCompare(right, 'ko'))
  })
  const detail = visible.find(row => row.plant.id === selected)
  const statuses = [...new Set(rows.map(row => row.status))]
  const select = row => setSelected(row.plant.id)
  return <div className={detail ? 'oversight-split' : ''}>
    <section className="card oversight-plants" aria-label="발전소별 운영 상태">
      <div className="workflow-card-heading">
        <h2>발전소별 운영 상태 <small>{visible.length}곳</small></h2>
        <div className="segmented">
          <button aria-pressed={mode === 'card'} className={mode === 'card' ? 'active' : ''} onClick={() => setMode('card')}><LayoutGrid size={15} />카드</button>
          <button aria-pressed={mode === 'table'} className={mode === 'table' ? 'active' : ''} onClick={() => setMode('table')}><List size={15} />표</button>
        </div>
      </div>
      <div className="workflow-actions oversight-filters">
        {['', ...statuses].map(status => <button key={status} className="icon-btn" aria-pressed={filter === status} onClick={() => setFilter(status)}>
          {status || '전체'} {status ? rows.filter(row => row.status === status).length : rows.length}
        </button>)}
      </div>
      <div className="workflow-context-controls">
        <label>발전소 검색<input className="input" type="search" value={search} placeholder="발전소명 또는 주소" onChange={e => setSearch(e.target.value)} /></label>
        <label>정렬<select value={sort.key} onChange={e => setSort({ key: e.target.value, direction: e.target.value === 'name' ? 1 : -1 })}>
          {columns.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
      </div>
      {!visible.length ? <p>조건에 맞는 발전소가 없습니다.</p> :
        <PagedList items={visible} key={filter + search + sort.key + sort.direction} label="발전소" size={9}>{items => mode === 'card'
          ? <div className="oversight-grid">{items.map(row => <button type="button" key={row.plant.id} aria-pressed={selected === row.plant.id} onClick={() => select(row)}>
            <strong>{row.plant.name}</strong><span>{row.status}</span>
            <span>현재 출력 <b>{number(row.power, 'kW')}</b></span>
            <span>금일 발전량 <b>{number(row.daily, 'kWh')}</b></span>
            <span>영농 이행률 <b>{row.farmingFailed ? '조회 실패' : number(rate(row), '%')}</b></span>
          </button>)}</div>
          : <div className="table-wrap"><table className="data"><thead><tr>{columns.map(([key, title]) =>
            <th key={key} aria-sort={key === sort.key ? sort.direction === 1 ? 'ascending' : 'descending' : undefined}>
              <button onClick={() => setSort({ key, direction: sort.key === key ? -sort.direction : 1 })}>{title}{sort.key === key ? sort.direction === 1 ? ' ↑' : ' ↓' : ''}</button>
            </th>)}</tr></thead><tbody>{items.map(row => <tr key={row.plant.id}>{display(row).map((cell, i) =>
              <td key={columns[i][0]}>{i === 0 ? <button className="icon-btn" onClick={() => select(row)}>{cell}<ChevronRight size={14} /></button> : cell}</td>)}</tr>)}</tbody></table></div>
        }</PagedList>}
    </section>
    {detail && <Detail key={detail.plant.id} row={detail} close={() => setSelected('')} />}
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
  return <>
    <Summary rows={data.data || []} loading={data.loading} />
    <ReviewCards />
    <QueryStatus state={data} />
    {data.data && <PlantList rows={data.data} />}
  </>
}
