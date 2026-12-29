import { useEffect, useRef } from 'react'

export default function SignatureCanvas({ onChange, disabled }) {
  const canvas = useRef(null)
  const pointer = useRef(null)

  useEffect(() => {
    const surface = canvas.current
    const context = surface.getContext('2d')
    context.lineWidth = 4
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = '#20352b'
    return () => {
      pointer.current = null
      context.clearRect(0, 0, surface.width, surface.height)
    }
  }, [])

  function point(event) {
    const surface = canvas.current
    const bounds = surface.getBoundingClientRect()
    return [
      (event.clientX - bounds.left) * surface.width / bounds.width,
      (event.clientY - bounds.top) * surface.height / bounds.height,
    ]
  }

  function start(event) {
    if (disabled || event.button !== 0 || pointer.current !== null) return
    pointer.current = event.pointerId
    canvas.current.setPointerCapture(event.pointerId)
    const context = canvas.current.getContext('2d')
    context.beginPath()
    context.moveTo(...point(event))
    onChange(null)
  }

  function draw(event) {
    if (disabled || event.pointerId !== pointer.current) return
    const context = canvas.current.getContext('2d')
    context.lineTo(...point(event))
    context.stroke()
  }

  function finish(event) {
    if (event.pointerId !== pointer.current) return
    pointer.current = null
    const surface = canvas.current
    const pixels = surface.getContext('2d').getImageData(0, 0, surface.width, surface.height).data
    const hasInk = pixels.some((value, index) => index % 4 === 3 && value > 0)
    onChange(hasInk ? surface.toDataURL('image/png') : null)
  }

  function clear() {
    pointer.current = null
    const surface = canvas.current
    surface.getContext('2d').clearRect(0, 0, surface.width, surface.height)
    onChange(null)
  }

  return <div className="signature-pad">
    <canvas ref={canvas} width={640} height={240} aria-label="서명 입력 영역"
      onPointerDown={start} onPointerMove={draw} onPointerUp={finish}
      onPointerCancel={event => { if (event.pointerId === pointer.current) clear() }} onLostPointerCapture={finish} />
    <button type="button" className="icon-btn" disabled={disabled} onClick={clear}>서명 지우기</button>
  </div>
}
