import { z } from 'zod'
import { ASSET_KEY_RE } from './constants'
import { ChatImageSideSchema, ChatTextSchema } from './chat'

export const DraftBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: ChatTextSchema }),
  z.strictObject({
    kind: z.literal('image'),
    assetKey: z.string().regex(ASSET_KEY_RE),
    width: ChatImageSideSchema,
    height: ChatImageSideSchema,
  }),
])
export type DraftBody = z.infer<typeof DraftBodySchema>

/** Nota do rascunho: só o dono recebe. `id` e `at` vêm do servidor. */
export type DraftEntry = { id: string; at: number; editedAt?: number } & DraftBody

export type DraftRejectReason = 'invalid' | 'not_found' | 'full' | 'rate_limited' | 'tokens_full' | 'variants_full' | 'last_variant' | 'forbidden' | 'sounds_full' | 'folders_full'
