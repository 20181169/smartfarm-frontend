import { useEffect, useRef, useState } from 'react'
import { Outlet, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/useApp'
import TopHeader from './TopHeader'
import Sidebar from './Sidebar'
import AuthOverlay from '../modals/AuthOverlay'
import { demoEnabled } from '../../lib/demoMode'

export default function Layout() {
  const { sessionExpired, clearSessionExpired, user, restoringSession, plantStatus, hasPermission, refreshBackend, connected, backendPlants } = useApp()
  const [params] = useSearchParams()
  const [navOpen, setNavOpen] = useState(false)
  const navToggleRef = useRef(null)
  useEffect(() => {
    if (!navOpen) return
    const closeOnEscape = event => {
      if (event.key === 'Escape' && navToggleRef.current?.offsetWidth) {
        setNavOpen(false)
        navToggleRef.current.focus()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [navOpen])
  const [authOpen, setAuthOpen] = useState(false)

  // 로그인 만료로 자동 로그아웃되면 로그인 창을 만료 안내와 함께 띄운다
  const showAuth = authOpen || sessionExpired
  const closeAuth = () => {
    setAuthOpen(false)
    clearSessionExpired()
  }

  if (restoringSession) return <p role="status">로그인 정보를 확인하고 있습니다.</p>
  const requestedPlant = params.get('plant')
  const invalidPlant = user?.source === 'api' && connected && requestedPlant && !backendPlants.some(p => p.id === requestedPlant)
  const needsPlant = user?.source === 'api' && !connected
  return (
    <div className="app-shell">
      <TopHeader navOpen={navOpen} navToggleRef={navToggleRef} onToggleNav={() => setNavOpen((v) => !v)} onOpenAuth={() => setAuthOpen(true)} />
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="main">
        {user?.source === 'api' && !user.permissionsLoaded && <div className="card" role="alert">서버에서 권한 목록을 받지 못했습니다. 권한 연동이 필요한 기능은 사용할 수 없습니다. 백엔드 업데이트 후 다시 로그인해 주세요.</div>}
        {!demoEnabled && user?.source !== 'api' ? <div className="card" role="status">
          <button type="button" className="btn-primary" onClick={() => setAuthOpen(true)}>로그인</button>
        </div> : invalidPlant ? <p role="alert">이 링크의 발전소에 접근할 수 없습니다.</p> : needsPlant ? <div className="card" role="status">
          {!hasPermission('plant:read') ? '발전소 조회 권한이 없습니다.' : plantStatus === 'error' ? '발전소 목록을 불러오지 못했습니다.' : plantStatus === 'ok'
            ? '접근 가능한 발전소가 없습니다.' : '발전소 목록을 확인하고 있습니다.'}
          {['error', 'ok'].includes(plantStatus) && <button type="button" onClick={refreshBackend}>다시 조회</button>}
        </div> : <Outlet key={user?.userId || user?.source || 'guest'} />}
      </main>
      {showAuth && (
        <AuthOverlay
          notice={sessionExpired ? '로그인 정보가 변경되었거나 만료되었습니다. 사용할 계정으로 다시 로그인해 주세요.' : ''}
          onClose={closeAuth}
        />
      )}
    </div>
  )
}
