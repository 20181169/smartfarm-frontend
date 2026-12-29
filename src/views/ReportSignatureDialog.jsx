import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { QueryStatus, useWorkflowQuery } from '../components/WorkflowUI'
import { apiReportSignature, apiUpdateReportSignature } from '../lib/api'
import { archivedReportTitle, workflowError } from '../lib/workflow'
import SignatureCanvas from './SignatureCanvas'

export default function ReportSignatureDialog({ report, stage, busy, onConfirm, onClose, checkReport }) {
  const dialog = useRef(null)
  const pending = useRef(null)
  const [editing, setEditing] = useState(false)
  const [png, setPng] = useState(null)
  const [consent, setConsent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [recheck, setRecheck] = useState(false)
  const signature = useWorkflowQuery(async signal => {
    if (!recheck) return apiReportSignature(signal)
    const [profile] = await Promise.all([apiReportSignature(signal), checkReport(signal)])
    return profile
  }, [recheck])
  const profile = signature.data
  const saved = profile?.has_signature
  const locked = saving || busy
  const title = stage === 'review' ? '1차 검토 승인 서명' : '최종 승인 서명'

  useEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => {
      pending.current?.abort()
      if (modal.open) modal.close()
    }
  }, [])

  function changeDrawing(value) {
    setPng(value)
    setConsent(false)
  }

  function switchEditor(next) {
    setEditing(next)
    changeDrawing(null)
    setError('')
    setNotice('')
  }

  async function replaceSignature() {
    if (!saved || !editing || !png || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setSaving(true)
    setError('')
    try {
      await apiUpdateReportSignature(png, profile.signature_sha256, controller.signal)
      if (controller.signal.aborted) return
      switchEditor(false)
      setNotice('서명을 교체했습니다. 다시 조회한 서명을 확인하고 동의해 주세요.')
      signature.reload()
    } catch (err) {
      if (controller.signal.aborted) return
      if (err.status === 409 || err.status === 0 || err.status >= 500) {
        switchEditor(false)
        setError(err.status === 409 ? '저장된 서명이 변경되었습니다. 최신 서명을 다시 확인해 주세요.'
          : '저장 결과를 확인할 수 없습니다. 최신 서명과 보고서 상태를 다시 확인해 주세요.')
        if (recheck) signature.reload()
        else setRecheck(true)
      } else if (err.status === 403 || err.status === 404) {
        switchEditor(false)
        setError(workflowError(err))
        signature.reload()
      } else {
        setError(workflowError(err))
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setSaving(false)
      }
    }
  }

  return <dialog ref={dialog} className="modal report-signature-dialog" aria-label={title}
    onCancel={event => { if (locked) event.preventDefault() }} onClose={event => { if (!event.currentTarget.open) onClose() }}>
    <div className="modal-header">
      <h3>{title}</h3>
      <button type="button" className="modal-close" aria-label="서명 닫기" disabled={locked}
        onClick={() => dialog.current.close()}><X /></button>
    </div>
    <p className="text-muted">{archivedReportTitle(report)} · {report.period}</p>
    <QueryStatus state={signature} />
    {error && <p className="workflow-error" role="alert">{error}</p>}
    {profile && <>
      {notice && <p role="status">{notice}</p>}
      {saved && !editing ? <>
        <p>이 계정에 저장된 서명입니다.</p>
        <img src={profile.signature_data_url} alt="저장된 서명" />
        <button className="icon-btn" type="button" disabled={locked} onClick={() => switchEditor(true)}>다시 서명하기</button>
      </> : <>
        <p>{editing ? '새 서명을 입력하면 앞으로 사용할 저장 서명이 바뀝니다.' : '아래 영역에 직접 서명해 주세요. 최초 승인 시 서명이 저장됩니다.'}</p>
        <SignatureCanvas disabled={locked} onChange={changeDrawing} />
      </>}
      {editing ? <div className="workflow-actions">
        <button className="icon-btn" type="button" disabled={saving} onClick={() => switchEditor(false)}>교체 취소</button>
        <button className="btn-primary" type="button" disabled={saving || !png} onClick={replaceSignature}>
          {saving ? '저장 중…' : '저장 서명 교체'}
        </button>
      </div> : <>
        <label className="check">
          <input type="checkbox" checked={consent} disabled={locked || (!saved && !png)}
            onChange={event => setConsent(event.target.checked)} />
          이 서명을 적용해 {stage === 'review' ? '1차 검토를 승인' : '최종 승인'}하는 데 동의합니다.
        </label>
        <div className="workflow-actions">
          <button type="button" className="btn-primary" disabled={locked || !consent || (!saved && !png)}
            onClick={() => onConfirm(saved ? { confirmed: consent, digest: profile.signature_sha256 } : { confirmed: consent, png })}>
            {busy ? '처리 중…' : stage === 'review' ? '승인 확정' : '최종 승인 확정'}
          </button>
        </div>
      </>}
    </>}
  </dialog>
}
