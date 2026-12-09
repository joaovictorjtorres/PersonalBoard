import { DICE_MAX_BONUS, DICE_MAX_COUNT, DIE_SIDES, formatRollFormula, type DieSides, type RollMode, type RollRequest } from '@mesa/shared'

export interface DiceConfig {
  die: DieSides
  count: number
  bonus: number
  mode: RollMode
  secret: boolean
}

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export const DEFAULT_DICE_CONFIG: DiceConfig = { die: 20, count: 1, bonus: 0, mode: 'normal', secret: false }

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback
}

/** Sempre devolve uma configuração válida para o RollRequestSchema. */
export function normalizeDiceConfig(raw: unknown): DiceConfig {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const die = DIE_SIDES.find((d) => d === r.die) ?? DEFAULT_DICE_CONFIG.die
  const count = clampInt(r.count, 1, DICE_MAX_COUNT, 1)
  const bonus = clampInt(r.bonus, -DICE_MAX_BONUS, DICE_MAX_BONUS, 0)
  const mode: RollMode = count === 1 && (r.mode === 'advantage' || r.mode === 'disadvantage') ? r.mode : 'normal'
  return { die, count, bonus, mode, secret: r.secret === true }
}

export function toRollRequest(config: DiceConfig): RollRequest {
  return { die: config.die, count: config.count, bonus: config.bonus, mode: config.mode }
}

const MODE_SUFFIX: Record<RollMode, string> = { normal: '', advantage: ' com vantagem', disadvantage: ' com desvantagem' }

/** Rótulo do botão do dado: mostra o que o clique vai rolar. */
export function diceButtonLabel(config: DiceConfig): string {
  return `Rolar ${formatRollFormula(config)}${MODE_SUFFIX[config.mode]} (botão direito: mais opções)`
}
