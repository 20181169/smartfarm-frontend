export const reportFilters = [
  ['all', '전체'], ['pending', '검토 대기'], ['approved', '승인 완료'], ['rejected', '반려'],
]

// The archive endpoint does not include decisions. Read only a few approval
// histories at a time. Never count a failed lookup as an unsigned report.
export async function collectReportReviews(reports, loadApproval, signal, reviewed, listOpen) {
  const counts = { all: reports.length, pending: 0, approved: 0, rejected: 0, unknown: 0 }
  const rows = []
  for (let index = 0; index < reports.length; index += 4) {
    signal.throwIfAborted()
    const batch = await Promise.all(reports.slice(index, index + 4).map(async report => {
      const id = report.report_id
      // A changed signature can change a decision, but never makes a PDF unsigned.
      if (!listOpen && reviewed.has(id)) return null
      let status = 'unknown', latest = null
      try {
        const data = await loadApproval(id, signal)
        if (data?.latest === null) status = 'pending'
        else if (['approved', 'rejected'].includes(data?.latest?.decision)) {
          latest = data.latest
          status = latest.decision
          reviewed.add(id)
        }
      } catch (error) {
        if (signal.aborted || error.name === 'AbortError' || [401, 403].includes(error.status)) throw error
      }
      counts[status]++
      return { report, status, latest }
    }))
    if (listOpen) rows.push(...batch)
  }
  return { counts, rows }
}

export function reportPage(rows, filter, page, pageSize) {
  const visible = filter === 'all' ? rows : rows.filter(row => row.status === filter)
  const last = Math.max(1, Math.ceil(visible.length / pageSize))
  const current = Math.min(page, last)
  const start = (current - 1) * pageSize
  return { items: visible.slice(start, start + pageSize), total: visible.length, current }
}
