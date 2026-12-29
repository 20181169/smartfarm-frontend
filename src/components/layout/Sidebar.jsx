import { demoEnabled } from '../../lib/demoMode'
import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { navigationItems } from './navConfig'
import { useApp } from '../../context/useApp'

function FarmingMenu({ item, current, search, onClose }) {
  const { user, hasPermission } = useApp()
  const [expanded, setExpanded] = useState(current)
  const params = new URLSearchParams(current ? search : '')
  const tab = params.get('tab')
  const active = item.children.find(child => child.tab === tab)?.tab ?? 'intro'
  const sample = demoEnabled && params.get('mode') === 'sample'
  const Icon = item.icon
  return <li>
    <button type="button" className="nav-link nav-group-toggle" onClick={() => setExpanded(!expanded)}
      aria-expanded={expanded} aria-controls="farming-menu">
      <Icon /><span>{item.label}</span><ChevronDown className="nav-chevron" aria-hidden="true" />
    </button>
    <ul id="farming-menu" className="nav-children" hidden={!expanded}>
      {item.children.filter(child => !child.permission || user?.source !== 'api' || sample || hasPermission(child.permission)).map(child => {
        const next = new URLSearchParams({ tab: child.tab })
        if (sample) next.set('mode', 'sample')
        if (sample || user?.source !== 'api') {
          for (const key of ['phase', 'category']) {
            if (params.has(key)) next.set(key, params.get(key))
          }
        }
        if (params.has('plan')) next.set('plan', params.get('plan'))
        const selected = current && active === child.tab
        const ChildIcon = child.icon
        return <li key={child.tab}><Link to={{ pathname: item.to, search: next.toString() }} onClick={onClose}
          className={selected ? 'nav-link active' : 'nav-link'} aria-current={selected ? 'page' : undefined}>
          <ChildIcon /><span>{child.label}</span>
        </Link></li>
      })}
    </ul>
  </li>
}

export default function Sidebar({ open, onClose }) {
  const { menuRole, user } = useApp()
  const { pathname, search: locationSearch } = useLocation()
  // 현재 역할(시스템 관리자 / 지자체 감독관 / 발전사업자)의 메뉴
  const items = navigationItems(user, menuRole)
  return (
    <>
      <aside id="primary-sidebar" className={`sidebar ${open ? 'open' : ''}`}>
        <ul className="nav-list">
          {items.map(item => {
            const { to, search, label, icon: Icon, end } = item
            if (item.children) {
              const current = pathname.replace(/\/$/, '') === to
              return <FarmingMenu key={to + current} item={item} current={current} search={locationSearch} onClose={onClose} />
            }
            return (
              <li key={to}>
                <NavLink
                  to={search ? { pathname: to, search } : to}
                  end={end}
                  className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                  onClick={onClose}
                >
                  <Icon strokeWidth={2} />
                  <span>{label}</span>
                </NavLink>
              </li>
            )
          })}
        </ul>
        <div className="sidebar-foot">
          K 에너지 솔루션<br />
          통합 관제 시스템 v1.0
        </div>
      </aside>
      <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
    </>
  )
}
