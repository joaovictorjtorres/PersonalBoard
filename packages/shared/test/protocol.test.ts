import { describe, expect, it } from 'vitest'
import { BATCH_MAX, ClientMessageSchema, ObjectPatchSchema, OpSchema, RULER_MAX_POINTS, TableObjectSchema, isObjectOp, isTurnOp, readChatReqId, readDraftReqId, readOpId, DRAFT_LIMIT, NewObjectSchema, TOKEN_LIMIT, TOKEN_VARIANT_LIMIT, TOKEN_VARIANT_STORED_MAX } from '../src'

const uuid = '3f1c2b9e-8a4d-4c1e-9b7a-2d5e6f708192'
const image = {
  id: 'tok1', type: 'image', layerId: 'tokens', assetKey: 'a'.repeat(64),
  x: 0, y: 0, width: 70, height: 70, rotation: 0, zIndex: 1,
}

describe('ClientMessageSchema', () => {
  it('hello aceita playerKey opcional', () => {
    const base = { t: 'hello', clientId: '3f1c2b9e-8a4d-4c1e-9b7a-2d5e6f708192', nickname: 'Ana', v: 2 }
    expect(ClientMessageSchema.safeParse({ ...base, playerKey: 'k' }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ ...base, playerKey: 'k'.repeat(129) }).success).toBe(false)
  })

  it('aceita hello válido e apara o apelido', () => {
    const r = ClientMessageSchema.parse({ t: 'hello', clientId: uuid, nickname: '  Ana  ' })
    expect(r).toEqual({ t: 'hello', clientId: uuid, nickname: 'Ana' })
  })

  it('recusa apelido só com espaços', () => {
    expect(ClientMessageSchema.safeParse({ t: 'hello', clientId: uuid, nickname: '   ' }).success).toBe(false)
  })

  it('recusa clientId que não é uuid', () => {
    expect(ClientMessageSchema.safeParse({ t: 'hello', clientId: 'x', nickname: 'Ana' }).success).toBe(false)
  })

  it('aceita op create de imagem', () => {
    expect(ClientMessageSchema.safeParse({ t: 'op', opId: 'op_1', op: { kind: 'create', object: image } }).success).toBe(true)
  })

  it('recusa presença de traço com mais de 4000 números', () => {
    const p = { kind: 'stroke', strokeId: 's1', layerId: 'drawings', points: new Array(4002).fill(1), color: '#ffffff', strokeWidth: 4 }
    expect(ClientMessageSchema.safeParse({ t: 'presence', p }).success).toBe(false)
  })
})

describe('OpSchema', () => {
  it('recusa assetKey inválida', () => {
    expect(OpSchema.safeParse({ kind: 'create', object: { ...image, assetKey: 'nope' } }).success).toBe(false)
  })

  it('recusa traço com quantidade ímpar de coordenadas', () => {
    const stroke = { ...image, type: 'stroke', segments: [[0, 0, 1, 0, 2]], color: '#000000', strokeWidth: 3 }
    delete (stroke as Record<string, unknown>).assetKey
    expect(OpSchema.safeParse({ kind: 'create', object: stroke }).success).toBe(false)
  })

  it('recusa NaN e Infinity em coordenadas', () => {
    expect(OpSchema.safeParse({ kind: 'create', object: { ...image, x: Number.POSITIVE_INFINITY } }).success).toBe(false)
  })
})

describe('ObjectPatchSchema', () => {
  it('aceita patch parcial', () => {
    expect(ObjectPatchSchema.parse({ x: 5 })).toEqual({ x: 5 })
  })

  it('recusa campos desconhecidos ou de servidor', () => {
    expect(ObjectPatchSchema.safeParse({ version: 9 }).success).toBe(false)
    expect(ObjectPatchSchema.safeParse({ foo: 1 }).success).toBe(false)
  })

  it('recusa largura negativa', () => {
    expect(ObjectPatchSchema.safeParse({ width: -1 }).success).toBe(false)
  })
})

