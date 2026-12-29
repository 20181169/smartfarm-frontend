// Old bookmarks keep their business identifiers. Sample mode and arbitrary
// views must never be inherited from a server workflow URL.
export function farmingPath(tab, values = {}) {
  const params = new URLSearchParams({ tab })
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, value)
  }
  return '/farming-workspace?' + params
}

export function workspaceDestination(tab, params) {
  const get = key => params.get(key)
  const context = { plant: get('plant'), plan: get('plan') }
  if (get('queue') && ['records', 'reports'].includes(tab)) return farmingPath(tab, { queue: get('queue') })
  if (tab === 'records') {
    if (get('activity')) return farmingPath(tab, { ...context, activity: get('activity') })
    if (get('create') === '1') {
      if (!context.plan && !get('evidence')) return farmingPath('plan', { plant: context.plant })
      const target = farmingPath(tab, { ...context, view: 'write', attach: get('evidence') })
      return context.plan ? target : target + '&plan='
    }
    return farmingPath(tab, { ...context, scope: context.plan && 'plan' })
  }
  if (tab === 'reports') {
    const period = !get('report') && get('review') !== '1' && (get('from') || get('to'))
    return farmingPath(tab, { ...context, report: get('report'), offset: get('offset'),
      ...(period && { view: 'prepare', from: get('from'), to: get('to') }) })
  }
  if (tab === 'gallery') return farmingPath(tab, { ...context, evidence: get('evidence') })
  return farmingPath(tab, context)
}
