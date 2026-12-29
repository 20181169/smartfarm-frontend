import test from 'node:test'
import assert from 'node:assert/strict'
import { collectReportReviews, reportPage } from '../src/lib/reportArchive.js'
import { workflowClock } from '../src/lib/workflow.js'

const reports = Array.from({ length: 106 }, (_, i) => ({ report_id: String(i + 1) }))
const signal = new AbortController().signal

test('filtering precedes pagination, keeps archive order and limits outstanding requests', async () => {
  let inFlight = 0, peak = 0
  const data = await collectReportReviews(reports, async id => {
    peak = Math.max(peak, ++inFlight)
    await Promise.resolve()
    inFlight--
    return { latest: Number(id) > 100 ? null : { decision: 'approved' } }
  }, signal, new Set(), true)
  assert.deepEqual(data.counts, { all: 106, pending: 6, approved: 100, rejected: 0, unknown: 0 })
  assert.ok(peak <= 4)
  const page = reportPage(data.rows, 'pending', 20, 5)
  assert.equal(page.current, 2)
  assert.deepEqual(page.items.map(row => row.report.report_id), ['106'])
  assert.deepEqual(reportPage(data.rows, 'rejected', 3, 5), { current: 1, total: 0, items: [] })
})

test('unavailable or invalid decisions stay out of pending counts and remain in the full list', async () => {
  const data = await collectReportReviews(reports.slice(0, 4), async id => {
    if (id === '1') throw new Error('unavailable')
    if (id === '2') return {}
    return { latest: id === '3' ? null : { decision: 'rejected' } }
  }, signal, new Set(), true)
  assert.deepEqual(data.counts, { all: 4, pending: 1, approved: 0, rejected: 1, unknown: 2 })
  assert.equal(reportPage(data.rows, 'all', 1, 5).items.length, 4)
})

test('signed IDs may be skipped for counts, but opening the archive checks the latest decision', async () => {
  const reviewed = new Set(['1'])
  const calls = []
  const lookup = async id => { calls.push(id); return { latest: id === '1' ? { decision: 'rejected' } : null } }
  const result = await collectReportReviews(reports.slice(0, 2), lookup, signal, reviewed, false)
  assert.equal(result.counts.pending, 1)
  assert.deepEqual(calls, ['2'])
  const archive = await collectReportReviews(reports.slice(0, 2), lookup, signal, reviewed, true)
  assert.equal(archive.rows[0].status, 'rejected')
  assert.deepEqual(calls, ['2', '1', '2'])
})

test('changing plant or page aborts in-flight work', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(collectReportReviews(reports, async () => assert.fail('aborted'), controller.signal, new Set(), true), { name: 'AbortError' })
})

test('report timestamps use Korean local time, including timestamps without a zone', () => {
  assert.equal(workflowClock('2026-12-16T02:21:33Z'), '11:21')
  assert.equal(workflowClock('2026-12-16T02:21:33'), '11:21')
  assert.equal(workflowClock('2026-12-16T15:01:33Z'), '00:01')
  assert.equal(workflowClock(null), '')
})
