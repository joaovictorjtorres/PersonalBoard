import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYERS, DEFAULT_SETTINGS, type Member, type ServerMessage } from '@mesa/shared'
import type { WebSocketLike } from '../src/sync/SyncClient'
import { createTableStore } from '../src/store/tableStore'

class FakeSocket implements WebSocketLike {
  static all: FakeSocket[] = []
  sent: any[] = []
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  constructor(public url: string) {
    FakeSocket.all.push(this)
  }
  send(data: string) { this.sent.push(data === 'ping' ? 'ping' : JSON.parse(data)) }
  close() { this.onclose?.({ code: 1000 }) }
  receive(msg: ServerMessage) { this.onmessage?.({ data: JSON.stringify(msg) }) }
}

const me: Member = { clientId: 'me', nickname: 'Eu', color: '#e6194b', role: 'player', online: true }
const bia: Member = { clientId: 'bia', nickname: 'Bia', color: '#3cb44b', role: 'player', online: true }
const welcome: ServerMessage = {
  t: 'welcome',
  self: me,
  snapshot: { meta: { id: 'T', name: 'M' }, members: [me, bia], layers: DEFAULT_LAYERS.slice(0, 3), objects: [], locks: [], notes: {}, settings: DEFAULT_SETTINGS, chat: [] },
}

const chatSent = () => FakeSocket.all[0].sent.filter((m) => typeof m === 'object' && ['chatSend', 'roll', 'chatImage'].includes(m.t))

function connected() {
  const store = createTableStore('T', { createSocket: (url) => new FakeSocket(url) })
  store.getState().actions.connect('Eu')
  FakeSocket.all[0].onopen?.({})
  FakeSocket.all[0].receive(welcome)
  return store
}

