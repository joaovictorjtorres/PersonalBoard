import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Minus } from 'lucide-react'
import { clampPosition, defaultWindowPosition, readWindowPrefs, writeWindowPrefs, type WindowPrefs } from './windowPrefs'

/** O cabeçalho fica sempre alcançável na tela. */
const HEADER_HEIGHT = 40
/** A partir deste deslocamento (px) o gesto no cabeçalho é arrasto, não clique. */
const DRAG_THRESHOLD = 4

interface Gesture {
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  moved: boolean
}

export interface FloatingWindowProps {
  /** aria-label da janela. */
  label: string
  /** Conteúdo do cabeçalho quando aberta. */
  title: ReactNode
  /** Conteúdo do cabeçalho quando minimizada (padrão: o mesmo título). */
  minimizedTitle?: ReactNode
  /** Chave do localStorage com posição e minimizado. */
  prefsKey: string
  width: number
  /** Botões extras na faixa, depois de Minimizar (ex.: Fechar). */
  headerActions?: ReactNode
  className?: string
  /** Onde abre quando ainda não há posição guardada (padrão: centro). Lida uma vez ao abrir; null = centro. */
  defaultPosition?: () => { x: number; y: number } | null
  /** Com false não há botão Minimizar e um minimizado guardado é ignorado (padrão: true). */
  minimizable?: boolean
  children: ReactNode
}

/** Janela arrastável pela faixa, minimizável, com posição guardada por pessoa. */
export function FloatingWindow({
  label,
  title,
  minimizedTitle,
  prefsKey,
  width,
  headerActions,
  className,
  defaultPosition,
  minimizable = true,
  children,
}: FloatingWindowProps) {
  const [prefs, setPrefs] = useState<WindowPrefs>(() => readWindowPrefs(prefsKey))
  const [initial] = useState(() => defaultPosition?.() ?? null)
  const gesture = useRef<Gesture | null>(null)

  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const stored = prefs.x !== null && prefs.y !== null ? { x: prefs.x, y: prefs.y } : initial ?? defaultWindowPosition(viewport.width, width)
  const pos = clampPosition(stored, { width: Math.min(width, viewport.width), height: HEADER_HEIGHT }, viewport)

  const save = (next: WindowPrefs) => {
    setPrefs(next)
    writeWindowPrefs(prefsKey, next)
  }

  const header = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
      gesture.current = { startX: e.clientX, startY: e.clientY, offsetX: e.clientX - pos.x, offsetY: e.clientY - pos.y, moved: false }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const g = gesture.current
      if (!g) return
      if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < DRAG_THRESHOLD) return
      g.moved = true
      setPrefs((p) => ({ ...p, x: e.clientX - g.offsetX, y: e.clientY - g.offsetY }))
    },
    onPointerUp() {
      const g = gesture.current
      gesture.current = null
      if (!g) return
      if (g.moved) save({ ...prefs, x: pos.x, y: pos.y })
      else if (prefs.minimized) save({ ...prefs, minimized: false }) // clique na faixa reabre
    },
    onPointerCancel() {
      gesture.current = null
    },
  }

  const style = { left: pos.x, top: pos.y }
  const extra = className ? ` ${className}` : ''

  if (minimizable && prefs.minimized) {
    return (
      <section className={`panel turns-window minimized${extra}`} aria-label={label} style={style}>
        <header
          className="turns-header"
          role="button"
          tabIndex={0}
          title="Clique para abrir; arraste para mover"
          {...header}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            save({ ...prefs, minimized: false })
          }}
        >
          {minimizedTitle ?? title}
        </header>
      </section>
    )
  }

  return (
    <section className={`panel turns-window${extra}`} aria-label={label} style={style}>
      <header className="turns-header" title="Arraste para mover" {...header}>
        {title}
        <span className="turns-header-actions">
          {minimizable && (
            <button
              type="button"
              className="icon-button"
              aria-label="Minimizar"
              title="Minimizar"
              onClick={() => save({ ...prefs, minimized: true })}
            >
              <Minus size={16} aria-hidden />
            </button>
          )}
          {headerActions}
        </span>
      </header>
      {children}
    </section>
  )
}
