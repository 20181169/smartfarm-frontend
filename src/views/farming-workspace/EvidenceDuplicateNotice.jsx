import { useEffect, useRef, useState } from 'react'
import { apiReportEvidenceImage } from '../../lib/api'
import { findDuplicateEvidence } from '../../lib/farmingWorkspace'

export default function EvidenceDuplicateNotice({ ids }) {
  const originals = useRef(new Map())
  const [result, setResult] = useState(null)
  const selection = ids.join(',')
  useEffect(() => {
    const selected = selection ? selection.split(',') : []
    const cache = originals.current
    for (const id of cache.keys()) if (!selected.includes(id)) cache.delete(id)
    if (selected.length < 2) return
    const controller = new AbortController()
    const { signal } = controller
    async function check() {
      let unavailable = false
      for (const id of selected) {
        if (cache.has(id)) continue
        try {
          const blob = await apiReportEvidenceImage(id, 'source', signal)
          if (signal.aborted) return
          cache.set(id, blob)
        } catch {
          if (signal.aborted) return
          unavailable = true
        }
      }
      const groups = await findDuplicateEvidence(selected, cache, signal)
      if (!signal.aborted) setResult({ selection, groups, unavailable })
    }
    check().catch(() => {
      if (!signal.aborted) setResult({ selection, groups: [], unavailable: true })
    })
    return () => controller.abort()
  }, [selection])

  if (ids.length < 2) return null
  if (result?.selection !== selection) return <p className="fw-muted" role="status">선택한 사진의 원본을 비교하고 있습니다.</p>
  return <>
    {result.groups.map(positions => <p className="fw-notice" role="status" key={positions[0]}>
      사진 {positions.join('·')}번은 원본이 같습니다. 서로 다른 작업 장면이 필요한지 확인해 주세요.
    </p>)}
    {result.unavailable && <p className="fw-muted">일부 원본 사진의 중복 여부를 확인하지 못했습니다.</p>}
  </>
}
