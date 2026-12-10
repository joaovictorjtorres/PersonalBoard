import { describe, expect, it } from 'vitest'
import { shouldStopAllSounds } from '../src/ui/useKeyboard'

const key = (init: Partial<KeyboardEvent>) => init as KeyboardEvent

describe('shouldStopAllSounds (Ctrl+Q)', () => {
  it('só o mestre, com Ctrl ou Cmd e a tecla Q', () => {
    expect(shouldStopAllSounds(key({ ctrlKey: true, key: 'q' }), true)).toBe(true)
    expect(shouldStopAllSounds(key({ metaKey: true, key: 'Q' }), true)).toBe(true)
  })
  it('repetição (tecla segurada) é ignorada', () => {
    expect(shouldStopAllSounds(key({ ctrlKey: true, key: 'q', repeat: true }), true)).toBe(false)
  })
  it('jogador não', () => {
    expect(shouldStopAllSounds(key({ ctrlKey: true, key: 'q' }), false)).toBe(false)
  })
  it('sem Ctrl, com Alt ou outra tecla não', () => {
    expect(shouldStopAllSounds(key({ key: 'q' }), true)).toBe(false)
    expect(shouldStopAllSounds(key({ ctrlKey: true, altKey: true, key: 'q' }), true)).toBe(false)
    expect(shouldStopAllSounds(key({ ctrlKey: true, key: 'w' }), true)).toBe(false)
  })
})
