import { describe, expect, it } from 'vitest'
import { soundFileProblem, isAllowedAudio, pageSlice, soundNameFromFile } from '../src/lib/soundFile'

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
  it('soundFileProblem: tipo e tamanho', () => {
    expect(soundFileProblem({ type: 'audio/mpeg', size: 100 })).toBeNull()
    expect(soundFileProblem({ type: 'audio/flac', size: 100 })).toBe('Formato não suportado')
    expect(soundFileProblem({ type: 'audio/mpeg', size: 10 * 1024 * 1024 + 1 })).toBe('Som grande demais (máx. 10 MB)')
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

import { normalizeAudioType, soundsInFolder } from '../src/lib/soundFile'
describe('normalizeAudioType', () => {
  it('aliases e extensão viram o tipo canônico', () => {
    expect(normalizeAudioType({ name: 'a.m4a', type: 'audio/x-m4a' })).toBe('audio/mp4')
    expect(normalizeAudioType({ name: 'a.m4a', type: '' })).toBe('audio/mp4')
    expect(normalizeAudioType({ name: 'a.mp3', type: 'audio/mp3' })).toBe('audio/mpeg')
    expect(normalizeAudioType({ name: 'a.wav', type: 'audio/wave' })).toBe('audio/wav')
    expect(normalizeAudioType({ name: 'a.wav', type: 'audio/x-wav' })).toBe('audio/wav')
    expect(normalizeAudioType({ name: 'a.ogg', type: '' })).toBe('audio/ogg')
    expect(normalizeAudioType({ name: 'a.mp3', type: 'audio/mpeg' })).toBe('audio/mpeg')
  })
  it('desconhecido = null', () => {
    expect(normalizeAudioType({ name: 'a.txt', type: 'text/plain' })).toBeNull()
    expect(normalizeAudioType({ name: 'semext', type: '' })).toBeNull()
  })
})
describe('soundsInFolder', () => {
  it('segue a ordem da lista de sons (ordem de envio), não a de soundIds', () => {
    const sounds = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as any[]
    expect(soundsInFolder(sounds, ['c', 'a', 'x']).map((s) => s.id)).toEqual(['a', 'c'])
  })
})