describe('TableObjectSchema', () => {
  it('exige campos de servidor', () => {
    const control = { mode: 'list', clientIds: ['c'] }
    expect(TableObjectSchema.safeParse(image).success).toBe(false)
    expect(TableObjectSchema.safeParse({ ...image, ownerId: 'c', version: 1, updatedBy: 'c', control }).success).toBe(true)
  })
})

describe('operações do M2', () => {
  it('aceita as operações novas', () => {
    const ops = [
      { kind: 'layerCreate', layer: { id: 'nova_1', name: 'Nova camada' } },
      { kind: 'layerUpdate', id: 'map', patch: { name: 'Masmorra', visibility: 'gm', locked: true } },
      { kind: 'layerDelete', id: 'map' },
      { kind: 'layerMove', id: 'map', direction: 'up' },
      { kind: 'noteSet', objectId: 'tok1', text: 'tem 3 PV' },
      { kind: 'memberRemove', clientId: '3f1c2b9e-8a4d-4c1e-9b7a-2d5e6f708192', deleteItems: false },
    ]
    for (const op of ops) expect(OpSchema.safeParse(op).success, op.kind).toBe(true)
  })

  it('memberRemove exige a escolha deleteItems', () => {
    expect(OpSchema.safeParse({ kind: 'memberRemove', clientId: 'a' }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'memberRemove', clientId: 'a', deleteItems: true }).success).toBe(true)
  })

  // Review Focus #2
  it('recusa nome de camada só com espaços ou com mais de 40 caracteres', () => {
    expect(OpSchema.safeParse({ kind: 'layerCreate', layer: { id: 'n', name: '   ' } }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'layerUpdate', id: 'map', patch: { name: 'x'.repeat(41) } }).success).toBe(false)
    expect(OpSchema.parse({ kind: 'layerUpdate', id: 'map', patch: { name: '  Cripta ' } })).toEqual({
      kind: 'layerUpdate', id: 'map', patch: { name: 'Cripta' },
    })
  })

  it('layerUpdate recusa campos fora do patch (ex.: order)', () => {
    expect(OpSchema.safeParse({ kind: 'layerUpdate', id: 'map', patch: { order: 9 } }).success).toBe(false)
  })

  it('layerMove só aceita up/down e noteSet limita 2000 caracteres', () => {
    expect(OpSchema.safeParse({ kind: 'layerMove', id: 'map', direction: 'top' }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'noteSet', objectId: 'tok1', text: 'x'.repeat(2001) }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'noteSet', objectId: 'tok1', text: '' }).success).toBe(true)
  })

  it('isObjectOp separa operações de objeto', () => {
    expect(isObjectOp({ kind: 'delete', id: 'x' })).toBe(true)
    expect(isObjectOp({ kind: 'layerDelete', id: 'x' })).toBe(false)
  })
})

describe('readOpId', () => {
  it('lê opId de op mal formada', () => {
    expect(readOpId({ t: 'op', opId: 'op_1', op: { kind: '???' } })).toBe('op_1')
  })
  it('ignora o que não é op ou não tem opId legível', () => {
    expect(readOpId({ t: 'grab', opId: 'op_1' })).toBeNull()
    expect(readOpId({ t: 'op', opId: 42 })).toBeNull()
    expect(readOpId({ t: 'op', opId: 'x'.repeat(65) })).toBeNull()
    expect(readOpId('op')).toBeNull()
    expect(readOpId(null)).toBeNull()
  })
})

describe('hello com clientSecret', () => {
  it('aceita segredo opcional até 128 caracteres', () => {
    const base = { t: 'hello', clientId: uuid, nickname: 'Ana' }
    expect(ClientMessageSchema.safeParse({ ...base, clientSecret: 'a'.repeat(43) }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ ...base, clientSecret: 'a'.repeat(129) }).success).toBe(false)
  })
})

