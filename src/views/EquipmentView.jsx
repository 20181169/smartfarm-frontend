import PagedList from '../components/PagedList'
import { useState, useEffect, useCallback } from 'react'
import { ScrollText, Server, Wifi } from 'lucide-react'
import { useApp } from '../context/useApp'
import { apiGetDevices, hasDataSession } from '../lib/api'
import { INV_STATE_BADGE } from '../lib/liveStatus'
import InverterLogModal from '../components/modals/InverterLogModal'
import MpptLogModal from '../components/modals/MpptLogModal'

const DEVICE_TYPE_LABEL = {
  inverter: '인버터',
  environment_sensor: '환경센서',
  weather_station: '기상관측',
  camera: '카메라',
  rtu: 'RTU',
  relay: '릴레이',
}
const DEVICE_STATUS_BADGE = {
  active: { cls: 'badge-active', label: '운영' },
  inactive: { cls: 'badge-neutral', label: '정지' },
  maintenance: { cls: 'badge-warning', label: '점검' },
  fault: { cls: 'badge-warning', label: '고장' },
}

// 백엔드 장비 인벤토리 (선택 발전소가 백엔드 발전소일 때만 표시)
function DeviceInventory({ plantId }) {
  const { user } = useApp()
  const [state, setState] = useState('idle') // idle | loading | ok | error | forbidden
  const [devices, setDevices] = useState([])
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    if (!hasDataSession()) {
      setState('idle')
      return
    }
    setState('loading')
    try {
      const data = await apiGetDevices(plantId)
      setDevices(data?.items || [])
      setState('ok')
    } catch (err) {
      // 조회 전용(VIEWER) 계정은 장비 조회 권한(device:read)이 없다 → 카드 자체를 숨김
      if (err.status === 403) {
        setState('forbidden')
        return
      }
      setState('error')
      setMsg(
        err.status === 401
          ? '로그인이 필요합니다.'
          : err.status === 0
            ? '백엔드에 연결할 수 없습니다.'
            : err.message
      )
    }
  }, [plantId])

  useEffect(() => {
    load()
  }, [load])

  if (state === 'forbidden') return null

  return (
    <div className="card">
      <div className="card-header">
        <span className="card-title"><Server /> 장비 인벤토리 (백엔드)</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {state === 'ok' && <span className="badge badge-active"><Wifi size={13} /> {user?.source === 'preview' ? '샘플 장비' : '백엔드 연결됨'}</span>}
        </div>
      </div>

      {state === 'loading' && <div className="text-muted" style={{ fontSize: 13, padding: '4px 2px' }}>불러오는 중…</div>}
      {state === 'error' && <div style={{ fontSize: 13, color: 'var(--terracotta)', fontWeight: 600, padding: '4px 2px' }}>{msg}</div>}
      {state === 'ok' && devices.length === 0 && (
        <div className="text-muted" style={{ fontSize: 13, padding: '6px 2px' }}>등록된 장비가 없습니다.</div>
      )}
      {state === 'ok' && devices.length > 0 && (
        <PagedList items={devices} label="장비 목록">{pageItems => <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>장비명</th><th>종류</th><th>모델</th><th>S/N</th><th>설치일</th><th>상태</th></tr>
            </thead>
            <tbody>
              {pageItems.map((d) => {
                const b = DEVICE_STATUS_BADGE[d.status] || { cls: 'badge-neutral', label: d.status || '-' }
                return (
                  <tr key={d.device_id}>
                    <td style={{ textAlign: 'left' }}><strong>{d.name}</strong></td>
                    <td>{DEVICE_TYPE_LABEL[d.device_type] || d.device_type}</td>
                    <td>{d.model || '-'}</td>
                    <td>{d.serial_number || '-'}</td>
                    <td>{d.install_date || '-'}</td>
                    <td><span className={`badge ${b.cls}`}>{b.label}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>}</PagedList>
      )}
    </div>
  )
}

const f1 = (v) => (v == null ? '-' : Number(v).toFixed(1))
const STATE_HINT = {
  '통신 두절': 'RTU 요청에 인버터 응답 없음(receive_count 정지) — 표시값은 측정값이 아님. 최종통신시간 = 마지막 응답 시각',
  대기: '통신 정상, 출력 0 (야간·저일사 대기)',
  정지: '계측값이 모두 0 — 야간 정지 또는 통신 무응답(송수신 카운트가 없어 구분 불가)',
  지연: '백엔드 데이터 수신 지연(stale)',
}
const sum = (vals) => {
  const xs = vals.filter((v) => v != null)
  return xs.length ? xs.reduce((s, v) => s + v, 0) : null
}
// 실연동 인버터(_live)는 백엔드 정규화 값만 쓰고(없으면 '-'), 데모 인버터는 기존 표시식을 유지한다.
const dcPowerOf = (inv) => (inv._live ? inv.dcPowerKw : inv.powerKw * 1.05)
const peakOf = (inv) => (inv._live ? inv.peakKw : inv.powerKw * 1.25)
const freqOf = (inv) => (inv._live ? inv.freqHz : 60)

export default function EquipmentView() {
  const { plant, liveState, hasPermission } = useApp()
  const [tab, setTab] = useState('inverter')
  const [logModal, setLogModal] = useState(null) // 'inverter' | 'mppt' | null

  const isLive = !!plant._live
  // 백엔드 발전소인데 계측 데이터가 없으면 템플릿의 가상 인버터를 보여주지 않는다
  const noData = !!plant._backend && !isLive
  const invs = noData ? [] : plant.inverters
  const totalDcP = sum(invs.map(dcPowerOf))
  const totalAcP = sum(invs.map((i) => i.powerKw))
  const totalGen = sum(invs.map((i) => i.todayGenKwh))

  return (
    <div className="view stack">
      <div>
        <div className="view-title">{plant._backend ? plant.name : `[${plant.id}] ${plant.shortName}`} 설비 현황</div>
        <div className="view-sub">
          {isLive
            ? '인버터 실시간 계측 (MRT 정규화 텔레메트리)'
            : noData
              ? liveState === 'loading' ? '계측 데이터를 불러오는 중…' : '연동된 인버터 계측 데이터가 없습니다'
              : '인버터 및 MPPT 스트링 실시간 계측'}
        </div>
      </div>

      {plant._backend && hasPermission('device:read') && <DeviceInventory plantId={plant.id} />}

      <div className="card">
        <div className="card-header">
          <div className="segmented">
            <button className={tab === 'inverter' ? 'active' : ''} onClick={() => setTab('inverter')}>인버터 실시간 현황</button>
            <button className={tab === 'mppt' ? 'active' : ''} onClick={() => setTab('mppt')}>MPPT (스트링) 현황</button>
          </div>
          <button
            className="btn-terracotta"
            disabled={noData || (isLive && tab === 'mppt')}
            title={
              noData ? '연동된 계측 데이터가 없습니다'
                : isLive && tab === 'mppt' ? 'MPPT 데이터는 수집하지 않습니다' : undefined
            }
            onClick={() => setLogModal(tab === 'mppt' ? 'mppt' : 'inverter')}
          >
            <ScrollText /> 이력 로그 조회
          </button>
        </div>

        <div className="text-sage" style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 8 }}>
          👈 좌우로 스와이프하여 상세 데이터를 확인하세요
        </div>

        {tab === 'inverter' && noData ? (
          <div className="text-muted" style={{ fontSize: 13, padding: '10px 2px', lineHeight: 1.6 }}>
            {liveState === 'loading'
              ? '불러오는 중…'
              : '이 발전소에는 아직 수신된 인버터 계측 데이터가 없습니다. 장비 등록과 RTU 수집 설정이 끝나면 표시됩니다.'}
          </div>
        ) : tab === 'inverter' ? (
          <PagedList items={invs} label="인버터 목록">{pageItems => <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>번호</th><th>상태</th><th>입력전압(V)</th><th>입력전류(A)</th><th>입력전력(kW)</th>
                  <th>출력전압 L1,L2,L3(V)</th><th>출력전류 L1,L2,L3(A)</th><th>출력전력(kW)</th>
                  <th>PEAK(kW)</th><th>주파수(Hz)</th><th>온도(°C)</th><th>일일발전량(kWh)</th><th>최종통신시간</th>
                </tr>
              </thead>
              <tbody>
                <tr className="row-summary">
                  <td>합계 ({invs.length}대)</td><td>-</td><td>-</td><td>-</td><td>{f1(totalDcP)}</td>
                  <td>-</td><td>-</td><td><strong>{totalAcP == null ? '-' : `${f1(totalAcP)} kW`}</strong></td><td>-</td><td>-</td><td>-</td>
                  <td><strong>{totalGen == null ? '-' : `${totalGen.toLocaleString()} kWh`}</strong></td><td>-</td>
                </tr>
                {pageItems.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      #{inv.id} 호기
                      {inv.externalSeq != null && <span className="text-muted" style={{ fontSize: 10.5, marginLeft: 4 }}>seq {inv.externalSeq}</span>}
                    </td>
                    <td>
                      <span className={`badge ${INV_STATE_BADGE[inv.state] || 'badge-active'}`} title={STATE_HINT[inv.state]}>
                        {inv.state || '가동'}
                      </span>
                    </td>
                    <td>{f1(inv.dcV)}</td><td>{f1(inv.dcA)}</td><td>{f1(dcPowerOf(inv))}</td>
                    <td>{inv.acV}</td><td>{inv.acA}</td><td><strong>{f1(inv.powerKw)}</strong></td>
                    <td>{f1(peakOf(inv))}</td><td>{f1(freqOf(inv))}</td><td>{inv.temp ?? '-'}</td>
                    <td><strong>{inv.todayGenKwh ?? '-'}</strong></td>
                    <td className="text-muted" style={{ fontSize: 11.5 }}>{inv.comm}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}</PagedList>
        ) : plant._backend ? (
          <div className="text-muted" style={{ fontSize: 13, padding: '10px 2px', lineHeight: 1.6 }}>
            MPPT(스트링) 채널 데이터는 MRT 연동 범위에서 수집하지 않습니다.
            <br />(업체 원본 PvChVolt·PvCurrent·Mppt_Volt·Mppt_Current 는 미수집 항목)
          </div>
        ) : (
          <PagedList items={invs} label="MPPT 목록">{pageItems => <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>번호</th><th>구분</th><th>1CH (A)</th><th>2CH (A)</th><th>3CH (A)</th><th>4CH (A)</th><th>상태</th></tr>
              </thead>
              <tbody>
                {pageItems.map((inv) => {
                  const a = (inv.dcA * 0.25).toFixed(1)
                  return (
                    <tr key={inv.id}>
                      <td>#{inv.id} 호기</td><td><strong>MPPT</strong></td>
                      <td>{a}</td><td>{a}</td><td>{a}</td><td>0.0</td>
                      <td><span className="badge badge-active">정상</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>}</PagedList>
        )}
      </div>

      {logModal === 'inverter' && (
        <InverterLogModal
          count={invs.length}
          plantId={plant.id}
          inverters={isLive ? invs : []}
          onClose={() => setLogModal(null)}
        />
      )}
      {logModal === 'mppt' && <MpptLogModal count={invs.length} onClose={() => setLogModal(null)} />}
    </div>
  )
}
