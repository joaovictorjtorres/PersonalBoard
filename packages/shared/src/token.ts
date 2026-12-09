import { z } from 'zod'
import { TOKEN_FRAME_MAX } from './constants'
import { ColorSchema } from './model'

export const TokenFrameSchema = z.strictObject({ color: ColorSchema, width: z.number().int().min(0).max(TOKEN_FRAME_MAX) })
export type TokenFrame = z.infer<typeof TokenFrameSchema>

export interface TokenVariant {
  id: string
  assetKey: string
  /** Vazio ou ausente: aparece como "Variação N". */
  name?: string
}

/** Token da biblioteca pessoal: a primeira variação é a base. Só o dono recebe. */
export interface TokenEntry {
  id: string
  at: number
  frame: TokenFrame
  variants: TokenVariant[]
}
