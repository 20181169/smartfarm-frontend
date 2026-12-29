import AssessmentQueue from '../components/AssessmentQueue'
import { useEffect, useRef, useState, useMemo } from 'react'
import { ShieldCheck, MapPin, ListChecks, ClipboardCheck, Lock, Database } from 'lucide-react'
import { useApp } from '../context/useApp'
import OversightPlants from './OversightPlants'
import { AGRI_ADMIN_DATA, complianceBadge } from '../data/compliance'
import ReviewerTasks from '../components/ReviewerTasks'

const { summary, sites, priorityWatchlist, recentReports } = AGRI_ADMIN_DATA
const DEMO_SITES = Object.values(sites)

const DEMO_KPIS = [
  { key: 'all', label: '전체 사업장', value: summary.totalSites, color: 'var(--blue)' },
  { key: 'normal', label: '정상 이행', value: summary.normalSites, color: 'var(--sage-strong)' },
  { key: 'watch', label: '관찰 필요', value: summary.watchSites, color: 'var(--terracotta)' },
  { key: 'inspection', label: '현장점검', value: summary.inspectionSites, color: 'var(--text-3)' },
  { key: 'action', label: '시정 검토', value: summary.actionSites, color: 'var(--text-3)' },
]

function StatTile({ label, value, color, active, clickable, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        textAlign: 'left',
        background: 'var(--card, #fff)',
        border: `1px solid ${active ? 'var(--sage-strong)' : 'var(--border)'}`,
        outline: active ? '2px solid var(--sage-strong)' : 'none',
        borderRadius: 12,
        padding: '14px 16px',
        cursor: clickable ? 'pointer' : 'default',
        boxShadow: active ? '0 6px 18px rgba(61,90,71,.18)' : 'none',
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)' }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color, lineHeight: 1.2 }}>{value}</div>
    </button>
  )
}

