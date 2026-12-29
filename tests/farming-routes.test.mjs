import test from 'node:test'
import assert from 'node:assert/strict'
import { farmingPath, workspaceDestination } from '../src/lib/farmingRoutes.js'

function destination(tab, search) {
  const url = new URL(workspaceDestination(tab, new URLSearchParams(search)), 'http://localhost')
  assert.equal(url.pathname, '/farming-workspace')
  return Object.fromEntries(url.searchParams)
}

test('old links keep record, plan and plant without allowing a switch to sample mode', () => {
  assert.deepEqual(destination('records', 'plant=x&plan=p&activity=a&mode=sample&create=1&view=write'), {
    tab: 'records', plant: 'x', plan: 'p', activity: 'a',
  })
  assert.deepEqual(destination('records', 'plant=x&plan=p'), { tab: 'records', plant: 'x', plan: 'p', scope: 'plan' })
  assert.deepEqual(destination('assessment', 'plant=x&plan=p&view=edit-plan'), { tab: 'assessment', plant: 'x', plan: 'p' })
})

test('new records require a plan, with an explicit unselected plan for photo links', () => {
  assert.deepEqual(destination('records', 'create=1&plant=z'), { tab: 'plan', plant: 'z' })
  assert.deepEqual(destination('records', 'create=1&evidence=x'), { tab: 'records', plan: '', view: 'write', attach: 'x' })
  assert.deepEqual(destination('records', 'create=1&plan=p&evidence=x'), { tab: 'records', plan: 'p', view: 'write', attach: 'x' })
})

test('archive review takes precedence over report period and keeps pagination', () => {
  assert.deepEqual(destination('reports', 'plant=x&from=2026-01-01&to=2026-02-01'), {
    tab: 'reports', plant: 'x', from: '2026-01-01', to: '2026-02-01', view: 'prepare',
  })
  assert.deepEqual(destination('reports', 'review=1&from=2026-01-01&offset=5'), { tab: 'reports', offset: '5' })
  assert.deepEqual(destination('reports', 'report=r&offset=10&to=2026-02-01'), { tab: 'reports', report: 'r', offset: '10' })
})

test('camera bookmarks keep the evidence and encode business identifiers', () => {
  assert.deepEqual(destination('gallery', 'plant=1&plan=x&evidence=photo%26id&view=analyze'), {
    tab: 'gallery', plant: '1', plan: 'x', evidence: 'photo&id',
  })
  assert.equal(farmingPath('gallery', { plant: null, evidence: 'a&b' }), '/farming-workspace?tab=gallery&evidence=a%26b')
})
