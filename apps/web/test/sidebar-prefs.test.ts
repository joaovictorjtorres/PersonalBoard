import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PANEL_MIN_HEIGHTS, clampWidth, defaultSidebarPrefs, readSidebarPrefs, resizePair, writeSidebarPrefs } from '../src/ui/sidebar/sidebarPrefs'

let mem: Map<string, string>
beforeEach(() => {
  mem = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('preferências da coluna lateral', () => {
  it('padrão: 300px, pesos 1/3/1.5, nada minimizado', () => {
    expect(defaultSidebarPrefs()).toEqual({
      width: 300,
      weights: { members: 1, chat: 3, layers: 1.5 },
      minimized: { members: false, layers: false },
    })
  })

  it('clampWidth: entre 240 e 50% da janela; janela estreita fica em 240', () => {
    expect(clampWidth(100, 1600)).toBe(240)
    expect(clampWidth(1000, 1600)).toBe(800)
    expect(clampWidth(500, 400)).toBe(240)
    expect(clampWidth(320, 1600)).toBe(320)
  })

  it('read sem nada salvo ou com JSON quebrado devolve o padrão', () => {
    expect(readSidebarPrefs('T')).toEqual(defaultSidebarPrefs())
    mem.set('mesa:sidebar:T', '{quebrado')
    expect(readSidebarPrefs('T')).toEqual(defaultSidebarPrefs())
  })

  it('read troca pesos inválidos (0, negativo, texto) e largura inválida pelo padrão, campo a campo', () => {
    mem.set('mesa:sidebar:T', JSON.stringify({ width: 'x', weights: { members: 0, chat: -2, layers: 2 }, minimized: { members: true, layers: 'sim' } }))
    expect(readSidebarPrefs('T')).toEqual({
      width: 300,
      weights: { members: 1, chat: 3, layers: 2 },
      minimized: { members: true, layers: false },
    })
  })

  it('write + read devolve o mesmo, por mesa', () => {
    const prefs = { width: 420, weights: { members: 2, chat: 1, layers: 1 }, minimized: { members: true, layers: false } }
    writeSidebarPrefs('T', prefs)
    expect(readSidebarPrefs('T')).toEqual(prefs)
    expect(readSidebarPrefs('OUTRA')).toEqual(defaultSidebarPrefs())
  })

  it('armazenamento bloqueado: write não quebra e read devolve o padrão', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('bloqueado') },
      setItem: () => { throw new Error('bloqueado') },
    })
    expect(() => writeSidebarPrefs('T', defaultSidebarPrefs())).not.toThrow()
    expect(readSidebarPrefs('T')).toEqual(defaultSidebarPrefs())
  })

  it('chat tem altura mínima maior (campo de mensagem nunca some)', () => {
    expect(PANEL_MIN_HEIGHTS).toEqual({ members: 80, chat: 200, layers: 80 })
    expect(resizePair({ members: 1, chat: 3, layers: 1 }, 'members', 'chat', 1000, 100, PANEL_MIN_HEIGHTS).chat).toBeCloseTo(2)
  })

  it('resizePair move peso entre vizinhos e respeita o mínimo', () => {
    const MIN = { members: 80, chat: 80, layers: 80 }
    const w = { members: 1, chat: 3, layers: 1 }
    expect(resizePair(w, 'members', 'chat', 100, 100, MIN)).toEqual({ members: 2, chat: 2, layers: 1 })
    expect(resizePair(w, 'members', 'chat', -100, 100, MIN).members).toBeCloseTo(0.8)
    expect(resizePair(w, 'members', 'chat', 1000, 100, MIN).chat).toBeCloseTo(0.8)
    expect(resizePair(w, 'members', 'chat', 1000, 100, MIN).members).toBeCloseTo(3.2)
  })
})
