import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYERS, DEFAULT_SETTINGS, type DraftEntry, type Member, type ServerMessage } from '@mesa/shared'
import type { WebSocketLike } from '../src/sync/SyncClient'
import { reduceServer } from '../src/store/reducers'
import { makeInitialState, type TableState } from '../src/store/state'
import { createTableStore } from '../src/store/tableStore'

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
const n = (id: string, text = id): DraftEntry => ({ id, at: 1, kind: 'text', text })
const welcome = (drafts?: DraftEntry[]): ServerMessage => ({
  t: 'welcome',
  self: me,
  snapshot: { meta: { id: 'T', name: 'M' }, members: [me], layers: DEFAULT_LAYERS.slice(0, 3), objects: [], locks: [], notes: {}, settings: DEFAULT_SETTINGS, chat: [], ...(drafts ? { drafts } : {}) },
})
const draftSent = () => FakeSocket.all[0].sent.filter((m) => typeof m === 'object' && String(m.t).startsWith('draft'))

function connected() {
  const store = createTableStore('T', { createSocket: (url) => new FakeSocket(url), onDmReceived: () => {} })
  store.getState().actions.connect('Eu')
  FakeSocket.all[0].onopen?.({})
  FakeSocket.all[0].receive(welcome([n('a')]))
  return store
}

beforeEach(() => {
  FakeSocket.all = []
  const mem = new Map<string, string>()
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' } })
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
})
afterEach(() => vi.unstubAllGlobals())

describe('rascunho no estado', () => {
  it('welcome substitui as notas; sem o campo fica vazio; pendentes são esquecidos', () => {
    let s = reduceServer({ ...makeInitialState(), draftPending: { r1: true } }, welcome([n('a'), n('b')]), 0)
    expect(s.drafts.map((d) => d.id)).toEqual(['a', 'b'])
    expect(s.draftPending).toEqual({})
    s = reduceServer(s, welcome(), 0)
    expect(s.drafts).toEqual([])
  })

  it('draft cria no fim ou substitui no lugar; draftRemoved apaga', () => {
    let s = reduceServer(makeInitialState(), welcome([n('a'), n('b')]), 0)
    s = reduceServer(s, { t: 'draft', entry: n('c') }, 0)
    s = reduceServer(s, { t: 'draft', entry: { ...n('a', 'editada'), editedAt: 5 } }, 0)
    expect(s.drafts.map((d) => (d.kind === 'text' ? d.text : ''))).toEqual(['editada', 'b', 'c'])
    s = reduceServer(s, { t: 'draftRemoved', id: 'b' }, 0)
    expect(s.drafts.map((d) => d.id)).toEqual(['a', 'c'])
  })

  it('draftReject mostra o aviso certo e esquece o pedido; draftAck só esquece', () => {
    let s: TableState = { ...reduceServer(makeInitialState(), welcome(), 0), draftPending: { r1: true, r2: true, r3: true } }
    s = reduceServer(s, { t: 'draftReject', reqId: 'r1', reason: 'full' }, 0)
    expect(s.toasts.at(-1)?.text).toBe('Rascunho cheio (300 notas). Apague alguma.')
    s = reduceServer(s, { t: 'draftReject', reqId: 'r2', reason: 'rate_limited' }, 0)
    expect(s.toasts.at(-1)?.text).toBe('Devagar…')
    s = reduceServer(s, { t: 'draftReject', reqId: 'r3', reason: 'not_found' }, 0)
    expect(s.toasts.at(-1)?.text).toBe('Não foi possível salvar a nota')
    s = reduceServer({ ...s, draftPending: { r4: true } }, { t: 'draftAck', reqId: 'r4' }, 0)
    expect(s.draftPending).toEqual({})
  })
})

describe('ações do rascunho', () => {
  it('addDraftText envia draftAdd aparado; vazio não envia', () => {
    const store = connected()
    expect(store.getState().actions.addDraftText('  oi  ')).toBe(true)
    expect(store.getState().actions.addDraftText('   ')).toBe(false)
    expect(draftSent()).toEqual([{ t: 'draftAdd', reqId: expect.any(String), body: { kind: 'text', text: 'oi' } }])
    expect(Object.keys(store.getState().draftPending)).toHaveLength(1)
  })

  it('editDraft envia draftEdit; texto vazio não envia; deleteDraft envia draftDelete', () => {
    const store = connected()
    expect(store.getState().actions.editDraft('a', ' novo ')).toBe(true)
    expect(store.getState().actions.editDraft('a', '  ')).toBe(false)
    store.getState().actions.deleteDraft('a')
    expect(draftSent()).toEqual([
      { t: 'draftEdit', reqId: expect.any(String), id: 'a', text: 'novo' },
      { t: 'draftDelete', reqId: expect.any(String), id: 'a' },
    ])
  })

  it('sem conexão: avisa e não envia', () => {
    const store = createTableStore('T', { createSocket: (url) => new FakeSocket(url) })
    expect(store.getState().actions.addDraftText('oi')).toBe(false)
    expect(store.getState().toasts.at(-1)?.text).toBe('Sem conexão. Aguarde reconectar')
  })
})