describe('protocolo do M3', () => {
  const d20 = { die: 20, count: 1, bonus: 0, mode: 'normal' }

  it('settingsUpdate valida a grade', () => {
    expect(OpSchema.safeParse({ kind: 'settingsUpdate', patch: { grid: { enabled: true, size: 50 } } }).success).toBe(true)
    expect(OpSchema.safeParse({ kind: 'settingsUpdate', patch: { grid: { size: 5 } } }).success).toBe(false)
  })

  it('memberUpdate: apelido aparado 1..32, cor #rrggbb, ao menos um campo, nada além disso', () => {
    expect(OpSchema.parse({ kind: 'memberUpdate', clientId: 'c', patch: { nickname: '  Bia  ' } })).toEqual({
      kind: 'memberUpdate', clientId: 'c', patch: { nickname: 'Bia' },
    })
    expect(OpSchema.safeParse({ kind: 'memberUpdate', clientId: 'c', patch: { color: '#123456' } }).success).toBe(true)
    expect(OpSchema.safeParse({ kind: 'memberUpdate', clientId: 'c', patch: {} }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'memberUpdate', clientId: 'c', patch: { nickname: '   ' } }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'memberUpdate', clientId: 'c', patch: { nickname: 'x'.repeat(33) } }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'memberUpdate', clientId: 'c', patch: { color: 'red' } }).success).toBe(false)
    expect(OpSchema.safeParse({ kind: 'memberUpdate', clientId: 'c', patch: { role: 'gm' } }).success).toBe(false)
  })

  it('chatSend apara o texto e limita 500; aceita conversa privada', () => {
    expect(ClientMessageSchema.parse({ t: 'chatSend', reqId: 'c1', channel: 'table', text: '  oi  ' })).toEqual({
      t: 'chatSend', reqId: 'c1', channel: 'table', text: 'oi',
    })
    expect(ClientMessageSchema.safeParse({ t: 'chatSend', reqId: 'c1', channel: 'table', text: 'x'.repeat(501) }).success).toBe(false)
    expect(ClientMessageSchema.safeParse({ t: 'chatSend', reqId: 'c1', channel: { dm: 'abc' }, text: 'oi' }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ t: 'chatSend', reqId: '', channel: 'table', text: 'oi' }).success).toBe(false)
  })

  it('roll: campo opcional preservado quando bem formado; malformado é descartado sem recusar a mensagem', () => {
    const parse = (preset: unknown) => ClientMessageSchema.safeParse({ t: 'roll', reqId: 'r1', channel: 'table', request: d20, secret: false, preset })
    const ok = parse([17])
    expect(ok.success && ok.data.t === 'roll' && ok.data.preset).toEqual([17])
    expect(parse([null]).success).toBe(true)
    for (const bad of [[1.5], Array(51).fill(1), 'x', [{}], null]) {
      const r = parse(bad)
      expect(r.success).toBe(true)
      expect(r.success && r.data.t === 'roll' && r.data.preset).toBeUndefined()
    }
  })

  it('roll: pedido validado; secreta só na mesa', () => {
    expect(ClientMessageSchema.safeParse({ t: 'roll', reqId: 'r1', channel: 'table', request: d20, secret: true }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ t: 'roll', reqId: 'r1', channel: { dm: 'abc' }, request: d20, secret: false }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ t: 'roll', reqId: 'r1', channel: { dm: 'abc' }, request: d20, secret: true }).success).toBe(false)
    expect(ClientMessageSchema.safeParse({ t: 'roll', reqId: 'r1', channel: 'table', request: { ...d20, count: 51 }, secret: false }).success).toBe(false)
  })

  it('chatImage exige assetKey e lados inteiros', () => {
    const img = { t: 'chatImage', reqId: 'i1', channel: 'table', assetKey: 'a'.repeat(64), width: 300, height: 200 }
    expect(ClientMessageSchema.safeParse(img).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ ...img, assetKey: 'x' }).success).toBe(false)
    expect(ClientMessageSchema.safeParse({ ...img, width: 0 }).success).toBe(false)
  })

  it('presença de régua e ping', () => {
    const ruler = (points: unknown) => ClientMessageSchema.safeParse({ t: 'presence', p: { kind: 'ruler', points } }).success
    const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i, y: -i }))
    expect(ruler(pts(2))).toBe(true)
    expect(ruler(pts(RULER_MAX_POINTS))).toBe(true)
    expect(ruler(pts(1))).toBe(false)
    expect(ruler(pts(RULER_MAX_POINTS + 1))).toBe(false)
    expect(ruler([{ x: 0, y: 0 }, { x: Infinity, y: 0 }])).toBe(false)
    expect(ruler([{ x: 0, y: 0 }, { x: NaN, y: 0 }])).toBe(false)
    expect(ruler([{ x: 0, y: 0 }, { x: '1', y: 0 }])).toBe(false)
    // formato antigo (from/to) não é mais aceito
    expect(ClientMessageSchema.safeParse({ t: 'presence', p: { kind: 'ruler', from: { x: 1, y: 2 }, to: { x: 3, y: 4 } } }).success).toBe(false)
    expect(ClientMessageSchema.safeParse({ t: 'presence', p: { kind: 'rulerEnd' } }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ t: 'presence', p: { kind: 'ping', x: 1, y: 2, recenter: true } }).success).toBe(true)
    expect(ClientMessageSchema.safeParse({ t: 'presence', p: { kind: 'ping', x: 1, y: 2 } }).success).toBe(false)
  })

  it('readChatReqId lê o reqId de mensagens de chat mal formadas', () => {
    expect(readChatReqId({ t: 'chatSend', reqId: 'c1', text: 5 })).toBe('c1')
    expect(readChatReqId({ t: 'roll', reqId: 'r1' })).toBe('r1')
    expect(readChatReqId({ t: 'op', reqId: 'c1' })).toBeNull()
    expect(readChatReqId({ t: 'chatImage', reqId: 'x'.repeat(65) })).toBeNull()
    expect(readChatReqId(null)).toBeNull()
  })
})

