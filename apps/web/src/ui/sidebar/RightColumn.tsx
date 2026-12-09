import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTable, useTableActions } from '../../store/context'
import { ChatPanel } from '../chat/ChatPanel'
import { LayersPanel } from '../LayersPanel'
import { MembersPanel } from '../MembersPanel'
import {
  PANEL_IDS,
  PANEL_MIN_HEIGHTS,
  clampWidth,
  readSidebarPrefs,
  resizePair,
  writeSidebarPrefs,
  type PanelId,
  type SidebarPrefs,
} from './sidebarPrefs'

const TITLES: Record<PanelId, string> = { members: 'Na mesa', chat: 'Chat', layers: 'Camadas' }

/** Coluna da direita: painéis dividem a altura (não se sobrepõem), com minimizar, divisórias e largura ajustável. */
export function RightColumn({ tableId }: { tableId: string }) {
  const [prefs, setPrefs] = useState<SidebarPrefs>(() => readSidebarPrefs(tableId))
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth)
  const chatOpen = useTable((s) => s.chatOpen)
  const actions = useTableActions()
  const slots = useRef<Partial<Record<PanelId, HTMLDivElement | null>>>({})
  const latest = useRef(prefs)
  latest.current = prefs

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const save = (next: SidebarPrefs) => {
    setPrefs(next)
    writeSidebarPrefs(tableId, next)
  }

  const isOpen = (id: PanelId) => (id === 'chat' ? chatOpen : !prefs.minimized[id])
  const toggle = (id: PanelId) => {
    if (id === 'chat') actions.setChatOpen(!chatOpen)
    else save({ ...prefs, minimized: { ...prefs.minimized, [id]: !prefs.minimized[id] } })
  }

  /** Arraste com captura do ponteiro; `onMove` recebe o deslocamento desde o início. Salva ao soltar. */
  const drag = (e: ReactPointerEvent<HTMLDivElement>, onMove: (dx: number, dy: number) => void) => {
    e.preventDefault()
    const el = e.currentTarget
    const { clientX: x0, clientY: y0, pointerId } = e
    el.setPointerCapture(pointerId)
    const move = (ev: PointerEvent) => onMove(ev.clientX - x0, ev.clientY - y0)
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      writeSidebarPrefs(tableId, latest.current)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const width = clampWidth(prefs.width, viewportWidth)
  const startWidth = (e: ReactPointerEvent<HTMLDivElement>) =>
    drag(e, (dx) => setPrefs((p) => ({ ...p, width: clampWidth(width - dx, window.innerWidth) })))

  const open = PANEL_IDS.filter(isOpen)
  const startSplit = (e: ReactPointerEvent<HTMLDivElement>, a: PanelId, b: PanelId) => {
    const start = prefs.weights
    const px = open.reduce((sum, id) => sum + (slots.current[id]?.getBoundingClientRect().height ?? 0), 0)
    const weight = open.reduce((sum, id) => sum + start[id], 0)
    const pxPerWeight = weight > 0 && px > 0 ? px / weight : 1
    drag(e, (_dx, dy) => setPrefs((p) => ({ ...p, weights: resizePair(start, a, b, dy, pxPerWeight, PANEL_MIN_HEIGHTS) })))
  }

  const panel = (id: PanelId) => {
    const minimized = !isOpen(id)
    const props = { title: TITLES[id], minimized, onToggle: () => toggle(id) }
    if (id === 'members') return <MembersPanel {...props} />
    if (id === 'chat') return <ChatPanel {...props} />
    return <LayersPanel {...props} />
  }

  return (
    <div className="right-column" style={{ width }}>
      <div
        className="sidebar-edge"
        role="separator"
        aria-orientation="vertical"
        aria-label="Largura dos painéis"
        title="Arraste para mudar a largura"
        onPointerDown={startWidth}
      />
      {PANEL_IDS.map((id) => {
        const openNow = isOpen(id)
        const above = open[open.indexOf(id) - 1]
        return (
          <div key={id} className={openNow ? 'sidebar-group' : 'sidebar-group minimized'} style={openNow ? { flex: `${prefs.weights[id]} 1 0px`, minHeight: PANEL_MIN_HEIGHTS[id] } : undefined}>
            {openNow && above && (
              <div
                className="sidebar-split"
                role="separator"
                aria-orientation="horizontal"
                aria-label={`Altura de ${TITLES[above]} e ${TITLES[id]}`}
                title="Arraste para mudar a altura"
                onPointerDown={(e) => startSplit(e, above, id)}
              />
            )}
            <div className="sidebar-slot" ref={(el) => void (slots.current[id] = el)}>
              {panel(id)}
            </div>
          </div>
        )
      })}
    </div>
  )
}
