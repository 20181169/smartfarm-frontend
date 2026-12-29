import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { PLANTS, DEFAULT_PLANT_ID, getPlant } from '../data/plants'
import { fetchWeather } from '../lib/weather'
import { smpWon, recWon } from '../lib/format'
import { RPS_PRICE } from '../data/market'
import { hasKpxKey, loadMarket, peekMarket, smpNow, recSummary } from '../lib/kpx'
import {
  usePreviewData, apiLogin, apiGetMe, apiAssessmentPlants, resetApiSession, requireLogin, requiresLogin, apiPlantLive, apiGetDevices, mapPlant, setToken, getToken,
  AUTH_EXPIRED_EVENT,
} from '../lib/api'
import { createPreview } from '../lib/preview'
import { menuRoleOf } from '../lib/roles'
import { isWorkspaceUser, currentUser, hasPermission as userHasPermission } from '../lib/permissions'
import { canViewDemoData } from '../lib/uiPolicy'
import { demoEnabled } from '../lib/demoMode'
import { apiGetRegions } from '../lib/api'
import { AppContext } from './useApp'

// 인버터 모델 표기: 장비 목록(관리자 등 device:read 권한)이 있으면 실제 모델, 없으면 실시간 수신 대수만
function inverterModelLabel(devices, liveCount) {
  const models = (devices || []).filter((d) => d.device_type === 'inverter').map((d) => d.model || '모델 미등록')
  if (models.length) return `${[...new Set(models)].join(', ')} (${models.length}대)`
  return liveCount ? `${liveCount}대 (모델 정보 없음)` : null
}

const MOCK_LIST = Object.values(PLANTS)
// 백엔드 실발전소를 대시보드에 띄울 때 쓰는 표시용 템플릿.
// 시세/이력/작물 등 백엔드 미제공 필드는 데모값으로 스캐폴딩하고,
// 식별정보·실시간 계측만 실데이터로 덮어쓴다.
const TEMPLATE = demoEnabled ? PLANTS[DEFAULT_PLANT_ID] : {}

// mapPlant 결과(백엔드 발전소) → 대시보드 표시용 plant 객체.
function toDisplayPlant(bp) {
  const capacityKw = bp.capacityKw ?? TEMPLATE.capacityKw
  return {
    ...TEMPLATE,
    id: bp.id,
    name: bp.name,
    shortName: bp.name,
    capacityKw,
    // 목표 발전량은 템플릿(200kW)의 용량 대비 목표시간을 이 발전소 용량으로 환산
    targetGenKwh: demoEnabled ? Math.round((TEMPLATE.targetGenKwh / TEMPLATE.capacityKw) * capacityKw) : null,
    // 사업주·안전관리자·시공사는 백엔드 발전소 정보(미등록이면 null → '-'). 템플릿(다른 발전소) 정보는 쓰지 않는다.
    // 인버터 모델은 장비 목록(/devices)에서 따로 채운다.
    owner: bp.ownerName ?? null,
    manager: bp.safetyManagerName ?? null,
    contractor: bp.contractorName ?? null,
    inverterModel: null,
    status: bp.status || 'ACTIVE',
    address: bp.address ?? null,
    location: bp.address ?? null,
    lat: bp.lat ?? null,
    lng: bp.lng ?? null,
    source: 'api',
    _backend: true,
  }
}