describe('ações de turno no protocolo', () => {
  it('OpSchema aceita as ações de turno e isTurnOp as reconhece', () => {
    const ops = [
      { kind: 'turnsOpen', open: true },
      { kind: 'turnAdd', entry: { id: 'a', name: 'Ana', tokenId: 'tok1' } },
      { kind: 'turnDuplicate', id: 'a', newId: 'b' },
      { kind: 'turnUpdate', id: 'a', patch: { initiative: 12 } },
      { kind: 'turnRemove', id: 'a' },
      { kind: 'turnMove', id: 'a', index: 0 },
      { kind: 'turnsRoll', all: false },
      { kind: 'turnsStart' },
      { kind: 'turnNext' },
      { kind: 'turnPrev' },
      { kind: 'turnsEnd', keep: true },
    ]
    for (const op of ops) {
      const parsed = OpSchema.parse(op)
      expect(isTurnOp(parsed)).toBe(true)
      expect(isObjectOp(parsed)).toBe(false)
    }
    expect(isTurnOp(OpSchema.parse({ kind: 'delete', id: 'x' }))).toBe(false)
  })

  it('op de turno inválida no envelope é recusada (iniciativa fora do limite, nome vazio)', () => {
    const bad = [
      { kind: 'turnUpdate', id: 'a', patch: { initiative: 1000 } },
      { kind: 'turnAdd', entry: { id: 'a', name: '   ' } },
    ]
    for (const op of bad) expect(ClientMessageSchema.safeParse({ t: 'op', opId: 'op_1', op }).success).toBe(false)
  })
})

