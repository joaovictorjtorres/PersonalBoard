import type { TokenVariant } from '@mesa/shared'
import type { ConfirmOptions } from '../confirm'

/** Nome da variação, ou "Variação N" pela posição (N = tecla). */
export function variantLabel(v: TokenVariant, index: number): string {
  return v.name || `Variação ${index + 1}`
}

/** Ordem nova depois de arrastar `from` para `to`; nada muda (mesma posição, fora da lista): `null`. */
export function moveVariant(ids: string[], from: number, to: number): string[] | null {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return null
  const next = [...ids]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved!)
  return next
}

export function variantDeleteConfirm(label: string): ConfirmOptions {
  return {
    title: `Excluir a variação '${label}'?`,
    message: 'A imagem sai do token. Tokens no mapa que mostram essa imagem passam para a variação 1.',
    confirmLabel: 'Excluir',
    danger: true,
  }
}

export const TOKEN_DELETE_CONFIRM: ConfirmOptions = {
  title: 'Apagar o token? Os que já estão no mapa continuam lá.',
  message: 'O token sai da sua lista com todas as variações.',
  confirmLabel: 'Apagar',
  danger: true,
}

/** De que lado da linha de destino a variação arrastada vai cair (combina com `moveVariant`). */
export function dropSide(from: number | null, to: number): 'above' | 'below' | null {
  if (from === null || from === to) return null
  return from > to ? 'above' : 'below'
}
