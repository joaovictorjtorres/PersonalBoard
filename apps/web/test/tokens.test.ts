import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYERS, DEFAULT_SETTINGS, type Member, type TableObject, type TokenEntry, type ServerMessage } from '@mesa/shared'
import type { WebSocketLike } from '../src/sync/SyncClient'
import { reduceServer } from '../src/store/reducers'
import { makeInitialState, type TableState } from '../src/store/state'
import { createTableStore } from '../src/store/tableStore'
import { coverRect } from '../src/lib/tokenImage'

class FakeSocket implements WebSocketLike {
  static all: FakeSocket[] = []
  sent: any[] = []
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  constructor(public url: string) { FakeSocket.all.push(this) }
  send(data: string) { this.sent.push(data === 'ping' ? 'ping' : JSON.parse(data)) }
  close() { this.onclose?.({ code: 1000 }) }
  receive(msg: ServerMessage) { this.onmessage?.({ data: JSON.stringify(msg) }) }
}

const me: Member = { clientId: 'me', nickname: 'Eu', color: '#e6194b', role: 'player', online: true }

const welcome = (tokens?: TokenEntry[], objects: TableObject[] = [], grid = DEFAULT_SETTINGS.grid): ServerMessage => ({
  t: 'welcome',
  self: me,
  snapshot: { meta: { id: 'T', name: 'M' }, members: [me], layers: DEFAULT_LAYERS.slice(0, 3), objects, locks: [], notes: {}, settings: { grid }, chat: [], ...(tokens ? { tokens } : {}) },
})
const sent = () => FakeSocket.all[0].sent.filter((m) => typeof m === 'object')

function connected(objects: TableObject[] = [], grid = DEFAULT_SETTINGS.grid) {
  const store = createTableStore('T', { createSocket: (url) => new FakeSocket(url), onDmReceived: () => {} })
  store.getState().actions.connect('Eu')
  FakeSocket.all[0].onopen?.({})
  FakeSocket.all[0].receive(welcome([tk('tk1')], objects, grid))
  return store
}

beforeEach(() => {
  FakeSocket.all = []
  const mem = new Map<string, string>()
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' } })
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
})
afterEach(() => vi.unstubAllGlobals())


const K1 = '1'.repeat(64)
const K2 = '2'.repeat(64)
function tk(id: string, keys = [K1, K2]): TokenEntry {
  return { id, at: 1, frame: { color: '#ff0000', width: 6 }, variants: keys.map((k, i) => ({ id: `${id}_v${i}`, assetKey: k })) }
}
const placed: TableObject = {
  id: 'o1', type: 'image', layerId: 'tokens', assetKey: K1, token: { ref: 'tk1', variants: [K1, K2] },
  x: 0, y: 0, width: 70, height: 70, rotation: 0, zIndex: 1, ownerId: 'me', version: 1, updatedBy: 'me', control: { mode: 'all', clientIds: [] },
}

describe('coverRect', () => {
  it('cobre o quadrado (lado menor = size × zoom), centraliza e desloca', () => {
    expect(coverRect(200, 100, 256, 1, { x: 0, y: 0 })).toEqual({ x: -128, y: 0, width: 512, height: 256 })
    expect(coverRect(200, 100, 256, 2, { x: 10, y: -5 })).toEqual({ x: -374, y: -133, width: 1024, height: 512 })
    expect(coverRect(100, 100, 256, 1, { x: 0, y: 0 })).toEqual({ x: 0, y: 0, width: 256, height: 256 })
  })
})

