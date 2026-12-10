import { useSyncExternalStore } from 'react'

/** Painel Sons aberto ou fechado, por mesa e por pessoa (só neste navegador). */
export const soundsOpenKey = (tableId: string) => `mesa:sounds:${tableId}:open`
/** Posição e minimizado da janela (diferente de aberto/fechado). */
export const soundsWindowKey = (tableId: string) => `mesa:soundsWin:${tableId}`
export const SOUNDS_WINDOW_WIDTH = 360

const listeners = new Set<() => void>()

export function readSoundsOpen(tableId: string): boolean {
  try {
    return localStorage.getItem(soundsOpenKey(tableId)) === '1'
  } catch {
    return false
  }
}

const memory = new Map<string, boolean>()

export function writeSoundsOpen(tableId: string, open: boolean): void {
  memory.set(tableId, open)
  try {
    localStorage.setItem(soundsOpenKey(tableId), open ? '1' : '0')
  } catch {
    // armazenamento bloqueado: vale só nesta sessão
  }
  listeners.forEach((l) => l())
}

const current = (tableId: string) => memory.get(tableId) ?? readSoundsOpen(tableId)

/** [aberto, definir] com o mesmo valor no botão da barra e no painel. */
export function useSoundsOpen(tableId: string): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current(tableId),
  )
  return [open, (v) => writeSoundsOpen(tableId, v)]
}