describe('OpSchema batch', () => {
  const del = (id: string) => ({ kind: 'delete', id })
  const parse = (ops: unknown[]) => OpSchema.safeParse({ kind: 'batch', ops }).success

  it('aceita de 1 a 200 sub-ações de objeto (create, update, delete)', () => {
    expect(parse([{ kind: 'create', object: image }, { kind: 'update', id: 'x', patch: { x: 1 } }, del('y')])).toBe(true)
    expect(parse(Array.from({ length: BATCH_MAX }, (_, i) => del(`d${i}`)))).toBe(true)
  })

  it('create aceita `from` (pedaço de um traço apagado no mesmo lote)', () => {
    expect(parse([{ kind: 'create', object: image, from: 's1' }, del('s1')])).toBe(true)
  })

  it('recusa vazio, mais de 200, lote dentro de lote e ações que não são de objeto', () => {
    expect(parse([])).toBe(false)
    expect(parse(Array.from({ length: BATCH_MAX + 1 }, (_, i) => del(`d${i}`)))).toBe(false)
    expect(parse([{ kind: 'batch', ops: [del('a')] }])).toBe(false)
    expect(parse([{ kind: 'layerCreate', layer: { id: 'l1', name: 'Nova' } }])).toBe(false)
    expect(parse([{ kind: 'settingsUpdate', patch: {} }])).toBe(false)
    expect(parse([{ kind: 'turnNext' }])).toBe(false)
    expect(parse([{ kind: 'turnsOpen', open: true }])).toBe(false)
    expect(parse([{ kind: 'noteSet', objectId: 'a', text: 'x' }])).toBe(false)
    expect(parse([{ kind: 'memberRemove', clientId: 'c1', deleteItems: false }])).toBe(false)
    expect(parse([{ kind: 'memberUpdate', clientId: 'c1', patch: { nickname: 'Bia' } }])).toBe(false)
    expect(parse([{ kind: 'clearObjects', layerId: null, scope: 'drawings' }])).toBe(false)
  })

  it('recusa o mesmo id duas vezes (contraditório)', () => {
    expect(parse([del('a'), { kind: 'update', id: 'a', patch: { x: 1 } }])).toBe(false)
    expect(parse([{ kind: 'create', object: image }, { kind: 'create', object: image }])).toBe(false)
  })
})

describe('presença do arrasto em grupo', () => {
  const ok = (p: unknown) => ClientMessageSchema.safeParse({ t: 'presence', p }).success
  it('caixa com as camadas dos itens; fim sem dados', () => {
    expect(ok({ kind: 'groupDrag', x: 1, y: 2, width: 3, height: 4, layerIds: ['tokens'] })).toBe(true)
    expect(ok({ kind: 'groupDragEnd' })).toBe(true)
    expect(ok({ kind: 'groupDrag', x: 1, y: 2, width: 3, height: 4, layerIds: [] })).toBe(false)
    expect(ok({ kind: 'groupDrag', x: 1, y: 2, width: -3, height: 4, layerIds: ['tokens'] })).toBe(false)
  })
})

describe('mensagens do rascunho', () => {
  const key = 'b'.repeat(64)
  const ok = (m: unknown) => ClientMessageSchema.safeParse(m).success

  it('draftAdd aceita texto (aparado) e imagem; recusa texto vazio ou longo e chave inválida', () => {
    expect(ClientMessageSchema.parse({ t: 'draftAdd', reqId: 'd1', body: { kind: 'text', text: '  oi ' } })).toEqual({
      t: 'draftAdd', reqId: 'd1', body: { kind: 'text', text: 'oi' },
    })
    expect(ok({ t: 'draftAdd', reqId: 'd1', body: { kind: 'image', assetKey: key, width: 10, height: 20 } })).toBe(true)
    expect(ok({ t: 'draftAdd', reqId: 'd1', body: { kind: 'text', text: '   ' } })).toBe(false)
    expect(ok({ t: 'draftAdd', reqId: 'd1', body: { kind: 'text', text: 'x'.repeat(501) } })).toBe(false)
    expect(ok({ t: 'draftAdd', reqId: 'd1', body: { kind: 'image', assetKey: 'x', width: 10, height: 20 } })).toBe(false)
  })

  it('draftEdit e draftDelete exigem id válido; edição só com texto', () => {
    expect(ok({ t: 'draftEdit', reqId: 'd1', id: 'n_1', text: 'novo' })).toBe(true)
    expect(ok({ t: 'draftEdit', reqId: 'd1', id: 'n 1', text: 'novo' })).toBe(false)
    expect(ok({ t: 'draftEdit', reqId: 'd1', id: 'n_1', text: '' })).toBe(false)
    expect(ok({ t: 'draftDelete', reqId: 'd1', id: 'n_1' })).toBe(true)
    expect(ok({ t: 'draftDelete', reqId: 'd1', id: '' })).toBe(false)
  })

  it('readDraftReqId devolve o reqId das três mensagens do rascunho e null nas outras', () => {
    expect(readDraftReqId({ t: 'draftAdd', reqId: 'r1' })).toBe('r1')
    expect(readDraftReqId({ t: 'draftEdit', reqId: 'r2' })).toBe('r2')
    expect(readDraftReqId({ t: 'draftDelete', reqId: 'r3' })).toBe('r3')
    expect(readDraftReqId({ t: 'chatSend', reqId: 'r4' })).toBeNull()
    expect(readDraftReqId({ t: 'draftAdd' })).toBeNull()
    expect(DRAFT_LIMIT).toBe(300)
  })
})

