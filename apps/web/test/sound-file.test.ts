import { describe, expect, it } from 'vitest'
import { isAllowedAudio, pageSlice, soundNameFromFile } from '../src/lib/soundFile'

describe('soundFile', () => {
  it('nome a partir do arquivo', () => {
    expect(soundNameFromFile('espadada.mp3')).toBe('Espadada')
    expect(soundNameFromFile('porta.rangendo.ogg')).toBe('Porta.rangendo')
    expect(soundNameFromFile('a'.repeat(50) + '.mp3')).toHaveLength(40)
  })
  it('tipos aceitos', () => {
    expect(isAllowedAudio('audio/mpeg')).toBe(true)
    expect(isAllowedAudio('audio/flac')).toBe(false)
  })
  it('pageSlice: 20 por página e página corrigida', () => {
    const items = Array.from({ length: 45 }, (_, i) => i)
    expect(pageSlice(items, 1).items).toHaveLength(20)
    expect(pageSlice(items, 3).items).toHaveLength(5)
    const r = pageSlice(items, 9)
    expect(r.page).toBe(3)
    expect(r.pages).toBe(3)
    expect(pageSlice([], 0)).toEqual({ items: [], page: 1, pages: 1 })
  })
})
