import { demoEnabled } from '../lib/demoMode'
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useApp } from '../context/useApp'
import DailyReportModal from '../components/modals/DailyReportModal'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export default function CalendarView() {
  const { plant } = useApp()
  const [initialDate] = useState(() => new Date())
  const [year, setYear] = useState(initialDate.getFullYear())
  const [month, setMonth] = useState(initialDate.getMonth() + 1)
  const currentYear = new Date().getFullYear()
  const firstYear = Math.min(currentYear - 2, year)
  const lastYear = Math.max(currentYear + 1, year)
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i)
  const [selectedDay, setSelectedDay] = useState(null)

  const firstDayIndex = new Date(year, month - 1, 1).getDay()
  const totalDays = new Date(year, month, 0).getDate()

  const cells = []
  for (let i = 0; i < firstDayIndex; i++) cells.push(null)
  for (let d = 1; d <= totalDays; d++) {
    const baseGen = demoEnabled ? Number(plant.capacityKw) * 2.8 : null
    const gen = baseGen > 0 ? Math.round(baseGen + ((d * 37 + month * 19) % (baseGen * 0.5))) : null
    const rev = gen == null ? null : (gen * 0.0203).toFixed(1)
    cells.push({ day: d, gen, rev })
  }

  const changeMonth = (delta) => {
    let y = year
    let m = month + delta
    if (m > 12) { m = 1; y++ } else if (m < 1) { m = 12; y-- }
    setYear(y); setMonth(m)
  }

  return (
    <div className="view stack">
      <div>
        <div className="view-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {year}년 {month}월 발전량 달력
          {demoEnabled && plant._backend && <span className="badge badge-neutral" style={{ fontSize: 11 }}>데모</span>}
        </div>
        <div className="view-sub">
          {!demoEnabled ? '일별 발전 이력 데이터가 제공되지 않습니다.' : plant._backend
            ? '일별 발전 이력 API 연동 전이라 예시 값입니다 · 날짜를 클릭하면 상세 일간 리포트가 표시됩니다'
            : '날짜를 클릭하면 상세 일간 리포트가 표시됩니다'}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="icon-btn" aria-label="이전 달" onClick={() => changeMonth(-1)}><ChevronLeft /></button>
            <button className="icon-btn" aria-label="다음 달" onClick={() => changeMonth(1)}><ChevronRight /></button>
            <button className="btn-terracotta" onClick={() => { const today = new Date(); setYear(today.getFullYear()); setMonth(today.getMonth() + 1); setSelectedDay(null) }}>오늘</button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <select className="input" style={{ width: 'auto' }} aria-label="조회 연도" value={year} onChange={(e) => setYear(+e.target.value)}>
              {years.map((y) => <option key={y} value={y}>{y}년</option>)}
            </select>
            <select className="input" style={{ width: 'auto' }} aria-label="조회 월" value={month} onChange={(e) => setMonth(+e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}월</option>)}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 16, marginBottom: 12, fontSize: 12.5, fontWeight: 700 }}>
          <span className="text-blue">● 발전량 (kWh)</span>
          <span className="text-terra">● 매출액 (만원)</span>
        </div>

        <div className="cal-head">
          {WEEKDAYS.map((w) => <div key={w}>{w}</div>)}
        </div>
        <div className="cal-grid" style={{ marginTop: 6 }}>
          {cells.map((c, i) =>
            c ? (
              <button type="button" className="cal-cell" key={i} disabled={!demoEnabled} aria-label={`${year}년 ${month}월 ${c.day}일 일간 발전 리포트`} onClick={() => setSelectedDay(c)}>
                <span className="d-num">{c.day}</span>
                <span className="d-gen">{c.gen?.toLocaleString() ?? '—'}</span>
                <span className="d-rev">{c.rev ?? '—'}</span>
              </button>
            ) : (
              <div className="cal-cell empty" key={i} />
            )
          )}
        </div>
      </div>

      {selectedDay && (
        <DailyReportModal plant={plant} year={year} month={month} day={selectedDay.day} total={selectedDay} onClose={() => setSelectedDay(null)} />
      )}
    </div>
  )
}