beforeEach(() => {
  FakeSocket.all = []
  const mem = new Map<string, string>()
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' } })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('ações de chat', () => {
  it('texto simples envia chatSend na aba ativa e registra o pedido', () => {
    const store = connected()
    expect(store.getState().status).toBe('open')
    expect(store.getState().actions.sendChatText('  oi  ')).toBe(true)
    const [m] = chatSent()
    expect(m).toMatchObject({ t: 'chatSend', channel: 'table', text: 'oi' })
    expect(store.getState().chatPending[m.reqId]).toBe('table')
  })

  it('/r 2d6+3 envia uma rolagem com o pedido interpretado, no canal da aba ativa', () => {
    const store = connected()
    store.getState().actions.openDm('bia')
    expect(store.getState().actions.sendChatText('/r 2d6+3')).toBe(true)
    const [m] = chatSent()
    expect(m).toMatchObject({ t: 'roll', channel: { dm: 'bia' }, secret: false, request: { die: 6, count: 2, bonus: 3, mode: 'normal' } })
    expect(store.getState().chatPending[m.reqId]).toEqual({ dm: 'bia' })
  })

  it('/r xx mostra o aviso e não envia nada', () => {
    const store = connected()
    expect(store.getState().actions.sendChatText('/r xx')).toBe(false)
    expect(store.getState().toasts.at(-1)?.text).toBe('Fórmula inválida. Ex.: /r 2d6+3')
    expect(chatSent()).toEqual([])
  })

  it('texto vazio não envia', () => {
    const store = connected()
    expect(store.getState().actions.sendChatText('   ')).toBe(false)
    expect(chatSent()).toEqual([])
  })

  it('sendRoll: secret só vale na Mesa; na conversa privada vai como false', () => {
    const store = connected()
    const request = { die: 20, count: 1, bonus: 0, mode: 'normal' } as const
    store.getState().actions.sendRoll(request, true)
    store.getState().actions.openDm('bia')
    store.getState().actions.sendRoll(request, true)
    const [a, b] = chatSent()
    expect(a).toMatchObject({ channel: 'table', secret: true })
    expect(b).toMatchObject({ channel: { dm: 'bia' }, secret: false })
  })

  it('em Privado sem pessoa escolhida: avisa "Escolha para quem enviar" e não envia', () => {
    const store = connected()
    store.getState().actions.selectChatView('private')
    expect(store.getState().actions.sendChatText('oi')).toBe(false)
    expect(chatSent()).toEqual([])
    expect(store.getState().toasts.at(-1)?.text).toBe('Escolha para quem enviar')
  })

  it('em Privado com a Bia escolhida: chatSend vai no canal { dm: "bia" }', () => {
    const store = connected()
    store.getState().actions.openDm('bia')
    store.getState().actions.sendChatText('oi')
    expect(chatSent()[0].channel).toEqual({ dm: 'bia' })
  })

  it('pessoa escolhida que saiu da mesa: avisa e não envia', () => {
    const store = connected()
    store.getState().actions.openDm('fantasma')
    expect(store.getState().actions.sendChatText('oi')).toBe(false)
    expect(chatSent()).toEqual([])
  })

  it('toca o aviso ao receber mensagem privada de outra pessoa, nunca da Mesa nem minha', () => {
    const beep = vi.fn()
    const store = createTableStore('T', { createSocket: (u) => new FakeSocket(u), onDmReceived: beep })
    store.getState().actions.connect('Eu')
    FakeSocket.all[0].onopen?.({})
    FakeSocket.all[0].receive(welcome)
    let n = 0
    const entry = (authorId: string) => ({ id: `e${n++}`, at: 0, authorId, kind: 'message' as const, text: 'x' })
    FakeSocket.all[0].receive({ t: 'chat', channel: 'table', entry: entry('bia') })
    FakeSocket.all[0].receive({ t: 'chat', channel: { dm: 'bia' }, entry: entry('me') })
    expect(beep).not.toHaveBeenCalled()
    FakeSocket.all[0].receive({ t: 'chat', channel: { dm: 'bia' }, entry: entry('bia') })
    expect(beep).toHaveBeenCalledTimes(1)
  })

  it('configuração do dado fica só na memória da aba (normalizada), sem localStorage', () => {
    const store = connected()
    expect(store.getState().diceConfig).toEqual({ die: 20, count: 1, bonus: 0, mode: 'normal', secret: false })
    store.getState().actions.setDiceConfig({ die: 4, count: 3, bonus: 2, mode: 'advantage', secret: false })
    expect(store.getState().diceConfig).toEqual({ die: 4, count: 3, bonus: 2, mode: 'normal', secret: false })
    expect(localStorage.getItem('mesa:dice')).toBeNull()
  })

  it('rollWithConfig rola com a configuração guardada (secreta só na Mesa)', () => {
    const store = connected()
    store.getState().actions.setDiceConfig({ die: 4, count: 1, bonus: 1, mode: 'advantage', secret: true })
    store.getState().actions.rollWithConfig()
    expect(chatSent()[0]).toMatchObject({ t: 'roll', channel: 'table', secret: true, request: { die: 4, count: 1, bonus: 1, mode: 'advantage' } })
    expect(chatSent()[0].preset).toBeUndefined()
  })

  it('sendRoll com preset envia o campo; sem preset não envia', () => {
    const store = connected()
    const d20 = { die: 20, count: 1, bonus: 0, mode: 'normal' } as const
    store.getState().actions.sendRoll(d20, false, [17])
    store.getState().actions.sendRoll(d20, false)
    expect(chatSent()[0].preset).toEqual([17])
    expect('preset' in chatSent()[1]).toBe(false)
  })

  it('sem conexão: avisa e não envia', async () => {
    const store = createTableStore('T', { createSocket: (url) => new FakeSocket(url) })
    expect(store.getState().actions.sendChatText('oi')).toBe(false)
    expect(store.getState().actions.sendRoll({ die: 20, count: 1, bonus: 0, mode: 'normal' }, false)).toBe(false)
    await store.getState().actions.sendChatImage(new Blob(['x'], { type: 'image/gif' }))
    expect(store.getState().toasts.at(-1)?.text).toBe('Sem conexão. Aguarde reconectar')
    expect(store.getState().chatPending).toEqual({})
    expect(FakeSocket.all).toEqual([])
  })
})
