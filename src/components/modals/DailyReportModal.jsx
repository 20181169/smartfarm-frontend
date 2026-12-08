import { createPortal } from 'react-dom'
import { X, Printer } from 'lucide-react'

export default function DailyReportModal({ plant, year, month, day, total, onClose }) {
  const { gen: dayGen, rev: dayRev } = total
  const inverters = plant.inverters || []
  const sunHours = (3.8 + (day % 3) * 0.7).toFixed(1)
  const peakKw = (plant.capacityKw * (0.55 + (day % 4) * 0.08)).toFixed(1)
  const weatherTag = day % 4 === 0 ? '⛈️ 흐림' : day % 3 === 0 ? '☁️ 구름' : '☀️ 맑음'


  return createPortal(
    <div className="modal-backdrop daily-report-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <div>
            <h3 style={{ fontSize: 16 }}>{year}년 {month}월 {day}일 일간 발전 리포트</h3>
            <div style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 600, marginTop: 3 }}>{plant.name} · 예시 데이터</div>
          </div>
          <button className="modal-close" aria-label="닫기" onClick={onClose}><X /></button>
        </div>

        <div className="stat-tiles" style={{ marginBottom: 14 }}>
          <div className="stat-tile"><div className="t-label">일일 발전량</div><div className="t-value text-sage">{dayGen?.toLocaleString() ?? '—'} kWh</div></div>
          <div className="stat-tile"><div className="t-label">예상 수익</div><div className="t-value text-terra">{dayRev ?? '—'} 만원</div></div>
          <div className="stat-tile"><div className="t-label">일조 / 피크</div><div className="t-value" style={{ fontSize: 13 }}>{sunHours}h / {peakKw}kW</div></div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
          <span>⚡ 인버터별 상세 발전 내역</span>
          <span className="text-sage">날씨: {weatherTag}</span>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>ID</th><th>출력</th><th>시간</th><th>발전량</th><th>효율</th></tr></thead>
            <tbody>
              {!inverters.length && <tr><td colSpan={5}>표시할 인버터가 없습니다.</td></tr>}
              {inverters.map((inv) => {
                const invGen = dayGen == null ? null : Math.round(dayGen / inverters.length)
                const invPower = invGen == null ? '—' : (invGen / parseFloat(sunHours)).toFixed(1)
                const eff = (97.5 + (inv.id % 3) * 0.6).toFixed(1)
                return (
                  <tr key={inv.id}>
                    <td>#{inv.id}</td><td><strong>{invPower}kW</strong></td><td>{sunHours}h</td>
                    <td><strong>{invGen ?? '—'}kWh</strong></td><td className="text-sage">{eff}%</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button className="icon-btn" onClick={onClose}>닫기</button>
          <button className="btn-terracotta" onClick={() => window.print()}><Printer /> 인쇄 / PDF 저장</button>
        </div>
      </div>
    </div>, document.body
  )
}
