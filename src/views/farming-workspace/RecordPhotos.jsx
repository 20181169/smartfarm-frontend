import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Images, X } from 'lucide-react'
import { STATUS, EvidencePhoto, dateTime, button } from './WorkspaceShared'

export default function RecordPhotos({ photos, onDetail }) {
  const dialog = useRef(null)
  const [selected, setSelected] = useState(null)
  if (!photos.length) return <span className="fw-muted">첨부 사진 없음</span>
  const index = Math.max(0, photos.findIndex(photo => photo.analysis_id === selected))
  const photo = photos[index]
  function step(offset) {
    const next = photos[index + offset]
    if (next) {
      dialog.current.focus()
      setSelected(next.analysis_id)
    }
  }
  return <>
    <button type="button" className={button()} aria-haspopup="dialog" onClick={() => {
      setSelected(photos[0].analysis_id)
      dialog.current.showModal()
    }}><Images size={16} aria-hidden="true" />첨부 사진 보기 ({photos.length}장)</button>
    <dialog tabIndex={-1} ref={dialog} className="fw-photo-viewer" aria-label="첨부 사진 보기" onClose={() => setSelected(null)}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          step(e.key === 'ArrowLeft' ? -1 : 1)
        }
      }}>
      {selected !== null && <>
        <header><h3>첨부 사진</h3><button type="button" className={button()} onClick={() => dialog.current.close()}><X size={16} aria-hidden="true" />닫기</button></header>
        <div className="fw-photo-stage"><EvidencePhoto key={photo.analysis_id} id={photo.analysis_id} type="source" /></div>
        <footer>
          <div aria-live="polite"><strong>사진 {index + 1} / {photos.length}</strong> · {STATUS[photo.vision_status] || photo.vision_status}<small>{dateTime(photo.evidence_at)}</small></div>
          <div className="fw-actions">
            {photos.length > 1 && <>
              <button type="button" className={button()} aria-label="이전 사진" disabled={!index} onClick={() => step(-1)}><ChevronLeft size={16} /></button>
              <button type="button" className={button()} aria-label="다음 사진" disabled={index === photos.length - 1} onClick={() => step(1)}><ChevronRight size={16} /></button>
            </>}
            {onDetail && <button type="button" className={button()} onClick={() => { dialog.current.close(); onDetail(photo.analysis_id) }}>사진 상세</button>}
          </div>
        </footer>
      </>}
    </dialog>
  </>
}
