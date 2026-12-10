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

describe('posição inicial ao lado do botão', () => {
  const viewport = { width: 1000, height: 700 }
  it('fica à direita do botão, com 12 px de espaço e o topo alinhado', async () => {
    const { anchoredWindowPosition } = await import('../src/ui/windowPrefs')
    expect(anchoredWindowPosition({ right: 60, top: 300 }, 360, viewport)).toEqual({ x: 72, y: 300 })
  })
  it('não passa da borda direita nem da de baixo', async () => {
    const { anchoredWindowPosition } = await import('../src/ui/windowPrefs')
    const p = anchoredWindowPosition({ right: 900, top: 690 }, 360, viewport)
    expect(p.x).toBe(1000 - 360)
    expect(p.y).toBeLessThanOrEqual(700 - 40)
  })
})

describe('FloatingWindow: posição gravada, posição inicial e minimizar', () => {
  const html = async (props: Record<string, unknown> = {}) => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { createElement } = await import('react')
    const { FloatingWindow } = await import('../src/ui/FloatingWindow')
    vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 700 })
    return renderToStaticMarkup(createElement(FloatingWindow, { label: 'J', title: 'T', prefsKey: 'k', width: 360, ...props } as any, 'corpo'))
  }
  it('sem posição gravada usa a posição inicial pedida', async () => {
    expect(await html({ defaultPosition: () => ({ x: 72, y: 300 }) })).toContain('left:72px;top:300px')
  })
  it('com posição gravada, a gravada vence', async () => {
    mem.set('k', JSON.stringify({ x: 10, y: 20, minimized: false }))
    expect(await html({ defaultPosition: () => ({ x: 72, y: 300 }) })).toContain('left:10px;top:20px')
  })
  it('minimizable={false}: sem botão Minimizar e ignora minimized gravado', async () => {
    mem.set('k', JSON.stringify({ x: 10, y: 20, minimized: true }))
    const h = await html({ minimizable: false })
    expect(h).not.toContain('Minimizar')
    expect(h).not.toContain('minimized')
    expect(h).toContain('corpo')
  })
  it('por padrão (Turnos) continua minimizável', async () => {
    expect(await html()).toContain('Minimizar')
  })
})