export default function OversightView() {
  const { user, connected, hasPermission, canViewDemo, backendPlants, plant, plantId } = useApp()
  const mapRef = useRef(null)
  const mapObj = useRef(null)
  const groupRef = useRef(null)
  const [mapReady, setMapReady] = useState(false)
  const [filter, setFilter] = useState('all') // 데모 지도 필터
  const [requestedSource, setSource] = useState('backend')
  const source = canViewDemo ? requestedSource : 'backend' // 'demo' | 'backend'
  const realPlants = backendPlants

  // 지도에 표시할 사이트 목록 (소스/필터에 따라)
  const mapSites = useMemo(() => {
    if (source === 'backend') {
      return realPlants
        .filter((p) => p.lat != null && p.lng != null)
        .map((p) => ({ id: p.id, code: p.name, lat: p.lat, lng: p.lng, score: null, watch: false, real: true, capacity: p.capacityKw, status: p.status }))
    }
    const pass = (s) =>
      filter === 'all' ||
      (filter === 'watch' && s.status.includes('관찰')) ||
      (filter === 'normal' && s.status.includes('정상'))
    return DEMO_SITES.filter(pass).map((s) => ({ id: s.id, code: s.code, lat: s.lat, lng: s.lng, score: s.complianceScore, watch: s.status.includes('관찰'), real: false }))
  }, [source, realPlants, filter])

  // Leaflet 지도 초기화 (index.html 에서 CDN 로드)
  useEffect(() => {
    let cancelled = false
    let tries = 0
    const init = () => {
      if (cancelled) return
      const L = window.L
      if (!L) {
        if (tries++ < 30) setTimeout(init, 100)
        return
      }
      if (user?.source === 'preview' || !mapRef.current || mapObj.current) return
      const map = L.map(mapRef.current, { zoomControl: true, attributionControl: false })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }).addTo(map)
      groupRef.current = L.layerGroup().addTo(map)
      mapObj.current = map
      setMapReady(true)
      setTimeout(() => map.invalidateSize(), 120)
    }
    init()
    return () => {
      cancelled = true
      if (mapObj.current) {
        mapObj.current.remove()
        mapObj.current = null
        groupRef.current = null
      }
    }
  }, [])

  // 사이트 목록 변경 시 마커 재구성
  useEffect(() => {
    const map = mapObj.current
    const group = groupRef.current
    const L = window.L
    if (!map || !group || !L) return
    group.clearLayers()
    const pts = []
    mapSites.forEach((s) => {
      const name = document.createElement('span')
      name.textContent = s.code
      const details = document.createElement('div')
      details.textContent = s.real ? '용량 ' + (s.capacity ?? '-') + 'kW · 상태 ' + s.status : '이행점수 ' + s.score + '점'
      const color = s.real ? '#2563eb' : s.watch ? '#f59e0b' : '#10b981'
      const tail = s.score != null ? ` <span style="opacity:.9;font-weight:700;">(${s.score}점)</span>` : ''
      const icon = L.divIcon({
        className: 'agri-pin',
        html: `<div style="background:${color};color:#fff;padding:5px 11px;border-radius:20px;font-weight:800;font-size:11px;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.35);white-space:nowrap;display:inline-flex;align-items:center;gap:5px;"><span>🌾</span><span>${name.innerHTML}</span>${tail}</div>`,
        iconSize: null,
        iconAnchor: [70, 16],
      })
      const m = L.marker([s.lat, s.lng], { icon }).addTo(group)
      m.bindPopup(name.outerHTML + details.outerHTML)
      pts.push([s.lat, s.lng])
    })
    map.invalidateSize()
    if (pts.length) map.fitBounds(pts, { padding: [45, 45], maxZoom: source === 'backend' ? 11 : 9.5, animate: true })
  }, [mapSites, source, mapReady])

  // 서버가 제공한 발전소 조회 권한을 확인한다.
  if (!hasPermission('plant:read')) {
    return (
      <div className="view stack">
        <div className="card" style={{ textAlign: 'center', padding: '48px 20px' }}>
          <Lock size={40} style={{ color: 'var(--text-3)', marginBottom: 12 }} />
          <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>접근 권한이 없습니다</div>
          <div className="text-muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
            발전소 조회 권한이 필요합니다.
          </div>
        </div>
      </div>
    )
  }

  const isBackend = source === 'backend'
  const withCoords = mapSites.length

  return (
    <div className="view stack">
      <div>
        <div className="view-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <ShieldCheck size={20} /> 발전소 통합관제
          {isBackend
            ? <span className="badge badge-active" style={{ fontSize: 11 }}>{user?.source === 'preview' ? '샘플 발전소' : '백엔드 발전소'}</span>
            : <span className="badge badge-neutral" style={{ fontSize: 11 }}>데모 데이터</span>}
        </div>
        <div className="view-sub">
          {/* 백엔드 모드에선 데모 관할·리포트 기간(2027년 예시)을 보여주지 않는다 */}
          {isBackend
            ? `조회 가능한 발전소 ${realPlants.length}곳`
            : `${summary.authority} · 리포트 기간 ${summary.reportingPeriod} · 생성 ${summary.generatedAt}`}
        </div>
      </div>

      {isBackend && plant?._backend && hasPermission('farming_plan:read') && hasPermission('farming_assessment:read') && hasPermission('report:read') &&
        <AssessmentQueue key={plantId} plantId={plantId} plantName={plant.name} />}
      {isBackend ? <OversightPlants /> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          {DEMO_KPIS.map((k) => {
            const clickable = k.key === 'all' || k.value > 0
            return (
              <StatTile
                key={k.key}
                label={k.label}
                value={k.value}
                color={k.color}
                active={filter === k.key}
                clickable={clickable}
                onClick={() => clickable && setFilter(k.key)}
              />
            )
          })}
        </div>
      )}

      {/* 지도 */}
      {user?.source !== 'preview' && <div className="card">
        <div className="card-header">
          <span className="card-title"><MapPin /> 지역별 사업장 현황</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {!isBackend && (
              <span className="text-muted" style={{ fontSize: 12 }}>🟢 정상 · 🟠 관찰 · KPI 클릭 시 필터</span>
            )}
            {connected && canViewDemo && (
              <div className="segmented">
                <button className={!isBackend ? 'active' : ''} onClick={() => setSource('demo')}>데모</button>
                <button className={isBackend ? 'active' : ''} onClick={() => setSource('backend')}>
                  <Database size={12} /> 백엔드 실발전소
                </button>
              </div>
            )}
          </div>
        </div>

        {isBackend && (
          <div className="text-muted" style={{ fontSize: 12, paddingBottom: 6, lineHeight: 1.5 }}>
            백엔드 실발전소 <b>{realPlants.length}곳</b> 중 좌표 등록된 <b>{withCoords}곳</b>만 지도에 표시됩니다.
            계획별 평가 결과는 계획평가 메뉴에서 확인할 수 있습니다.
          </div>
        )}

        {/* isolation: Leaflet 내부 z-index(400~1000)가 사이드바·헤더 위로 새지 않게 쌓임 맥락을 분리 */}
        <div ref={mapRef} style={{ height: 380, borderRadius: 12, overflow: 'hidden', background: 'var(--bg-subtle)', isolation: 'isolate' }} />
      </div>}

      {isBackend && <ReviewerTasks />}
      {/* 우선 확인 대상 + 정기점검 (영농이행 = 데모. 백엔드 소스에선 미제공 안내) */}
      <div className="grid grid-3 oversight-inspections">
        <div className="card">
          <div className="card-header">
            <span className="card-title"><ListChecks /> 우선 확인 대상</span>
            <span className="text-muted" style={{ fontSize: 12 }}>위험도 순</span>
          </div>
          {isBackend ? (
            <div className="text-muted" style={{ fontSize: 13, padding: '6px 2px', lineHeight: 1.6 }}>
              종합 위험도 지표는 연결 준비 중입니다. 계획별 평가 결과는 계획평가 메뉴에서 확인해 주세요.
            </div>
          ) : (
            <div className="info-list">
              {priorityWatchlist.map((p) => (
                <div key={p.id} className="info-row" style={{ alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{p.name}</div>
                    <div className="text-muted" style={{ fontSize: 12 }}>{p.issue}</div>
                  </div>
                  <span className={`badge ${complianceBadge(p.badge)}`}>{p.level}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card" style={{ gridColumn: 'span 2' }}>
          <div className="card-header">
            <span className="card-title"><ClipboardCheck /> 최근 정기점검 현황</span>
            <span className="text-muted" style={{ fontSize: 12 }}>월간 자동생성</span>
          </div>
          {isBackend ? (
            <div className="text-muted" style={{ fontSize: 13, padding: '6px 2px', lineHeight: 1.6 }}>
              정기점검 현황은 연결 준비 중입니다.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>사업장 명칭</th><th>신고 작물</th><th>월간 영농활동</th>
                    <th>실경작 면적 비율</th><th>종합 판정</th>
                  </tr>
                </thead>
                <tbody>
                  {recentReports.map((r) => (
                    <tr key={r.id}>
                      <td style={{ textAlign: 'left' }}><strong>{r.name}</strong></td>
                      <td>{r.crop}</td>
                      <td>{r.events}</td>
                      <td>{r.area}</td>
                      <td><span className={`badge ${complianceBadge(r.badge)}`}>{r.result}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