describe('tokens no estado', () => {
  it('welcome substitui a biblioteca (sem o campo: vazia); token cria no fim ou substitui; tokenRemoved apaga', () => {
    let s = reduceServer(makeInitialState(), welcome([tk('a'), tk('b')]), 0)
    expect(s.tokens.map((t) => t.id)).toEqual(['a', 'b'])
    s = reduceServer(s, { t: 'token', entry: tk('c') }, 0)
    s = reduceServer(s, { t: 'token', entry: tk('a', [K2]) }, 0)
    expect(s.tokens.map((t) => [t.id, t.variants.length])).toEqual([['a', 1], ['b', 2], ['c', 2]])
    s = reduceServer(s, { t: 'tokenRemoved', id: 'b' }, 0)
    expect(s.tokens.map((t) => t.id)).toEqual(['a', 'c'])
    expect(reduceServer(s, welcome(), 0).tokens).toEqual([])
  })

  it('avisos dos limites dos tokens', () => {
    const s = reduceServer(makeInitialState(), welcome(), 0)
    const text = (reason: 'tokens_full' | 'variants_full' | 'invalid', reqId = 'k_1') =>
      reduceServer(s, { t: 'draftReject', reqId, reason }, 0).toasts.at(-1)?.text
    expect(text('tokens_full')).toBe('Limite de 100 tokens')
    expect(text('variants_full')).toBe('Limite de 9 variações')
    expect(text('invalid')).toBe('Não foi possível salvar o token')
    expect(text('invalid', 'd_1')).toBe('Não foi possível salvar a nota')
  })
})

describe('ações dos tokens', () => {
  it('placeToken cria imagem com o token (base, todas as variações), lado = grade, centrada no ponto, na camada ativa', () => {
    const store = connected()
    store.getState().actions.placeToken('tk1', { x: 100, y: 100 })
    const op = sent().find((m) => m.t === 'op')?.op
    expect(op.kind).toBe('create')
    expect(op.object).toMatchObject({ type: 'image', layerId: 'tokens', assetKey: K1, token: { ref: 'tk1', variants: [K1, K2] }, x: 65, y: 65, width: 70, height: 70 })
  })

  it('placeToken com encaixe ligado alinha à grade; token desconhecido não faz nada', () => {
    const store = connected([], { enabled: true, size: 50, snap: true })
    store.getState().actions.placeToken('nao', { x: 0, y: 0 })
    expect(sent().filter((m) => m.t === 'op')).toHaveLength(0)
    store.getState().actions.placeToken('tk1', { x: 62, y: 81 })
    const { object } = sent().find((m) => m.t === 'op').op
    expect([object.width, object.x % 50, object.y % 50]).toEqual([50, 0, 0])
  })

  it('setTokenVariant envia update de assetKey; a mesma imagem não envia nada', () => {
    const store = connected([placed])
    store.getState().actions.setTokenVariant('o1', K1)
    expect(sent().filter((m) => m.t === 'op')).toHaveLength(0)
    store.getState().actions.setTokenVariant('o1', K2)
    expect(sent().find((m) => m.t === 'op').op).toEqual({ kind: 'update', id: 'o1', patch: { assetKey: K2 } })
  })

  it('apagar token e variação mandam o pedido com reqId de token', () => {
    const store = connected()
    store.getState().actions.deleteTokenVariant('tk1', 'tk1_v1')
    store.getState().actions.deleteToken('tk1')
    const msgs = sent().filter((m) => String(m.t).startsWith('token'))
    expect(msgs).toMatchObject([
      { t: 'tokenVariantDelete', tokenId: 'tk1', variantId: 'tk1_v1' },
      { t: 'tokenDelete', tokenId: 'tk1' },
    ])
    expect(msgs.every((m) => m.reqId.startsWith('k_'))).toBe(true)
  })

  it('reordenar e renomear mandam o pedido com reqId de token', () => {
    const store = connected()
    store.getState().actions.reorderTokenVariants('tk1', ['v2', 'v1'])
    store.getState().actions.renameTokenVariant('tk1', 'v1', 'Ferido')
    const msgs = sent().filter((m) => String(m.t).startsWith('token'))
    expect(msgs).toMatchObject([
      { t: 'tokenVariantsReorder', tokenId: 'tk1', order: ['v2', 'v1'] },
      { t: 'tokenVariantRename', tokenId: 'tk1', variantId: 'v1', name: 'Ferido' },
    ])
    expect(msgs.every((m) => m.reqId.startsWith('k_'))).toBe(true)
  })
})
