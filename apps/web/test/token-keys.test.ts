import { describe, expect, it } from 'vitest'
import type { TableObject } from '@mesa/shared'
import { variantForKey } from '../src/lib/tokenKeys'

const key = (c: string) => c.repeat(64)
const [a, b, c] = [key('a'), key('b'), key('c')]
const base = {
  id: 't1', layerId: 'tokens', x: 0, y: 0, width: 70, height: 70, rotation: 0, zIndex: 1,
  ownerId: 'c', version: 1, updatedBy: 'c', control: { mode: 'list', clientIds: ['c'] },
}
const token = (variants: string[], current = variants[0]) =>
  ({ ...base, type: 'image', assetKey: current, token: { ref: 'tk1', variants } }) as unknown as TableObject

describe('variantForKey', () => {
  it('1 é a original, 2 a 9 são as variações na ordem', () => {
    const t = token([a, b, c])
    expect(variantForKey(t, '1')).toBe(a)
    expect(variantForKey(t, '2')).toBe(b)
    expect(variantForKey(t, '3')).toBe(c)
  })

  it('tecla sem imagem correspondente não faz nada', () => {
    expect(variantForKey(token([a, b, c]), '4')).toBeNull()
  })

  it('só 1 a 9: 0, letras e outras teclas não fazem nada', () => {
    const t = token([a, b, c])
    for (const k of ['0', 'a', 'Enter', '12', 'F1']) expect(variantForKey(t, k)).toBeNull()
  })

  it('token antigo com 10 imagens: 9 é a nona, a décima nunca tem tecla', () => {
    const ten = Array.from({ length: 10 }, (_, i) => key(String(i)))
    const t = token(ten)
    expect(variantForKey(t, '9')).toBe(ten[8])
    for (const k of ['0', '10']) expect(variantForKey(t, k)).toBeNull()
  })

  it('sem objeto, imagem comum ou forma: nada', () => {
    expect(variantForKey(undefined, '1')).toBeNull()
    expect(variantForKey({ ...base, type: 'image', assetKey: a } as unknown as TableObject, '1')).toBeNull()
    expect(variantForKey({ ...base, type: 'shape', kind: 'rect' } as unknown as TableObject, '1')).toBeNull()
  })

  it('tecla da imagem atual devolve a mesma chave (setTokenVariant ignora)', () => {
    expect(variantForKey(token([a, b], a), '1')).toBe(a)
  })
})
