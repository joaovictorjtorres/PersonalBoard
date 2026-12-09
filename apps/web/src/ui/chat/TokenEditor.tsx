import { useEffect, useRef, useState } from 'react'
import { TOKEN_FRAME_MAX, type TokenFrame } from '@mesa/shared'
import { OverlayPortal } from '../OverlayPortal'
import { TOKEN_SIZE, drawToken, renderToken, type TokenCrop } from '../../lib/tokenImage'

const PREVIEW = 192
const ZOOM_MAX = 5
type Img = ImageBitmap

/** Enquadra a imagem no círculo (arrastar = posição, roda/barra = zoom) e escolhe a moldura. */
export function TokenEditor({
  file,
  initialFrame,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  file: Blob
  initialFrame: TokenFrame
  submitLabel: string
  onSubmit: (png: Blob, frame: TokenFrame) => Promise<boolean>
  onCancel: () => void
}) {
  const [img, setImg] = useState<Img | null>(null)
  const [failed, setFailed] = useState(false)
  const [crop, setCrop] = useState<TokenCrop>({ zoom: 1, offset: { x: 0, y: 0 } })
  const [frame, setFrame] = useState<TokenFrame>(initialFrame)
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    let alive = true
    createImageBitmap(file).then(
      (b) => (alive ? setImg(b) : b.close()),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [file])

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx && img) drawToken(ctx, img, crop, frame, PREVIEW)
  }, [img, crop, frame])

  const setZoom = (zoom: number) => setCrop((c) => ({ ...c, zoom: Math.min(ZOOM_MAX, Math.max(1, zoom)) }))
  const submit = async () => {
    if (!img || busy) return
    setBusy(true)
    const ok = await onSubmit(await renderToken(img, crop, frame), frame).catch(() => false)
    setBusy(false)
    if (ok) onCancel()
  }

  return (
    <OverlayPortal>
      <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
        <div
          className="modal token-editor"
          role="dialog"
          aria-label="Editor de token"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              onCancel()
            }
          }}
        >
          {failed ? (
            <p>Não foi possível abrir a imagem.</p>
          ) : (
            <canvas
              ref={canvasRef}
              width={PREVIEW}
              height={PREVIEW}
              className="token-preview"
              aria-label="Prévia do token (arraste para posicionar, role para zoom)"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { x: e.clientX, y: e.clientY }
              }}
              onPointerMove={(e) => {
                const from = drag.current
                if (!from) return
                const k = TOKEN_SIZE / PREVIEW
                drag.current = { x: e.clientX, y: e.clientY }
                setCrop((c) => ({ ...c, offset: { x: c.offset.x + (e.clientX - from.x) * k, y: c.offset.y + (e.clientY - from.y) * k } }))
              }}
              onPointerUp={() => (drag.current = null)}
              onWheel={(e) => setZoom(crop.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
            />
          )}
          <label className="field">
            Zoom
            <input type="range" aria-label="Zoom" min={1} max={ZOOM_MAX} step={0.05} value={crop.zoom} onChange={(e) => setZoom(Number(e.target.value))} />
          </label>
          <label className="field">
            Cor da moldura
            <input type="color" aria-label="Cor da moldura" value={frame.color} onChange={(e) => setFrame((f) => ({ ...f, color: e.target.value }))} />
          </label>
          <label className="field">
            Grossura da moldura ({frame.width}px)
            <input
              type="range"
              aria-label="Grossura da moldura"
              min={0}
              max={TOKEN_FRAME_MAX}
              step={1}
              value={frame.width}
              onChange={(e) => setFrame((f) => ({ ...f, width: Number(e.target.value) }))}
            />
          </label>
          <div className="modal-actions">
            <button onClick={onCancel}>Cancelar</button>
            <button className="primary" disabled={!img || busy} onClick={() => void submit()}>
              {submitLabel}
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  )
}
