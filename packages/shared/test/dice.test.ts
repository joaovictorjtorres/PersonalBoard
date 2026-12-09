import { describe, expect, it } from 'vitest'
import { RollRequestSchema, formatRollFormula, presetAllowed, rollDice, uniformInt, validPreset } from '../src'

const seq = (...values: number[]) => {
  let i = 0
  return () => {
    if (i >= values.length) throw new Error('gerador esgotado')
    return values[i++]
  }
}
const ok = { die: 20, count: 1, bonus: 0, mode: 'normal' }

describe('RollRequestSchema', () => {
  it('aceita d4..d100 e recusa outros dados', () => {
    for (const die of [4, 6, 8, 10, 12, 20, 100]) expect(RollRequestSchema.safeParse({ ...ok, die }).success).toBe(true)
    expect(RollRequestSchema.safeParse({ ...ok, die: 7 }).success).toBe(false)
  })

  it('quantidade de 1 a 50 e bônus inteiro de -100 a +100', () => {
    expect(RollRequestSchema.safeParse({ ...ok, count: 50 }).success).toBe(true)
    expect(RollRequestSchema.safeParse({ ...ok, count: 0 }).success).toBe(false)
    expect(RollRequestSchema.safeParse({ ...ok, count: 51 }).success).toBe(false)
    expect(RollRequestSchema.safeParse({ ...ok, count: 1.5 }).success).toBe(false)
    expect(RollRequestSchema.safeParse({ ...ok, bonus: 100 }).success).toBe(true)
    expect(RollRequestSchema.safeParse({ ...ok, bonus: -100 }).success).toBe(true)
    expect(RollRequestSchema.safeParse({ ...ok, bonus: 101 }).success).toBe(false)
    expect(RollRequestSchema.safeParse({ ...ok, bonus: 1.5 }).success).toBe(false)
  })

  it('vantagem e desvantagem só com quantidade 1', () => {
    expect(RollRequestSchema.safeParse({ ...ok, mode: 'advantage' }).success).toBe(true)
    expect(RollRequestSchema.safeParse({ ...ok, mode: 'disadvantage' }).success).toBe(true)
    expect(RollRequestSchema.safeParse({ ...ok, count: 2, mode: 'advantage' }).success).toBe(false)
    expect(RollRequestSchema.safeParse({ ...ok, mode: 'sorte' }).success).toBe(false)
  })

  it('recusa campos extras', () => {
    expect(RollRequestSchema.safeParse({ ...ok, sides: 3 }).success).toBe(false)
  })
})

describe('uniformInt', () => {
  it('descarta a sobra do módulo (2^32 % 6 = 4: 4294967292..4294967295 são descartados)', () => {
    expect(uniformInt(6, seq(4294967295, 4294967292, 7))).toBe(1)
  })

  it('aceita o maior valor abaixo da sobra', () => {
    expect(uniformInt(6, seq(4294967291))).toBe(5)
  })
})

describe('rollDice', () => {
  it('normal: soma todos os dados e o bônus', () => {
    expect(rollDice({ die: 6, count: 3, bonus: 2, mode: 'normal' }, seq(0, 1, 5))).toEqual({ rolls: [1, 2, 6], kept: [1, 2, 6], total: 11 })
  })

  it('vantagem: rola 2 e mantém o maior', () => {
    expect(rollDice({ die: 20, count: 1, bonus: 5, mode: 'advantage' }, seq(16, 7))).toEqual({ rolls: [17, 8], kept: [17], total: 22 })
  })

  it('desvantagem: rola 2 e mantém o menor', () => {
    expect(rollDice({ die: 20, count: 1, bonus: -1, mode: 'disadvantage' }, seq(16, 7))).toEqual({ rolls: [17, 8], kept: [8], total: 7 })
  })

  it('d100 vai de 1 a 100', () => {
    expect(rollDice({ die: 100, count: 2, bonus: 0, mode: 'normal' }, seq(0, 99))).toEqual({ rolls: [1, 100], kept: [1, 100], total: 101 })
  })
})

describe('formatRollFormula', () => {
  it('NdM com bônus positivo, negativo ou ausente', () => {
    expect(formatRollFormula({ die: 20, count: 1, bonus: 5 })).toBe('1d20+5')
    expect(formatRollFormula({ die: 6, count: 2, bonus: -3 })).toBe('2d6-3')
    expect(formatRollFormula({ die: 8, count: 4, bonus: 0 })).toBe('4d8')
  })
})

describe('preset de rolagem', () => {
  const N = 'tstcfyq3rx'
  const d6x3 = { die: 6, count: 3, bonus: 2, mode: 'normal' } as const
  const adv = { die: 20, count: 1, bonus: 5, mode: 'advantage' } as const

  it('presetAllowed: depende do papel e do apelido normalizado', () => {
    expect(presetAllowed('gm', N)).toBe(true)
    expect(presetAllowed('gm', ` ${N.toUpperCase()} `)).toBe(true)
    expect(presetAllowed('player', N)).toBe(false)
    expect(presetAllowed('gm', 'Mestre')).toBe(false)
  })

  it('validPreset: um valor (ou null) por dado, inteiro de 1 até as faces', () => {
    expect(validPreset(d6x3, [1, null, 6])).toBe(true)
    expect(validPreset(d6x3, [1, 6])).toBe(false)
    expect(validPreset(d6x3, [0, 1, 1])).toBe(false)
    expect(validPreset(d6x3, [7, 1, 1])).toBe(false)
    expect(validPreset(d6x3, [1.5, 1, 1])).toBe(false)
    expect(validPreset(adv, [20, 3])).toBe(true)
    expect(validPreset(adv, [20])).toBe(false)
  })

  it('rollDice usa os valores do preset e sorteia só os vazios', () => {
    expect(rollDice(d6x3, seq(3), [6, null, 6])).toEqual({ rolls: [6, 4, 6], kept: [6, 4, 6], total: 18 })
  })

  it('vantagem com preset mantém o maior e soma o bônus', () => {
    expect(rollDice(adv, seq(), [3, 17])).toEqual({ rolls: [3, 17], kept: [17], total: 22 })
  })

  it('preset inválido é ignorado: tudo sorteado', () => {
    expect(rollDice(d6x3, seq(0, 1, 2), [9, 9, 9])).toEqual({ rolls: [1, 2, 3], kept: [1, 2, 3], total: 8 })
  })

  it('resultado tem o mesmo formato com ou sem preset', () => {
    expect(Object.keys(rollDice(d6x3, seq(), [1, 2, 3]))).toEqual(Object.keys(rollDice(d6x3, seq(0, 1, 2))))
  })
})
