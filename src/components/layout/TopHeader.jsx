import { isWorkspaceUser } from '../../lib/permissions.js'
import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Menu, Clock, LogOut, LogIn, Radio } from 'lucide-react'
import { useApp } from '../../context/useApp'
import { nowStamp } from '../../lib/format'
import WorkspaceSwitcher from './WorkspaceSwitcher'

export default function TopHeader({ navOpen, navToggleRef, onToggleNav, onOpenAuth, workspace, onWorkspaceChange, workspaceDisabled }) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const {
    plant, plantId, plantList, selectPlant, canSwitchPlant, user, logout, connected, isLive, liveState,
  } = useApp()
  // 현재 선택 발전소가 목록에 없으면(데모↔백엔드 전환 직후) 앞에 붙여 셀렉터 값 불일치 방지.
  const options = isWorkspaceUser(user) || !plant ? plantList : plantList.some((p) => p.id === plantId) ? plantList : [plant, ...plantList]
  const [stamp, setStamp] = useState(nowStamp())

  useEffect(() => {
    const t = setInterval(() => setStamp(nowStamp()), 1000)
    return () => clearInterval(t)
  }, [])

  return (
    <header className="top-header">
      <div className="brand">
        <button className="nav-drawer-handle only-sm" ref={navToggleRef} onClick={onToggleNav} aria-controls="primary-sidebar" aria-expanded={navOpen} aria-label="메뉴">
          <Menu />
        </button>
        <span className="brand-title hide-sm">
          K 에너지 솔루션
        </span>
        <select
          className="plant-select" aria-label="발전소 선택"
          value={plantId}
          disabled={!canSwitchPlant}
          onChange={e => {
            const id = e.target.value
            selectPlant(id)
            if (pathname === '/farming-workspace') {
              const old = new URLSearchParams(search)
              const next = new URLSearchParams({ tab: old.get('tab') || 'intro' })
              if (old.get('mode') === 'sample') next.set('mode', 'sample')
              navigate({ pathname, search: next.toString() }, { replace: true })
            } else if (['/cctv', '/camera-settings', '/capture-policies'].includes(pathname)) {
              navigate({ pathname, search: '' }, { replace: true })
            }
          }}
          title={canSwitchPlant ? '발전소 선택' : '선택 가능한 발전소가 없거나 한 곳입니다'}
        >
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p._backend ? `🛰️ ${p.shortName}` : `[${p.id}] ${p.shortName}`} ({p.capacityKw ?? '-'}kW)
            </option>
          ))}
        </select>
      </div>

      <WorkspaceSwitcher workspace={workspace} onChange={onWorkspaceChange} disabled={workspaceDisabled} />

      <div className="header-actions">
        {/* '실시간'은 선택 발전소의 계측 데이터가 들어올 때만. 백엔드 연결만 됐으면 '계측 없음' */}
        {user?.source !== 'preview' && connected && (isLive ? (
          <span className="badge badge-active" title="선택 발전소 계측 데이터 수신 중">
            <Radio size={13} /> 실시간
          </span>
        ) : plant?._backend && liveState !== 'loading' ? (
          <span className="badge badge-neutral" title="백엔드는 연결됐지만 선택 발전소의 계측 데이터가 없습니다">
            <Radio size={13} /> 계측 없음
          </span>
        ) : null)}
        <span className="pill hide-sm mono">
          <Clock /> {stamp}
        </span>

        {user?.source === 'preview' ? (
          <button className="btn-ghost" onClick={() => { logout(); navigate('/', { replace: true }) }}>
            <LogOut /> 샘플 종료
          </button>
        ) : user ? (
          <>
            <span className="pill hide-sm" title={user.roleCode || ''}>
              {user.roleName || (user.role === '발전사업자' ? '사업자' : '관리자')} · {user.name}
            </span>
            <button className="btn-ghost" onClick={logout} title="로그아웃" aria-label="로그아웃">
              <LogOut /> <span className="btn-label">로그아웃</span>
            </button>
          </>
        ) : (
          <button className="btn-primary" onClick={onOpenAuth}>
            <LogIn /> 로그인
          </button>
        )}


      </div>
    </header>
  )
}
