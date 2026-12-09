import { describe, expect, it } from 'vitest'
import { DEFAULT_DICE_CONFIG, diceButtonLabel, normalizeDiceConfig, toRollRequest } from '../src/lib/dice-config'

describe('configuração do dado', () => {
  it('padrão: 1d20 normal, sem bônus, não secreta', () => {
    expect(DEFAULT_DICE_CONFIG).toEqual({ die: 20, count: 1, bonus: 0, mode: 'normal', secret: false })
  })

  it('normalizeDiceConfig: quantidade > 1 volta para normal; números fora do limite são presos; lixo vira padrão', () => {
    expect(normalizeDiceConfig({ die: 8, count: 2, bonus: 3.7, mode: 'disadvantage', secret: true })).toEqual({
      die: 8, count: 2, bonus: 3, mode: 'normal', secret: true,
    })
    expect(normalizeDiceConfig({ count: 0, bonus: Number.NaN })).toEqual({ ...DEFAULT_DICE_CONFIG, count: 1, bonus: 0 })
    expect(normalizeDiceConfig({ die: 7, count: 99, bonus: -500, mode: 'advantage', secret: 'sim' })).toEqual({
      die: 20, count: 50, bonus: -100, mode: 'normal', secret: false,
    })
  })

  it('toRollRequest tira o campo secret', () => {
    expect(toRollRequest({ die: 12, count: 1, bonus: 1, mode: 'advantage', secret: true })).toEqual({ die: 12, count: 1, bonus: 1, mode: 'advantage' })
  })

  it('diceButtonLabel mostra a fórmula e o modo da configuração atual', () => {
    expect(diceButtonLabel(DEFAULT_DICE_CONFIG)).toBe('Rolar 1d20 (botão direito: mais opções)')
    expect(diceButtonLabel({ die: 4, count: 1, bonus: 2, mode: 'advantage', secret: false })).toBe('Rolar 1d4+2 com vantagem (botão direito: mais opções)')
    expect(diceButtonLabel({ die: 6, count: 1, bonus: 0, mode: 'disadvantage', secret: false })).toBe('Rolar 1d6 com desvantagem (botão direito: mais opções)')
  })
})
