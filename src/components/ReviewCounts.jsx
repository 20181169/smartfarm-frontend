import { createContext, useContext, useEffect, useState } from 'react'
import { useApp } from '../context/useApp'
import { REVIEW_CHANGED } from '../lib/api'
import { loadQueues } from '../lib/oversight'
import { reportReviewStage } from '../lib/permissions'
import { useWorkflowQuery } from './WorkflowUI'

const ReviewCounts = createContext({})
export const useReviewCounts = () => useContext(ReviewCounts)

function useCount(scope, type, load) {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!scope) return
    const changed = event => { if (!event.detail || event.detail === type) setVersion(v => v + 1) }
    window.addEventListener(REVIEW_CHANGED, changed)
    return () => window.removeEventListener(REVIEW_CHANGED, changed)
  }, [scope, type])
  const result = useWorkflowQuery(async signal => scope ? { scope, value: await load(signal) } : null,
    [scope, version], true, { pollWhileVisible: !!scope, pollIntervalMs: 60000 })
  if (!scope) return null
  const current = result.data?.scope === scope
  return { data: current ? result.data.value : undefined, loading: result.loading || (!current && !result.error), error: result.error, reload: result.reload }
}

export function ReviewCountsProvider({ children }) {
  const { user, plant, plantId, hasPermission } = useApp()
  const stage = reportReviewStage(user)
  const active = plant?._backend && (stage || hasPermission('farming_activity:review'))
  const scope = active ? user.userId + '/' + plantId : null
  const records = useCount(scope && hasPermission('farming_activity:review') ? scope : null,
    'records', async signal => (await loadQueues([plant], user, signal, 'draft')).draft?.length)
  const reports = useCount(scope && stage ? scope : null, 'reports', async signal => {
    const queue = await loadQueues([plant], user, signal, 'pending_review')
    return queue[stage === 'review' ? 'pending_review' : 'pending_final_approval']?.length
  })
  return <ReviewCounts.Provider value={{ records, reports }}>{children}</ReviewCounts.Provider>
}
