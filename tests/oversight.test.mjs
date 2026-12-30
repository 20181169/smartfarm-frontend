import { checksum, approvalRecord } from './report-fixtures.cjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { plantCondition, loadQueues, loadPlantStatus, loadReportIndex, powerStatus } from '../src/lib/oversight.js'
import { setToken } from '../src/lib/api.js'

const plants = [{ id: 'a' }, { id: 'b' }]
const user = roleCode => ({
  source: 'api', userId: 'current', roleCode,
  permissions: ['vision:read', 'farming_activity:read', 'farming_activity:review', 'report:read', 'report:review', 'report:final_approve'],
})
const signal = () => new AbortController().signal
function mock(t, handler) {
  let token
  globalThis.localStorage = {
    setItem: (_, value) => { token = value },
    getItem: () => token,
    removeItem: () => { token = null },
  }
  setToken('fixture')
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'GET')
    return handler(new URL(url, 'https://example.invalid'))
  })
  t.after(() => { setToken(null); delete globalThis.localStorage })
}

test('queues use every plant and page, and limit report history requests to four at once', async t => {
  let active = 0, peak = 0
  mock(t, async url => {
    const plant_id = url.searchParams.get('plant_id')
    const skip = Number(url.searchParams.get('skip'))
    if (url.pathname.endsWith('/farming-activities')) {
      const total = plant_id === 'a' ? 101 : 1
      const items = Array.from({ length: Math.min(total - skip, 100) }, (_, i) => ({
        event_id: plant_id + (i + skip), plant_id, status: 'draft', updated_at: '2026-11-01T00:00:00Z', evidence_count: i + skip ? 1 : 0,
      }))
      return Response.json({ items, total })
    }
    if (url.pathname.endsWith('/archive')) {
      const total = plant_id === 'a' ? 101 : 1
      const items = Array.from({ length: Math.min(total - skip, 100) }, (_, i) => ({ report_id: plant_id + (i + skip), plant_id, checksum_sha256: checksum }))
      return Response.json({ items, total })
    }
    const report_id = url.pathname.split('/').at(-2)
    active++
    peak = Math.max(active, peak)
    await new Promise(resolve => setImmediate(resolve))
    active--
    const workflow_status = report_id === 'a100' ? 'pending_review'
      : report_id === 'a0' || report_id === 'b0' ? 'pending_final_approval' : 'approved'
    const review = workflow_status === 'pending_review' ? null : {
      ...approvalRecord(report_id, 'review', 'approved', '점검자', '2026-12-01'),
      reviewer_user_id: report_id === 'b0' ? 'current' : 'other',
    }
    return Response.json({ report_id, workflow_status, review, final: null })
  })
  const inspector = await loadQueues(plants, user('INSPECTOR'), signal())
  assert.equal(inspector.draft.length, 102)
  assert.equal(inspector.draft.filter(row => row.actionable).length, 100)
  assert.equal(inspector.pending_review.length, 1)
  assert.equal(inspector.pending_review[0].actionable, true)
  assert.equal(inspector.pending_final_approval.length, 2)
  assert.ok(inspector.pending_final_approval.every(row => !row.actionable))
  const admin = await loadQueues(plants, user('ADMINISTRATIVE_ADMIN'), signal())
  assert.equal(admin.pending_final_approval.filter(row => row.actionable).length, 1)
  assert.equal(admin.pending_review[0].actionable, false)
  assert.equal(peak, 4)
})

test('report archives retain scoped names, distinguish inaccessible histories and require a complete total', async t => {
  let missingTotal = false
  mock(t, url => {
    if (url.pathname.endsWith('/archive')) {
      const plant_id = url.searchParams.get('plant_id')
      const items = [{ plant_id, report_id: plant_id + '1', checksum_sha256: checksum }]
      return Response.json(missingTotal ? { items } : { items, total: 1 })
    }
    if (url.pathname.endsWith('/b1/approval')) return new Response(null, { status: 403 })
    return Response.json({ report_id: 'a1', workflow_status: 'pending_review', review: null, final: null })
  })
  const rows = await loadReportIndex([{ id: 'a', name: '가온' }, { id: 'b', name: '나래' }], signal())
  assert.deepEqual(rows.map(row => row.plantName), ['가온', '나래'])
  assert.equal(rows[0].history.workflow_status, 'pending_review')
  assert.equal(rows[1].history, null)
  missingTotal = true
  await assert.rejects(loadReportIndex(plants, signal()), { status: 502 })
})

