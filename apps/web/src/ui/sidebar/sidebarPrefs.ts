export type PanelId = 'members' | 'chat' | 'layers'
export const PANEL_IDS: readonly PanelId[] = ['members', 'chat', 'layers']

export interface SidebarPrefs {
  width: number
  /** Parte da altura livre de cada painel aberto (flex-grow). */
  weights: Record<PanelId, number>
  /** O minimizado do chat é `chatOpen` no store (conta as não lidas). */
  minimized: Record<Exclude<PanelId, 'chat'>, boolean>
}

export const SIDEBAR_MIN_WIDTH = 240
export const SIDEBAR_DEFAULT_WIDTH = 300
/** O chat precisa de espaço para abas, "Para", lista e campo de mensagem. */
export const PANEL_MIN_HEIGHTS: Record<PanelId, number> = { members: 80, chat: 200, layers: 80 }

export function defaultSidebarPrefs(): SidebarPrefs {
  return {
    width: SIDEBAR_DEFAULT_WIDTH,
    weights: { members: 1, chat: 3, layers: 1.5 },
    minimized: { members: false, layers: false },
  }
}

const key = (tableId: string) => `mesa:sidebar:${tableId}`
const positive = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback)

/** Largura e alturas da MINHA coluna nesta mesa; armazenamento bloqueado ou corrompido = padrão (campo a campo). */
export function readSidebarPrefs(tableId: string): SidebarPrefs {
  const d = defaultSidebarPrefs()
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(tableId)) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return d
    const r = raw as Record<string, any>
    const w = typeof r.weights === 'object' && r.weights ? r.weights : {}
    const m = typeof r.minimized === 'object' && r.minimized ? r.minimized : {}
    return {
      width: positive(r.width, d.width),
      weights: { members: positive(w.members, d.weights.members), chat: positive(w.chat, d.weights.chat), layers: positive(w.layers, d.weights.layers) },
      minimized: { members: m.members === true, layers: m.layers === true },
    }
  } catch {
    return d
  }
}

export function writeSidebarPrefs(tableId: string, prefs: SidebarPrefs): void {
  try {
    localStorage.setItem(key(tableId), JSON.stringify(prefs))
  } catch {
    // modo privado/armazenamento bloqueado: vale só nesta sessão
  }
}

/** Entre 240px e metade da janela; se a janela for estreita demais, 240px vence. */
export function clampWidth(width: number, viewportWidth: number): number {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(width, viewportWidth / 2))
}

/** Arrastar o divisor entre `a` (acima) e `b` (abaixo): `deltaPx` > 0 aumenta `a`. Nenhum dos dois fica abaixo do seu mínimo em px. */
export function resizePair(
  weights: Record<PanelId, number>,
  a: PanelId,
  b: PanelId,
  deltaPx: number,
  pxPerWeight: number,
  minPx: Record<PanelId, number>,
): Record<PanelId, number> {
  const sum = weights[a] + weights[b]
  const minA = Math.min(minPx[a] / pxPerWeight, sum / 2)
  const minB = Math.min(minPx[b] / pxPerWeight, sum - minA)
  const nextA = Math.min(Math.max(weights[a] + deltaPx / pxPerWeight, minA), sum - minB)
  return { ...weights, [a]: nextA, [b]: sum - nextA }
}
