import { isWorkspaceUser } from '../../lib/permissions.js'
import { demoEnabled } from '../../lib/demoMode'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, CircleAlert, Sprout } from 'lucide-react'
import { settingsDestination } from '../../lib/workspaceNavigation'
import { navigationItems } from './navConfig'
import { useApp } from '../../context/useApp'
import { useReviewCounts } from '../ReviewCounts'

const workspace = '/farming-workspace'

function MenuLink({ item, nav }) {
  const { user, sample, params, onClose, selected, area } = nav
  const { icon: Icon, label, tab, count } = item
  const counts = useReviewCounts()
  const pending = !sample && count ? counts[count]?.data : null
  const active = selected(item)
  let to = { pathname: item.to, search: item.search }
  if (item.to === '/settings') to = settingsDestination(area)
  if (tab) {
    const next = new URLSearchParams({ tab })
    if (sample) next.set('mode', 'sample')
    if (sample || !isWorkspaceUser(user)) {
      for (const key of ['phase', 'category']) {
        if (params.has(key)) next.set(key, params.get(key))
      }
    }
    if (params.has('plan')) next.set('plan', params.get('plan'))
    to = { pathname: workspace, search: next.toString() }
  }
  return <li><Link to={to} onClick={onClose} className={active ? 'nav-link active' : 'nav-link'}
    aria-current={active ? 'page' : undefined} aria-description={pending != null ? '검토 대기 ' + pending + '건' : undefined}>
    <Icon aria-hidden="true" /><span>{sample && tab === 'issues' ? '현장 확인' : label}</span>
    {pending > 0 && <span className="nav-count" title={'검토 대기 ' + pending + '건'} aria-hidden="true">{pending > 99 ? '99+' : pending}</span>}
  </Link></li>
}

function MenuGroup({ item, nav, current }) {
  const { sample, user, hasPermission, onClose } = nav
  const [expanded, setExpanded] = useState(current || !!item.expanded)
  const id = (item.id || 'farming') + '-menu'
  const Icon = item.icon
  const toggle = {
    type: 'button', 'aria-expanded': expanded, 'aria-controls': id,
    onClick: () => setExpanded(value => !value),
  }
  const label = <><Icon aria-hidden="true" /><span>{item.label}</span></>
  const chevron = <ChevronDown className="nav-chevron" aria-hidden="true" />
  return <li className={current ? 'nav-section current' : 'nav-section'}>
    {item.to ? <div className="nav-group-row">
      <Link className="nav-link" to={{ pathname: item.to, search: sample ? '?tab=start&mode=sample' : '?tab=start' }}
        onClick={() => { setExpanded(true); onClose?.() }}>{label}</Link>
      <button {...toggle} className="nav-link nav-group-toggle" aria-label={item.label + ' 하위 메뉴'}>{chevron}</button>
    </div> : <button {...toggle} className="nav-link nav-section-toggle">{label}{chevron}</button>}
    <ul id={id} className="nav-children" hidden={!expanded}>
      {item.children.filter(child => !child.permission || !isWorkspaceUser(user) || sample || hasPermission(child.permission))
        .map(child => <MenuLink key={child.tab || child.to} item={child} nav={nav} />)}
    </ul>
  </li>
}

export default function Sidebar({ open, onClose, area }) {
  const { menuRole, user, hasPermission } = useApp()
  const { pathname, search } = useLocation()
  const path = pathname.replace(/\/$/, '') || '/'
  const params = new URLSearchParams(path === workspace ? search : '')
  const sample = demoEnabled && user?.source !== 'preview' && params.get('mode') === 'sample'
  const items = navigationItems(user, menuRole, sample, area)
  const tab = params.get('tab') || (params.has('plan') ? 'plan' : 'intro')
  const farming = items.find(item => item.to === workspace)
  const hasTab = key => farming?.children.some(item => item.tab === key)
  const fallback = hasTab('intro') ? 'intro' : 'assessment'
  const activeTab = tab === 'issues' || hasTab(tab) ? tab : tab === 'assessment' && hasTab('plan') ? 'plan' : fallback
  function selected(item) {
    if (item.tab) return path === workspace && item.tab === activeTab
    return item.to === path || (item.to === '/' && path === '/overview' && !items.some(entry => entry.to === '/overview'))
  }
  const status = new URLSearchParams(search).get('status')
  const nav = { user, hasPermission, params, sample, onClose, selected, area }
  const monitor = path === '/oversight' && items.find(item => item.to === '/oversight')
  const links = monitor ? [
    { ...monitor, label: '통합관제', search: '' },
    { ...monitor, label: '주의·이상 발전소', icon: CircleAlert, search: '?status=attention' },
    { ...monitor, label: '영농 확인 필요', icon: Sprout, search: '?status=farming' },
  ] : []
  return <>
    <aside id="primary-sidebar" className={`sidebar ${open ? 'open' : ''}`} aria-label="주 메뉴">
      <ul className="nav-list">
        {links.map(link => <MenuLink key={link.search} item={link}
          nav={{ ...nav, selected: () => link.search === (status ? '?status=' + status : '') }} />)}
        {items.map(item => {
          if (monitor === item) return null
          if (!item.children) return <MenuLink key={item.to || item.tab} item={item} nav={nav} />
          const current = item.children.some(selected) || (item.to === path && activeTab === 'intro')
          return <MenuGroup key={[user?.roleCode, item.id || item.to, current].join('-')} item={item} nav={nav} current={current} />
        })}
      </ul>
      <div className="sidebar-foot">K 에너지 솔루션<br />통합 관제 시스템 v1.0</div>
    </aside>
    <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
  </>
}
