import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readWindowPrefs, writeWindowPrefs } from '../src/ui/windowPrefs'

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

describe('preferências genéricas de janela flutuante', () => {
  it('chave inexistente: padrão', () => {
    expect(readWindowPrefs('mesa:x:1')).toEqual({ x: null, y: null, minimized: false })
  })

  it('JSON corrompido: padrão', () => {
    mem.set('mesa:x:1', '{nao e json')
    expect(readWindowPrefs('mesa:x:1')).toEqual({ x: null, y: null, minimized: false })
  })

  it('grava e lê de volta', () => {
    writeWindowPrefs('mesa:x:1', { x: 5, y: 7, minimized: true })
    expect(readWindowPrefs('mesa:x:1')).toEqual({ x: 5, y: 7, minimized: true })
    expect(readWindowPrefs('mesa:x:2')).toEqual({ x: null, y: null, minimized: false })
  })

  it('a chave antiga de turnos continua sendo lida', () => {
    mem.set('mesa:turns:abc', JSON.stringify({ x: 10, y: 20, minimized: true }))
    expect(readWindowPrefs('mesa:turns:abc')).toEqual({ x: 10, y: 20, minimized: true })
  })
})

describe('defaultWindowPosition com alinhamento', () => {
  it('center é o padrão; right encosta na direita com margem', async () => {
    const { defaultWindowPosition } = await import('../src/ui/windowPrefs')
    expect(defaultWindowPosition(1000, 360).x).toBe(320)
    expect(defaultWindowPosition(1000, 360, 'right').x).toBe(1000 - 360 - 16)
    expect(defaultWindowPosition(300, 360, 'right').x).toBe(8)
  })
})
