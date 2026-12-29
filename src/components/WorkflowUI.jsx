import PagedList from './PagedList'
import { useEffect, useRef, useState } from 'react'
import { workflowError, workflowStates, workflowTime } from '../lib/workflow'
import './Workflow.css'

// Callers provide stable query keys; aborted or older requests never replace a new selection.
export function useWorkflowQuery(load, keys, keepPrevious = false, { pollWhileVisible = false, pollIntervalMs = 5000 } = {}) {
  const [state, setState] = useState({ loading: true })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer, pending = false, previousData
    setState(previous => keepPrevious ? { data: previous.data, loading: true } : { loading: true })
    async function refresh() {
      if (pending || controller.signal.aborted) return
      clearTimeout(timer)
      pending = true
      try {
        const data = await load(controller.signal, previousData)
        if (!controller.signal.aborted) {
          previousData = data
          setState({ data })
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          const retain = keepPrevious && ![401, 403, 404].includes(e.status)
          setState(previous => ({ data: retain ? previous.data : undefined, error: workflowError(e) }))
        }
      } finally {
        pending = false
        if (pollWhileVisible && !controller.signal.aborted && !document.hidden) timer = setTimeout(refresh, pollIntervalMs)
      }
    }
    function visibilityChanged() {
      if (document.hidden) clearTimeout(timer)
      else refresh()
    }
    refresh()
    if (pollWhileVisible) document.addEventListener('visibilitychange', visibilityChanged)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...keys, version, pollWhileVisible, pollIntervalMs])
  return { ...state, reload: () => setVersion(v => v + 1) }
}
export function useWorkflowMutation() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const pending = useRef(false), alive = useRef(false)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  async function run(action, success) {
    if (pending.current) return
    pending.current = true; setBusy(true); setError(''); setNotice('')
    try { const result = await action(); if (alive.current) { setNotice('처리했습니다. 최신 결과를 다시 조회합니다.'); success?.(result) } }
    catch (e) { if (alive.current) setError(workflowError(e, true)) }
    finally { pending.current = false; if (alive.current) setBusy(false) }
  }
  return { busy, error, notice, run }
}
export function QueryStatus({ state }) {
  return state.loading ? <p role="status">불러오는 중입니다.</p> : state.error ? <div role="alert" className="workflow-error">{state.error} <button type="button" className="icon-btn" onClick={state.reload}>다시 조회</button></div> : null
}
export function MutationStatus({ state }) {
  return <>{state.error && <p role="alert" className="workflow-error">{state.error}</p>}{state.notice && <p role="status">{state.notice}</p>}</>
}
export function ReviewHistory({ items }) {
  return <section aria-label="검토 이력"><h4>검토 이력</h4>{items.length ? <PagedList items={items} label="검토 이력">{pageItems => <ol className="workflow-history">{pageItems.map(r => <li key={r.review_id}>
    <b>{workflowStates[r.previous_status] || r.previous_status} → {r.previous_status === 'confirmed' && r.new_status === 'cancelled' ? '승인 취소' : workflowStates[r.new_status] || r.new_status}</b>
    <p>{r.comment || '의견 없음'}</p><small>{workflowTime(r.reviewed_at)}{r.reviewer_name && ` · 검토자 ${r.reviewer_name}`}</small>
  </li>)}</ol>}</PagedList> : <p>검토 이력이 없습니다.</p>}</section>
}