export function AppProvider({ children }) {
  const [plantId, setPlantId] = useState(DEFAULT_PLANT_ID)
  const [user, setUser] = useState(null)
  const [restoringSession, setRestoringSession] = useState(() => !!getToken())
  const [plantStatus, setPlantStatus] = useState('idle')
  const [sessionExpired, setSessionExpired] = useState(() => requiresLogin())
  const account = useRef(null)
  const pendingLogin = useRef(null)
  const plantRequest = useRef(null)
  // The redesigned application uses one white theme, including restored sessions.
  const theme = 'light'
  const [meteo, setMeteo] = useState(null) // Open-Meteo 실시간 날씨(폴백용)

  // 백엔드 연동 상태
  const [connected, setConnected] = useState(false)
  const [backendPlants, setBackendPlants] = useState([]) // 실발전소 목록(mapPlant 적용)
  const [live, setLive] = useState(null) // 선택 발전소 실시간 현황
  const [liveState, setLiveState] = useState('idle') // idle | loading | ok | empty(계측 데이터 없음) | error
  const [devices, setDevices] = useState(null) // 선택 발전소 장비 목록(조회 권한 없으면 null — 뷰어 403)

  // 실계정은 서버가 반환한 관할 발전소만 선택한다. 데모 목록은 데모에서만 사용한다.
  const backendDisplay = useMemo(() => backendPlants.map(toDisplayPlant), [backendPlants])
  const plantList = useMemo(
    () => isWorkspaceUser(user) ? backendDisplay : MOCK_LIST,
    [user?.source, backendDisplay]
  )
  const basePlant = useMemo(() => {
    if (isWorkspaceUser(user)) return backendDisplay.find(p => p.id === plantId)
    return getPlant(plantId)
  }, [backendDisplay, plantId, user?.source])
  const isBackendPlant = !!basePlant?._backend

  // 전력거래소 SMP·REC 시세(공공데이터포털 직접 호출). 30분마다 다시 읽고(응답은 kpx.js 가 캐시),
  // 지금 시각의 SMP(시간대별 값)가 바뀌므로 요약은 5분마다 다시 계산한다.
  // 저장해 둔 시세가 있으면 그 값으로 시작(새로고침 직후 '불러오는 중'이 보이지 않게), 없으면 불러오는 중.
  const [marketRaw, setMarketRaw] = useState(() => peekMarket() ?? { status: hasKpxKey() ? 'loading' : 'nokey' })
  const [marketTick, setMarketTick] = useState(0)
  useEffect(() => {
    if (user?.source === 'preview' || !hasKpxKey()) return undefined
    let alive = true
    const load = async () => {
      const m = await loadMarket()
      if (alive) setMarketRaw(m)
    }
    load()
    const t1 = setInterval(load, 30 * 60 * 1000)
    const t2 = setInterval(() => setMarketTick((x) => x + 1), 5 * 60 * 1000)
    return () => {
      alive = false
      clearInterval(t1)
      clearInterval(t2)
    }
  }, [user?.source])
  const market = useMemo(() => {
    if (user?.source === 'preview') {
      return { status: 'ok', loading: false, price: { smp: 112, rec: 74, weight: 1.5 } }
    }
    const smp = smpNow(marketRaw.smp)
    const rec = recSummary(marketRaw.rec)
    return {
      status: marketRaw.status, // nokey | loading | ok
      loading: marketRaw.status === 'loading', // 아직 시세를 못 받음 → 화면은 데모 숫자 대신 '-'
      error: marketRaw.error || null,
      smp, // 오늘 시간별 SMP 요약(없으면 null)
      rec, // 최근 REC 거래일 요약(없으면 null)
      // 수익 계산 단가: SMP = 최근 게시일 육지 평균, REC = 최근 거래일 종가. 없는 쪽은 데모 단가.
      price: { smp: smp?.avg ?? RPS_PRICE.smp, rec: rec?.price ?? RPS_PRICE.rec, weight: RPS_PRICE.weight },
    }
    // marketTick: 시간이 지나면 smpNow 가 고르는 '현재 시간대'가 바뀐다
  }, [marketRaw, marketTick, user?.source])

  // 테마 적용
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem('dongyang_theme', theme)
    } catch {
      /* ignore */
    }
  }, [theme])

  const clearAccount = useCallback(() => {
    pendingLogin.current?.abort()
    account.current?.abort()
    plantRequest.current?.abort()
    account.current = null
    resetApiSession()
    setUser(null)
    setBackendPlants([])
    setConnected(false)
    setLive(null)
    setDevices(null)
    setMeteo(null)
    setLiveState('idle')
    setPlantStatus('idle')
    setPlantId(DEFAULT_PLANT_ID)
    setRestoringSession(false)
    setSessionExpired(false)
  }, [])

  const refreshBackend = useCallback(async () => {
    if (!account.current || !userHasPermission(user, 'plant:read')) return
    plantRequest.current?.abort()
    plantRequest.current = new AbortController()
    const { signal } = plantRequest.current
    setPlantStatus('loading')
    try {
      const items = await apiAssessmentPlants(signal)
      if (signal.aborted) return
      setBackendPlants(items.map(mapPlant))
      setConnected(items.length > 0)
      setPlantId(prev => items.some(p => p.plant_id === prev) ? prev : items[0]?.plant_id || '')
      setPlantStatus('ok')
    } catch {
      if (signal.aborted) return
      setConnected(false)
      setBackendPlants([])
      setPlantId('')
      setPlantStatus('error')
    }
  }, [user])

  useEffect(() => { refreshBackend() }, [refreshBackend])

  const loadAccount = useCallback(async (expected) => {
    const controller = new AbortController()
    account.current = controller
    const token = getToken()
    try {
      const me = await apiGetMe(controller.signal)
      controller.signal.throwIfAborted()
      const current = currentUser(me)
      if (expected && (current.userId !== expected.userId || current.roleCode !== expected.roleCode)) {
        throw new Error('선택한 계정과 로그인 정보가 다릅니다. 해당 계정으로 다시 로그인해 주세요.')
      }
      setRestoringSession(false)
      setUser(current)
      setSessionExpired(false)
      return current
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason
      if (token === getToken()) setToken(null)
      clearAccount()
      throw error
    }
  }, [clearAccount])

  useEffect(() => {
    if (getToken()) {
      loadAccount().catch(error => {
        if (error.name !== 'AbortError' && !getToken()) setSessionExpired(true)
      })
    }
    const syncAccount = event => {
      if (event.storageArea !== localStorage || (event.key !== 'dongyang_token' && event.key !== null)) return
      // 다른 탭의 계정 변경은 현재 탭의 로그인으로 간주하지 않는다.
      requireLogin()
      clearAccount()
      setSessionExpired(true)
    }
    window.addEventListener('storage', syncAccount)
    return () => {
      account.current?.abort()
      plantRequest.current?.abort()
      pendingLogin.current?.abort()
      window.removeEventListener('storage', syncAccount)
    }
  }, [clearAccount, loadAccount])

  // 선택 발전소 실시간 현황 (연결 + 백엔드 발전소일 때만, 30초 주기)
  useEffect(() => {
    if (!connected || !isBackendPlant || !userHasPermission(user, 'telemetry:read')) {
      setLive(null)
      setLiveState('idle')
      return
    }
    let alive = true
    setLive(null)
    setLiveState('loading')
    const load = () =>
      apiPlantLive(plantId) // plantId = 백엔드 plant_id(UUID)
        .then((l) => {
          if (!alive) return
          const ok = !!(l && l.hasData)
          setLive(ok ? l : null)
          setLiveState(ok ? 'ok' : 'empty')
        })
        // 일시 조회 실패면 직전 계측값은 유지하고 상태만 표시(화면이 30초간 빈 화면으로 바뀌지 않게)
        .catch(() => alive && setLiveState('error'))
    load()
    const t = setInterval(load, 30 * 1000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [connected, isBackendPlant, plantId, user])

  // 선택 발전소 장비 목록(인버터 모델 표기용). 권한이 없거나 실패하면 null.
  useEffect(() => {
    if (!connected || !isBackendPlant || !userHasPermission(user, 'device:read')) {
      setDevices(null)
      return
    }
    let alive = true
    apiGetDevices(plantId)
      .then((d) => alive && setDevices(d?.items || []))
      .catch(() => alive && setDevices(null))
    return () => {
      alive = false
    }
  }, [connected, isBackendPlant, plantId, user])

  // Open-Meteo 날씨 (백엔드 환경센서가 없을 때 폴백). 백엔드 발전소는 등록 좌표 기준이고,
  // 좌표가 없으면 다른 지역(데모 기본 원주) 예보를 이 발전소 날씨처럼 보여주지 않도록 조회하지 않는다.
  // 있는 그대로: 등록 좌표가 있으면 값이 이상해도 그 좌표로 조회하고(화면에 좌표를 함께 표시), 없으면 조회하지 않는다.
  const plantLat = basePlant?.lat ?? null
  const plantLng = basePlant?.lng ?? null
  const noCoords = isBackendPlant && (plantLat == null || plantLng == null)
  const forecastAt = isBackendPlant && !noCoords ? { lat: plantLat, lng: plantLng } : null
  useEffect(() => {
    if (user?.source === 'preview' || noCoords || !basePlant || restoringSession) {
      setMeteo(null)
      return undefined
    }
    let alive = true
    const coords = plantLat != null && plantLng != null ? { lat: plantLat, lon: plantLng } : null
    const load = async () => {
      const w = await fetchWeather(plantId, coords)
      // 어느 발전소용 예보인지 붙여 둔다 — 발전소를 바꾼 직후 이전 발전소 예보가 새 발전소 값처럼 보이지 않게
      if (alive && w) setMeteo({ ...w, _for: plantId })
    }
    load()
    const t = setInterval(load, 5 * 60 * 1000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [plantId, plantLat, plantLng, noCoords, basePlant, restoringSession, user?.source])

  // 실시간 계측(MRT 정규화 텔레메트리)을 발전소 객체에 병합 → 뷰는 그대로 실데이터 표시.
  // 백엔드가 주는 값은 0이어도 그대로 노출하고(실측), 미제공 값(PEAK·인버터 온도·시세·이력)은
  // 인버터는 null('-' 표시), 발전소 단위는 목 템플릿으로 폴백한다.
  const plant = useMemo(() => {
    if (!live || !live.hasData) {
      // 계측 데이터가 없는 백엔드 발전소도 장비 목록이 있으면 인버터 모델은 보여준다
      return basePlant?._backend && devices ? { ...basePlant, inverterModel: inverterModelLabel(devices, 0) } : basePlant
    }
    const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d)
    const withUnit = (v, unit, d = 1) => (v == null ? '-' : `${v.toFixed(d)} ${unit}`)
    const joinPhases = (vals) =>
      vals.every((x) => x == null) ? '-' : vals.map((x) => (x == null ? '-' : x.toFixed(1))).join(', ')

    const cur = round(live.currentPowerKw, 2) // 인버터 데이터가 없으면 null('-')
    // 금일 발전량을 계산할 수 없으면(이력 없음·오늘 내내 통신 두절) null('-') — 템플릿 값으로 채우지 않는다
    const genLive = live.todayGenKwh != null
    const gen = genLive ? round(live.todayGenKwh) : null
    const env = live.environment
    // 인버터 데이터가 없으면 빈 목록(템플릿의 가상 인버터를 실발전소에 보여주지 않음).
    // 통신 두절 인버터의 계측값은 측정값이 아니므로(RTU 가 채운 0·직전값) '-' 로 표시한다.
    const inv = live.inverters.map((iv) => {
      const nr = !!iv.noResponse
      const val = (v, d) => (nr ? null : round(v, d))
      return {
        id: iv.id,
        deviceId: iv.deviceId,
        externalSeq: iv.externalSeq,
        powerKw: val(iv.powerKw, 2), // AC 출력(grid_power_kw)
        dcPowerKw: val(iv.dcPowerKw, 2), // DC 전력(pv_power_kw)
        dcV: val(iv.dcVoltV), // pv_total_voltage_v
        dcA: val(iv.dcCurrentA), // pv_total_current_a
        acV: nr ? '-' : joinPhases(iv.acVoltV), // R-S, S-T, T-R 선간전압
        acA: nr ? '-' : joinPhases(iv.acCurrentA), // R, S, T 상전류
        freqHz: val(iv.freqHz),
        energyKwh: round(iv.energyKwh), // 보정 누적(corrected_energy_wh)
        todayGenKwh: round(iv.todayKwh),
        peakKw: null, // 백엔드 미제공
        temp: null, // 인버터 온도 미제공
        runHours: null, // 미제공
        // 지연=백엔드 수신 끊김(stale) / 통신 두절=RTU 요청에 인버터 무응답(receive_count 정지) /
        // 정지=값이 전부 0(송수신 카운트가 없어 두절 여부 판단 불가) / 대기=응답 정상·출력 0 / 가동=출력 중
        state: iv.stale ? '지연'
          : nr ? '통신 두절'
            : iv.noMeasurement ? '정지'
              : (iv.powerKw ?? 0) > 0 ? '가동' : '대기',
        lastRecvAt: iv.lastRecvAt, // 통신 두절 시작 판단용(마지막 응답 시각)
        comm: iv.comm,
        _live: true,
      }
    })
    return {
      ...basePlant,
      currentPowerKw: cur,
      todayGenKwh: gen,
      // 금일 발전시간 = 금일 발전량 / 설비용량 (등가 가동시간)
      todayGenHours: genLive && basePlant.capacityKw ? +(gen / basePlant.capacityKw).toFixed(2) : null,
      yesterdayGenKwh: null, // 발전 이력 API 없음
      // 대시보드 표기 단가(SMP + REC×가중치)와 같은 식 — KPX 시세가 있으면 시세, 없으면 데모 단가
      // 시세를 불러오는 중이면 데모 단가로 잠깐 계산하지 않고 '-'
      todayRevenueMan: genLive && !market.loading && market.price.smp != null && market.price.rec != null && market.price.weight != null ? +((smpWon(gen, market.price) + recWon(gen, market.price)) / 10000).toFixed(1) : null,
      co2ReducedTon: genLive ? +((gen * 0.48) / 1000).toFixed(2) : null,
      acPower: withUnit(live.currentPowerKw, 'kW'),
      dcPower: withUnit(live.dcPowerKw, 'kW'),
      dcVolt: withUnit(live.dcVoltV, 'V'),
      dcCurr: withUnit(live.dcCurrentA, 'A'),
      acVolt: withUnit(live.acVoltV, 'V'),
      acFreq: withUnit(live.acFreqHz, 'Hz'),
      conversionEff: live.conversionEff, // AC/DC(%) — 계산 불가면 null
      totalEnergyKwh: live.totalEnergyKwh,
      inverters: inv,
      inverterModel: inverterModelLabel(devices, inv.length),
      soilMoisture: env && env.soilMoisture != null ? `${env.soilMoisture} %` : basePlant.soilMoisture,
      soilTemp: env && env.soilTemp != null ? `${env.soilTemp} °C` : basePlant.soilTemp,
      cardTemp: env?.airTemp != null ? `${env.airTemp.toFixed(1)}°C` : basePlant.cardTemp,
      _live: true,
      _stale: live.stale,
      _lastUpdatedAt: live.lastUpdatedAt,
      _invNoData: live.noMeasurementCount || 0, // 계측값 없는(통신 두절·정지) 인버터 수
      _invNoResponse: live.noResponseCount || 0, // 그중 통신 두절(receive_count 정지)로 확인된 수
      _invTotal: live.inverters.length,
      _todayGenLive: genLive, // false 면 금일 발전량 확인 불가('-')
      _todayGenPartial: !!live.todayGenPartial,
      _todayGenUntil: live.todayGenUntilAt, // 통신 두절 전 마지막 응답 시각 → '금일 발전량 (09:08까지)'
    }
  }, [basePlant, live, devices, market.price, market.loading])

  // 날씨: 응답 중인 백엔드 환경센서 값을 우선, 센서가 없으면 Open-Meteo.
  // 기온=외기온도 센서(없으면 기상센서), 모듈온도=표면온도 센서, 경사/수평 일사량=센서 종류(sun_type)별 실측값.
  const weather = useMemo(() => {
    const env = live?.environment
    // 현재 발전소용으로 받은 예보만 쓴다(발전소 전환 직후 이전 발전소 예보가 남아 있을 수 있음)
    const m = meteo?._for === plantId ? meteo : null
    const sensorInfo = env && { staleSeqs: env.staleSeqs, sensorCount: env.sensorCount, source: 'sensor', noCoords }
    // 일출·일몰은 예보에서만 온다. 실발전소에서 예보가 없으면(좌표 미등록 등) 데모 시각 대신 '-'
    const sun = (key, demo) => m?.[key] ?? (isBackendPlant ? '-' : demo)
    if (env && !env.stale) {
      const fmt = (v, unit, d = 1) => (v == null ? '-' : `${v.toFixed(d)}${unit}`)
      const irr = env.irradiance
      return {
        // 일사 센서가 응답하지 않으면 날씨 상태는 예보(Open-Meteo)로
        cond: irr == null ? m?.cond ?? '-' : irr < 10 ? '🌙 일사 없음' : irr > 300 ? '☀️ 맑음' : '☁️ 흐림',
        temp: fmt(env.airTemp, '°C'),
        surfaceTemp: env.surfaceTemp != null ? fmt(env.surfaceTemp, '°C') : null,
        humidity: fmt(env.humidity, '%', 0),
        wind: fmt(env.wind, 'm/s'),
        inclinedIrr: env.inclinedIrr == null ? '-' : `${Math.round(env.inclinedIrr)} W/m²`,
        horizontalIrr: env.horizontalIrr == null ? '-' : `${Math.round(env.horizontalIrr)} W/m²`,
        sunrise: sun('sunrise', '05:28'),
        sunset: sun('sunset', '19:42'),
        syncedAt: env.ts,
        stale: false,
        ...sensorInfo,
      }
    }
    if (env) {
      // 센서가 전부 응답 없음 → 예보 값(있으면)을 보여주고 배지로 센서 상태를 알린다.
      // 예보의 일사량은 실측이 아니므로 표시하지 않는다.
      return {
        cond: m?.cond ?? '-',
        temp: m?.temp ?? '-',
        surfaceTemp: null,
        humidity: m?.humidity ?? '-',
        wind: m?.wind ?? '-',
        inclinedIrr: '-',
        horizontalIrr: '-',
        sunrise: sun('sunrise', '05:28'),
        sunset: sun('sunset', '19:42'),
        syncedAt: env.ts,
        stale: true,
        forecast: !!m,
        forecastAt: m ? forecastAt : null,
        ...sensorInfo,
      }
    }
    if (m) return { ...m, source: 'meteo', forecastAt }
    // 환경센서도 예보도 없는 실발전소(좌표 미등록이거나 예보 조회 중) → 화면의 데모 기본값 대신 모두 '-'
    if (isBackendPlant) {
      return {
        source: 'none', noCoords, cond: '-', temp: '-', surfaceTemp: null, humidity: '-', wind: '-',
        sunrise: '-', sunset: '-', inclinedIrr: '-', horizontalIrr: '-',
      }
    }
    return null
    // forecastAt 은 plantLat·plantLng 로만 바뀌므로 두 값을 의존성으로 둔다
  }, [live, meteo, noCoords, isBackendPlant, plantLat, plantLng, plantId])

  const selectPlant = useCallback(
    (id) => {
      if (plantList.some((p) => p.id === id)) setPlantId(id)
    },
    [plantList]
  )

  const logout = useCallback(() => {
    if (user?.source !== 'preview' && !requiresLogin()) setToken(null)
    clearAccount()
  }, [clearAccount, user?.source])

  const openPreview = useCallback(roleCode => {
    const { profile, read } = createPreview(roleCode)
    clearAccount()
    usePreviewData(read)
    account.current = new AbortController()
    setUser(profile)
  }, [clearAccount])

  const login = useCallback(u => {
    logout()
    setUser(u)
  }, [logout])

  const apiSignIn = useCallback(async (email, password, expected) => {
    pendingLogin.current?.abort()
    const controller = new AbortController()
    pendingLogin.current = controller
    try {
      await apiLogin(email, password, controller.signal)
      controller.signal.throwIfAborted()
      pendingLogin.current = null
      clearAccount()
      return await loadAccount(expected)
    } finally {
      if (pendingLogin.current === controller) pendingLogin.current = null
    }
  }, [clearAccount, loadAccount])

  // 사용 중 로그인 만료(API 401) → 로그아웃하고 재로그인 안내. 안내 없이 데모 화면으로 바뀌지 않게 한다.
  useEffect(() => {
    const onExpired = () => {
      logout()
      setSessionExpired(true)
    }
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [logout])
  const clearSessionExpired = useCallback(() => setSessionExpired(false), [])

  // 역할 메뉴 그룹: admin(시스템 관리자) | official(지자체 감독관) | owner(발전사업자)
  const menuRole = menuRoleOf(user)
  const hasPermission = useCallback((code) => userHasPermission(user, code), [user])

  const [demoRegions, setDemoRegions] = useState(null)
  useEffect(() => {
    const abort = new AbortController()
    setDemoRegions(null)
    if (demoEnabled && user?.roleCode === 'PROVINCE_ADMIN' && userHasPermission(user, 'region:read')) {
      apiGetRegions(abort.signal).then(data => {
        if (!abort.signal.aborted) setDemoRegions({ user, items: data.items || [] })
      }).catch(() => {}) // Failed scope lookup never enables demo data.
    }
    return () => abort.abort()
  }, [user])
  const canViewDemo = demoEnabled && canViewDemoData(user, demoRegions?.user === user ? demoRegions.items : [])

  const value = {
    canViewDemo,
    restoringSession,
    plantStatus,
    plantId,
    plant,
    plantList,
    user,
    theme,
    weather,
    market, // KPX SMP·REC 시세 { status, error, smp, rec, price }
    connected,
    backendPlants,
    menuRole,
    isLive: !!(plant && plant._live),
    liveState, // 백엔드 발전소 계측 조회 상태: loading | ok | empty(데이터 없음) | error
    hasPermission,
    selectPlant,
    login,
    openPreview,
    apiSignIn,
    logout,
    sessionExpired, // 로그인 만료로 자동 로그아웃됨 → 재로그인 안내
    clearSessionExpired,
    refreshBackend,
    canSwitchPlant: plantList.length > 1,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