describe('tokens', () => {
  const k1 = '1'.repeat(64)
  const k2 = '2'.repeat(64)
  const ok = (m: unknown) => ClientMessageSchema.safeParse(m).success
  const img = { id: 't1', type: 'image', layerId: 'tokens', x: 0, y: 0, width: 70, height: 70, rotation: 0, zIndex: 1 }

  it('imagem com token: assetKey precisa estar nas variações; 1 a 10 variações', () => {
    expect(NewObjectSchema.safeParse({ ...img, assetKey: k1, token: { ref: 'tk1', variants: [k1, k2] } }).success).toBe(true)
    expect(NewObjectSchema.safeParse({ ...img, assetKey: k1, token: { ref: 'tk1', variants: [k2] } }).success).toBe(false)
    expect(NewObjectSchema.safeParse({ ...img, assetKey: k1, token: { ref: 'tk1', variants: [] } }).success).toBe(false)
    expect(NewObjectSchema.safeParse({ ...img, assetKey: k1, token: { ref: 'tk1', variants: Array(11).fill(k1) } }).success).toBe(false)
    expect(NewObjectSchema.safeParse({ ...img, assetKey: k1 }).success).toBe(true)
  })

  it('objeto do mapa: token antigo com 10 imagens ainda é válido, 11 não', () => {
    const server = { ownerId: 'c', version: 1, updatedBy: 'c', control: { mode: 'list', clientIds: ['c'] } }
    const withVariants = (n: number) => ({ ...img, ...server, assetKey: k1, token: { ref: 'tk1', variants: Array(n).fill(k1) } })
    expect(TableObjectSchema.safeParse(withVariants(10)).success).toBe(true)
    expect(TableObjectSchema.safeParse(withVariants(11)).success).toBe(false)
  })

  it('reordenar e renomear variações', () => {
    expect(ok({ t: 'tokenVariantsReorder', reqId: 'r', tokenId: 'tk1', order: ['v1', 'v2'] })).toBe(true)
    expect(ok({ t: 'tokenVariantsReorder', reqId: 'r', tokenId: 'tk1', order: [] })).toBe(false)
    expect(ok({ t: 'tokenVariantsReorder', reqId: 'r', tokenId: 'tk1', order: Array.from({ length: 11 }, (_, i) => `v${i}`) })).toBe(false)
    expect(ok({ t: 'tokenVariantRename', reqId: 'r', tokenId: 'tk1', variantId: 'v1', name: 'Ferido' })).toBe(true)
    expect(ok({ t: 'tokenVariantRename', reqId: 'r', tokenId: 'tk1', variantId: 'v1', name: '' })).toBe(true)
    expect(ok({ t: 'tokenVariantRename', reqId: 'r', tokenId: 'tk1', variantId: 'v1', name: 'x'.repeat(33) })).toBe(false)
    expect(readDraftReqId({ t: 'tokenVariantRename', reqId: 'r7' })).toBe('r7')
  })

  it('patch aceita assetKey', () => {
    expect(ObjectPatchSchema.safeParse({ assetKey: k2 }).success).toBe(true)
    expect(ObjectPatchSchema.safeParse({ assetKey: 'x' }).success).toBe(false)
  })

  it('mensagens da biblioteca: moldura com cor e grossura 0..24', () => {
    expect(ok({ t: 'tokenAdd', reqId: 'r', assetKey: k1, frame: { color: '#ff0000', width: 6 } })).toBe(true)
    expect(ok({ t: 'tokenAdd', reqId: 'r', assetKey: k1, frame: { color: 'red', width: 6 } })).toBe(false)
    expect(ok({ t: 'tokenAdd', reqId: 'r', assetKey: k1, frame: { color: '#ff0000', width: 25 } })).toBe(false)
    expect(ok({ t: 'tokenVariantAdd', reqId: 'r', tokenId: 'tk1', assetKey: k2 })).toBe(true)
    expect(ok({ t: 'tokenVariantDelete', reqId: 'r', tokenId: 'tk1', variantId: 'v1' })).toBe(true)
    expect(ok({ t: 'tokenDelete', reqId: 'r', tokenId: 'tk1' })).toBe(true)
    expect(readDraftReqId({ t: 'tokenDelete', reqId: 'r9' })).toBe('r9')
    expect([TOKEN_LIMIT, TOKEN_VARIANT_LIMIT, TOKEN_VARIANT_STORED_MAX]).toEqual([100, 9, 10])
  })
})

