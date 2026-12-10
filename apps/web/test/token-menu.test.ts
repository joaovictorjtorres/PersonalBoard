import { describe, expect, it } from 'vitest'
import { TOKEN_DELETE_CONFIRM, dropSide, moveVariant, variantDeleteConfirm, variantLabel } from '../src/ui/chat/tokenMenu'

const assetKey = 'a'.repeat(64)

describe('menu de variações do token', () => {
  it('rótulo: o nome, ou "Variação N" pela posição', () => {
    expect(variantLabel({ id: 'v1', assetKey, name: 'Ferido' }, 1)).toBe('Ferido')
    expect(variantLabel({ id: 'v1', assetKey }, 2)).toBe('Variação 3')
  })

  it('mover: arrasta de uma posição para outra; mesma posição ou fora da lista não muda nada', () => {
    expect(moveVariant(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveVariant(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveVariant(['a', 'b', 'c'], 1, 1)).toBeNull()
    expect(moveVariant(['a', 'b', 'c'], 0, 5)).toBeNull()
    expect(moveVariant(['a', 'b', 'c'], -1, 0)).toBeNull()
  })

  it('confirmações: excluir variação e apagar token, botões vermelhos', () => {
    const v = variantDeleteConfirm('Ferido')
    expect(v).toMatchObject({ title: "Excluir a variação 'Ferido'?", confirmLabel: 'Excluir', danger: true })
    expect(v.message.length).toBeGreaterThan(0)
    expect(TOKEN_DELETE_CONFIRM).toMatchObject({ title: 'Apagar o token? Os que já estão no mapa continuam lá.', confirmLabel: 'Apagar', danger: true })
  })
})

describe('indicador de onde a variação vai cair', () => {
  it('arrastando para cima: linha acima do destino; para baixo: abaixo; mesma linha: nada', () => {
    expect(dropSide(2, 0)).toBe('above')
    expect(dropSide(0, 2)).toBe('below')
    expect(dropSide(1, 1)).toBeNull()
    expect(dropSide(null, 1)).toBeNull()
  })
})
