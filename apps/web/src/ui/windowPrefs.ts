export interface WindowPrefs {
  /** null = posição padrão (centralizada no topo). */
  x: number | null
  y: number | null
  minimized: boolean
}

/** Abaixo da faixa com o nome da mesa. */
export const WINDOW_TOP = 56

const defaults = (): WindowPrefs => ({ x: null, y: null, minimized: false })
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Posição e minimizado da MINHA janela; armazenamento bloqueado ou corrompido = padrão. */
export function readWindowPrefs(key: string): WindowPrefs {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return defaults()
    const r = raw as Record<string, unknown>
    return { x: finite(r.x), y: finite(r.y), minimized: r.minimized === true }
  } catch {
    return defaults()
  }
}

export function writeWindowPrefs(key: string, prefs: WindowPrefs): void {
  try {
    localStorage.setItem(key, JSON.stringify(prefs))
  } catch {
    // modo privado/armazenamento bloqueado: vale só nesta sessão
  }
}

export function defaultWindowPosition(viewportWidth: number, width: number): { x: number; y: number } {
  return { x: Math.max(8, Math.round((viewportWidth - width) / 2)), y: WINDOW_TOP }
}

/** Espaço entre o botão e a janela: o mesmo dos menus do lápis (.popover-bridge). */
export const ANCHOR_GAP = 12
/** Altura mínima da janela que deve ficar visível (o cabeçalho). */
const ANCHOR_MIN_HEIGHT = 40

/** Colada à direita do botão, topo alinhado, presa dentro da tela. */
export function anchoredWindowPosition(
  button: { right: number; top: number },
  width: number,
  viewport: { width: number; height: number },
): { x: number; y: number } {
  return clampPosition(
    { x: button.right + ANCHOR_GAP, y: button.top },
    { width: Math.min(width, viewport.width), height: ANCHOR_MIN_HEIGHT },
    viewport,
  )
}

/** Mantém `size` (largura da janela, altura do cabeçalho) dentro da tela. */
export function clampPosition(
  p: { x: number; y: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(0, p.x), Math.max(0, viewport.width - size.width)),
    y: Math.min(Math.max(0, p.y), Math.max(0, viewport.height - size.height)),
  }
}
