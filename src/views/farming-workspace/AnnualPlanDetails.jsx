import { useEffect, useState } from 'react'
import { Field, button } from './WorkspaceShared'

function readDetails(key) {
  try {
    const raw = localStorage.getItem(key)
    return { values: raw ? JSON.parse(raw) : null }
  } catch {
    return { error: '이 브라우저에 저장된 계획 정보를 읽을 수 없습니다.' }
  }
}

export default function AnnualPlanDetails({ annual, workspace: w }) {
  const key = `farming-annual-details-v1:${w.user.userId}:${w.plantId}:${annual.submission_id}`
  const [local, setLocal] = useState(() => readDetails(key))
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const refresh = event => { if (event.storageArea === localStorage && (event.key === key || event.key === null)) setLocal(readDetails(key)) }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [key])
  const values = local.values || annual
  const save = event => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const manpower = fields.get('manpower')
    const next = {
      available_manpower: manpower === '' ? null : Number(manpower),
      equipment: fields.get('equipment').trim(),
      description: fields.get('description').trim(),
    }
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setLocal({ values: next })
      setEditing(false)
      setError('')
    } catch {
      setError('브라우저에 저장하지 못했습니다. 저장 공간과 사이트 설정을 확인하세요.')
    }
  }
  return <section className="fw-annual-details" aria-label="연간계획 정보">
    <div className="fw-panel-head"><h3>연간계획 정보</h3>
      {!editing && w.user.userId && w.hasPermission('farming_plan:update') && <button className={button()} onClick={() => setEditing(true)}>계획 정보 수정</button>}
    </div>
    {local.error && <p role="alert">{local.error}</p>}
    {editing ? <form className="fw-form" onSubmit={save}>
      <p className="fw-muted">이 정보는 현재 계정과 브라우저에만 저장됩니다.</p>
      <div className="fw-form-row">
        <Field label="가용 인력"><input name="manpower" type="number" min="0" step="1" defaultValue={values.available_manpower ?? ''} /></Field>
        <Field label="사용 장비"><input name="equipment" maxLength={4000} defaultValue={values.equipment || ''} /></Field>
      </div>
      <Field label="계획 설명·재배구역"><textarea name="description" rows={3} maxLength={4000} defaultValue={values.description || ''} /></Field>
      {error && <p role="alert">{error}</p>}
      <div className="fw-actions"><button type="submit" className={button(true)}>브라우저에 저장</button><button type="button" className={button()} onClick={() => { setEditing(false); setError('') }}>취소</button></div>
    </form> : <>
      <p>인력 {values.available_manpower != null ? values.available_manpower + '명' : '미등록'} · 장비 {values.equipment || '미등록'}</p>
      {values.description && <p className="fw-prewrap">{values.description}</p>}
      {local.values && <small className="fw-muted">이 브라우저에 저장한 정보</small>}
    </>}
  </section>
}
