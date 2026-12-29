import { demoEnabled } from '../../lib/demoMode'
import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../context/useApp'
import TopHeader from './TopHeader'
import Sidebar from './Sidebar'
import AuthOverlay from '../modals/AuthOverlay'
import { ReviewCountsProvider } from '../ReviewCounts'
import { hasWorkSidebar, navigationItems } from './navConfig'
import { normalizePath, rememberWorkspacePage, workspaceDestination, workspaceForLocation } from '../../lib/workspaceNavigation'

export default function Layout() {
  const { sessionExpired, clearSessionExpired, user, menuRole, plantId, restoringSession } = useApp()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const workspace = workspaceForLocation(pathname, search)
  const scope = JSON.stringify([user?.source, user?.userId || user?.email, plantId])
  const history = useRef({ scope, pages: {}, mayHaveDraft: false })
  const path = normalizePath(pathname)

  useEffect(() => {
    if (history.current.scope !== scope) history.current = { scope, pages: {}, mayHaveDraft: false }
    if (restoringSession) return
    const page = rememberWorkspacePage(pathname, search, plantId)
    if (page) history.current.pages[workspace] = page
    if (path !== '/farming-workspace') history.current.mayHaveDraft = false
    else {
      const params = new URLSearchParams(search)
      if (['plan', 'records', 'gallery', 'reports', 'assessment', 'issues'].includes(params.get('tab')) ||
          params.has('plan') || (params.has('view') && params.get('view') !== 'usage')) {
        history.current.mayHaveDraft = true
      }
    }
  }, [scope, pathname, search, plantId, workspace, path, restoringSession])

  function changeWorkspace(next) {
    if (next === workspace || restoringSession) return
    const possiblyEditing = (path === '/farming-workspace' && history.current.mayHaveDraft) ||
      ['/cctv', '/camera-settings', '/capture-policies'].includes(path)
    if (possiblyEditing && !window.confirm('저장하지 않은 작성 내용이 사라질 수 있습니다. 업무 영역을 변경하시겠습니까?')) return
    const remembered = history.current.scope === scope ? history.current.pages[next] : null
    const sample = demoEnabled && new URLSearchParams(remembered?.split('?')[1]).get('mode') === 'sample'
    const items = navigationItems(user, menuRole, sample, next)
    setNavOpen(false)
    navigate(workspaceDestination(next, items, remembered))
  }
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
  const [authDismissed, setAuthDismissed] = useState(false)

  // 로그인 만료로 자동 로그아웃되면 로그인 창을 만료 안내와 함께 띄운다
  const showAuth = !user && (!authDismissed || sessionExpired)
  useEffect(() => {
    if (user) setAuthDismissed(false)
  }, [user])
  const closeAuth = () => {
    setAuthDismissed(true)
    clearSessionExpired()
  }

  if (restoringSession) return <p role="status">로그인 정보를 확인하고 있습니다.</p>
  return (
    <div className={hasWorkSidebar(user) ? 'app-shell work-shell' : 'app-shell'}>
      <TopHeader navOpen={navOpen} navToggleRef={navToggleRef} onToggleNav={() => setNavOpen((v) => !v)} onOpenAuth={() => setAuthDismissed(false)} workspace={workspace} onWorkspaceChange={changeWorkspace} workspaceDisabled={restoringSession} />
      <ReviewCountsProvider>
        {(user || demoEnabled) && <Sidebar area={workspace} open={navOpen} onClose={() => setNavOpen(false)} />}
        <main className="main">
          {user?.source === 'preview' && <div className="preview-notice" role="status">
            <strong>{user.roleName} 샘플 화면</strong> · 모의 데이터 · 저장 및 결재 불가
          </div>}
          {user?.source === 'api' && !user.permissionsLoaded && <div className="card" role="alert">서버에서 권한 목록을 받지 못했습니다. 권한 연동이 필요한 기능은 사용할 수 없습니다. 백엔드 업데이트 후 다시 로그인해 주세요.</div>}
          {!user && !demoEnabled ? <button type="button" className="btn-primary" onClick={() => setAuthDismissed(false)}>로그인</button> : <Outlet />}
        </main>
      </ReviewCountsProvider>
      {showAuth && (
        <AuthOverlay
          notice={sessionExpired ? '로그인 정보가 변경되었거나 만료되었습니다. 사용할 계정으로 다시 로그인해 주세요.' : ''}
          onClose={closeAuth}
        />
      )}
    </div>
  )
}
