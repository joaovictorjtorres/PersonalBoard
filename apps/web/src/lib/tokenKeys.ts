import type { TableObject } from '@mesa/shared'

/** Tecla 1 = imagem original, 2 a 9 = variações (ordem da biblioteca). Sem imagem para a tecla: `null`. */
export function variantForKey(object: TableObject | undefined, key: string): string | null {
  if (!/^[1-9]$/.test(key) || object?.type !== 'image' || !object.token) return null
  return object.token.variants[Number(key) - 1] ?? null
}
