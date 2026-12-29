import test from 'node:test'
import assert from 'node:assert/strict'
import { WORKSPACES, workspaceForLocation, rememberWorkspacePage, workspaceDestination } from '../src/lib/workspaceNavigation.js'
import { navigationItems } from '../src/components/layout/navConfig.js'

const operator = { source: 'api', roleCode: 'PLANT_OPERATOR', permissions: [
  'plant:read', 'farming_plan:read', 'farming_activity:read', 'vision:read', 'vision:run', 'report:read',
] }
const items = (workspace, user = operator, role = 'owner', sample = false) => navigationItems(user, role, sample, workspace)
const links = entries => entries.flatMap(item => item.children || [item])
const labels = entries => links(entries).map(item => item.label)

test('all registered workspace routes and shared settings determine the active workspace', () => {
  for (const [key, workspace] of Object.entries(WORKSPACES)) {
    for (const path of workspace.paths) assert.equal(workspaceForLocation(path + (path === '/' ? '' : '/')), key)
  }
  assert.equal(workspaceForLocation('/settings', '?workspace=farming'), 'farming')
  assert.equal(workspaceForLocation('/settings', '?workspace=power'), 'power')
  assert.equal(workspaceForLocation('/settings', '?workspace=invalid'), 'power')
})

test('operator menus are separated and preserve camera permissions', () => {
  assert.deepEqual(labels(items('farming')), ['이용 안내', '영농계획', '수행 기록', '사진 보관함', '영농이행 보고서', '현장 메모', 'CCTV · AI 분석', '설정'])
  assert.deepEqual(labels(items('power')), ['현재 상태', '설비 현황', '발전 달력', '발전 보고서', '발전소 비교', '오류 내역', '설정'])
  const limited = { ...operator, permissions: ['plant:read'] }
  assert.deepEqual(labels(items('farming', limited)), ['이용 안내', '현장 메모', '설정'])
})

test('inspector workflow preserves review restrictions and counts', () => {
  const inspector = { ...operator, roleCode: 'INSPECTOR', permissions: [...operator.permissions, 'farming_activity:review', 'report:review', 'farming_assessment:read'] }
  const farming = items('farming', inspector, 'official')
  assert.ok(links(farming).some(item => item.count === 'records'))
  assert.ok(links(farming).some(item => item.count === 'reports'))
  assert.ok(links(farming).some(item => item.tab === 'assessment'))
  assert.ok(!links(farming).some(item => item.to === '/cctv'))
  assert.deepEqual(labels(items('power', inspector, 'official')), ['발전 현황', '발전소 비교', '설정'])
})

test('remember only safe page destinations and reject a different plant', () => {
  assert.equal(rememberWorkspacePage('/farming-workspace', '?tab=records&view=write&plan=plan1&plant=p1', 'p1'), '/farming-workspace?tab=records')
  assert.equal(rememberWorkspacePage('/farming-workspace', '?tab=records&plant=p2', 'p1'), null)
  assert.equal(rememberWorkspacePage('/farming-workspace', '?tab=intro&mode=sample', 'p1'), '/farming-workspace?tab=intro&mode=sample')
  assert.equal(rememberWorkspacePage('/camera-settings', '?plant=p1&camera=c1', 'p1'), '/camera-settings')
  assert.equal(rememberWorkspacePage('/settings', '?workspace=power', 'p1'), null)
})

test('resume permitted pages and use defaults if access is unavailable', () => {
  assert.equal(workspaceDestination('farming', items('farming'), null), '/farming-workspace?tab=start')
  assert.equal(workspaceDestination('power', items('power'), '/equipment'), '/equipment')
  assert.equal(workspaceDestination('farming', items('farming'), '/farming-workspace?tab=records'), '/farming-workspace?tab=records')
  assert.equal(workspaceDestination('farming', items('farming'), '/camera-settings'), '/farming-workspace?tab=start')
  assert.equal(workspaceDestination('power', items('power', { ...operator, permissions: [] }), '/equipment'), '/settings?workspace=power')
})