describe('soundboard', () => {
  const ok = (m: unknown) => ClientMessageSchema.safeParse(m).success
  const valid = [
    { t: 'soundAdd', reqId: 's_1', assetKey: 'a'.repeat(64), name: 'Espada', folderId: 'f1' },
    { t: 'soundAdd', reqId: 's_1', assetKey: 'a'.repeat(64), name: 'Espada' },
    { t: 'soundUpdate', reqId: 's_1', soundId: 'x', name: 'Novo', volume: 50 },
    { t: 'soundDelete', reqId: 's_1', soundId: 'x' },
    { t: 'folderAdd', reqId: 's_1', name: 'Combate' },
    { t: 'folderUpdate', reqId: 's_1', folderId: 'f1', name: 'Nova', access: ['c1', 'c2'] },
    { t: 'folderDelete', reqId: 's_1', folderId: 'f1' },
    { t: 'folderSound', reqId: 's_1', folderId: 'f1', soundId: 'x', inFolder: true },
    { t: 'soundPlay', soundId: 'x' },
    { t: 'soundStopAll' },
  ]

  it('mensagens válidas passam', () => {
    for (const m of valid) expect(ok(m), JSON.stringify(m)).toBe(true)
  })

  it('nome vazio, só espaços ou com 41 caracteres é recusado', () => {
    for (const name of ['', ' '.repeat(3), 'x'.repeat(41)]) {
      expect(ok({ t: 'folderAdd', reqId: 'r', name })).toBe(false)
      expect(ok({ t: 'soundAdd', reqId: 'r', assetKey: 'a'.repeat(64), name })).toBe(false)
      expect(ok({ t: 'soundUpdate', reqId: 'r', soundId: 'x', name })).toBe(false)
      expect(ok({ t: 'folderUpdate', reqId: 'r', folderId: 'f', name })).toBe(false)
    }
  })

  it('nome de pasta: 13 caracteres é recusado, 12 é aceito', () => {
    expect(ok({ t: 'folderAdd', reqId: 'r', name: 'x'.repeat(13) })).toBe(false)
    expect(ok({ t: 'folderAdd', reqId: 'r', name: 'x'.repeat(12) })).toBe(true)
    expect(ok({ t: 'folderUpdate', reqId: 'r', folderId: 'f', name: 'x'.repeat(13) })).toBe(false)
    expect(ok({ t: 'folderUpdate', reqId: 'r', folderId: 'f', name: 'x'.repeat(12) })).toBe(true)
  })

  it('volume é inteiro de 0 a 100', () => {
    for (const volume of [101, -1, 50.5]) expect(ok({ t: 'soundUpdate', reqId: 'r', soundId: 'x', volume })).toBe(false)
    for (const volume of [0, 100]) expect(ok({ t: 'soundUpdate', reqId: 'r', soundId: 'x', volume })).toBe(true)
  })

  it('access tem no máximo 100 ids', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`)
    expect(ok({ t: 'folderUpdate', reqId: 'r', folderId: 'f', access: ids(100) })).toBe(true)
    expect(ok({ t: 'folderUpdate', reqId: 'r', folderId: 'f', access: ids(101) })).toBe(false)
  })

  it('readDraftReqId cobre as mensagens com reqId, não soundPlay', () => {
    expect(readDraftReqId({ t: 'folderSound', reqId: 's_1' })).toBe('s_1')
    expect(readDraftReqId({ t: 'soundAdd', reqId: 's_2' })).toBe('s_2')
    expect(readDraftReqId({ t: 'soundPlay', soundId: 'x' })).toBeNull()
  })
})