test('incomplete, foreign and duplicate pages never produce a partial count', async t => {
  let failure = 'foreign'
  mock(t, url => {
    const plant_id = url.searchParams.get('plant_id')
    if (url.pathname.endsWith('/farming-activities')) return Response.json({ items: [], total: 0 })
    if (url.pathname.endsWith('/archive')) {
      if (failure === 'incomplete') return Response.json({ items: [], total: 1 })
      const id = failure === 'duplicate' ? 'same' : plant_id
      return Response.json({ items: [{ plant_id: failure === 'foreign' ? 'other' : plant_id, report_id: id }], total: 1 })
    }
    return new Response(null, { status: 403 })
  })
  for (failure of ['foreign', 'duplicate', 'incomplete', 'history']) {
    const data = await loadQueues(plants, user('INSPECTOR'), signal())
    assert.equal(data.failed, true)
    assert.equal(data.pending_review, null)
    assert.equal(data.pending_final_approval, null)
    assert.deepEqual(data.draft, [])
  }
})

test('read-only users cannot act and missing permissions do not issue requests', async t => {
  const calls = []
  mock(t, url => {
    calls.push(url.pathname)
    return Response.json({ items: [{ event_id: 'e', plant_id: 'a', status: 'draft', updated_at: '2026-11-01T00:00:00Z', evidence_count: 1 }], total: 1 })
  })
  const viewer = { ...user('VIEWER'), permissions: ['farming_activity:read'] }
  const data = await loadQueues([plants[0]], viewer, signal())
  assert.equal(data.draft[0].actionable, false)
  assert.equal(data.pending_review, null)
  assert.deepEqual(calls, ['/api/v1/farming-activities'])
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(loadQueues(plants, viewer, controller.signal), { name: 'AbortError' })
})

test('plant condition prioritizes confirmed faults over review needs and distinguishes missing data', () => {
  const row = {
    status: '계측 중', farming: { total: 3, fulfilled: 1 },
    summary: { assessment_counts: { not_fulfilled: 0, unable_to_determine: 0, unassessed_review_required: 0 } },
  }
  assert.equal(plantCondition(row, 0).level, 'normal')
  assert.equal(plantCondition(row, 1).level, 'warning')
  assert.equal(plantCondition({ ...row, status: '수집 장애' }, 1).level, 'error')
  assert.equal(plantCondition({ ...row, status: '수신 지연' }, 0).level, 'warning')
  assert.equal(plantCondition({ ...row, status: '조회 실패' }, 0).level, 'unknown')
  assert.equal(plantCondition(row, null).level, 'unknown')
  assert.equal(plantCondition({ ...row, farming: null }, 0).level, 'unknown')
  row.summary.assessment_counts.unassessed_review_required = 1
  assert.equal(plantCondition(row, 0).level, 'warning')
  row.summary.assessment_counts.not_fulfilled = 1
  assert.equal(plantCondition(row, 0).level, 'error')
})

test('actual zero output remains distinct from missing equipment, stale data and collection failure', async t => {
  const live = { inverters: [{ powerKw: 0, stale: false, noMeasurement: false }] }
  assert.equal(powerStatus({ devices: { inverters: 0 } }, null, false), '장비 미등록')
  assert.equal(powerStatus({}, { inverters: [] }, false), '계측 없음')
  assert.equal(powerStatus({ collector_health: { overall_status: 'DOWN' } }, live, false), '수집 장애')
  assert.equal(powerStatus({}, { inverters: [{ stale: true }] }, false), '수신 지연')
  assert.equal(powerStatus({}, live, true), '조회 실패')
  mock(t, url => {
    if (url.pathname.endsWith('overview')) return Response.json({ plant: { plant_id: 'a' }, devices: { inverters: 1 } })
    if (url.pathname.endsWith('assessment-summary')) return Response.json({ plant_id: 'a', total_plans: 4, assessment_counts: { fulfilled: 3 } })
    if (url.pathname.endsWith('inverter/latest')) return Response.json({ items: [{ device_id: 'd1', grid_power_kw: 0, grid_frequency_hz: 60 }] })
    return Response.json({ items: [] })
  })
  const account = { ...user('VIEWER'), permissions: ['dashboard:read', 'telemetry:read', 'farming_assessment:read'] }
  const [row] = await loadPlantStatus([plants[0]], account, signal())
  assert.equal(row.status, '계측 중')
  assert.equal(row.power, 0)
  assert.equal(row.daily, null)
  assert.deepEqual(row.farming, { fulfilled: 3, total: 4 })
})
