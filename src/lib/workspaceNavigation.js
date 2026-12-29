export const WORKSPACES = {
  farming: {
    label: '영농 관리',
    defaultPath: '/farming-workspace?tab=start',
    paths: ['/farming-workspace', '/my-compliance', '/plan-assessment', '/compliance-report',
      '/oversight', '/site-detail', '/anomalies', '/inspection', '/cctv', '/camera-settings', '/capture-policies'],
  },
  power: {
    label: '발전소 관리',
    defaultPath: '/',
    paths: ['/', '/equipment', '/calendar', '/report', '/overview', '/comparison', '/errors'],
  },
}

export function normalizePath(pathname) {
  return pathname.replace(/\/+$/, '') || '/'
}

export function workspaceForLocation(pathname, search = '') {
  const path = normalizePath(pathname)
  if (path === '/settings') {
    const selected = new URLSearchParams(search).get('workspace')
    return Object.hasOwn(WORKSPACES, selected) ? selected : 'power'
  }
  return Object.keys(WORKSPACES).find(key => WORKSPACES[key].paths.includes(path)) || 'power'
}

export function settingsDestination(workspace) {
  return '/settings?workspace=' + workspace
}

// Never restore a link to a different plant or a form whose local state was unmounted.
export function rememberWorkspacePage(pathname, search, plantId) {
  const path = normalizePath(pathname)
  if (path === '/settings' || ['/my-compliance', '/plan-assessment', '/compliance-report'].includes(path)) return null
  const workspace = workspaceForLocation(path)
  if (!WORKSPACES[workspace].paths.includes(path)) return null
  const params = new URLSearchParams(search)
  if (params.has('plant') && params.get('plant') !== plantId) return null
  if (path === '/farming-workspace') {
    if (params.get('tab') === 'start') return null
    const tab = params.get('tab') || (params.has('plan') || params.has('view') ? 'plan' : 'intro')
    const next = new URLSearchParams({ tab })
    if (params.get('mode') === 'sample') next.set('mode', 'sample')
    if (tab === 'intro' && params.get('view') === 'usage') next.set('view', 'usage')
    return path + '?' + next
  }
  return path
}

export function menuDestination(item) {
  return item.tab
    ? '/farming-workspace?tab=' + item.tab
    : item.to
}

export function workspaceDestination(workspace, items, remembered) {
  const links = items.flatMap(item => item.children || [item])
    .map(menuDestination).filter(path => path && path !== '/settings')
  const hasFarmingHome = items.some(item => item.to === '/farming-workspace')
  if (remembered) {
    const [path, search] = remembered.split('?')
    const params = new URLSearchParams(search)
    const destination = path === '/farming-workspace'
      ? path + '?tab=' + params.get('tab')
      : path
    if (links.includes(destination) || (destination === '/overview' && links.includes('/')) ||
        (destination === '/farming-workspace?tab=intro' && hasFarmingHome)) return remembered
  }
  if (workspace === 'farming' && hasFarmingHome) {
    return WORKSPACES.farming.defaultPath
  }
  return links[0] || settingsDestination(workspace)
}
