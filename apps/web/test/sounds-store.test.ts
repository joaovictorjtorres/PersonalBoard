import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYERS, DEFAULT_SETTINGS, type Member, type ServerMessage, type SoundboardView } from '@mesa/shared'
import type { WebSocketLike } from '../src/sync/SyncClient'
import { draftRejectText } from '../src/store/reducers'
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

const me: Member = { clientId: 'me', nickname: 'Eu', color: '#e6194b', role: 'gm', online: true }
const K = 'a'.repeat(64)
const view: SoundboardView = { sounds: [{ id: 's1', name: 'Som', assetKey: K, volume: 100, at: 1, by: 'me' }], folders: [] }
const welcome = (): ServerMessage => ({
  t: 'welcome', self: me,
  snapshot: { meta: { id: 'T', name: 'M' }, members: [me], layers: DEFAULT_LAYERS.slice(0, 3), objects: [], locks: [], notes: {}, settings: { grid: DEFAULT_SETTINGS.grid }, chat: [], soundboard: view, soundKeys: [K] },
})

function fakePlayer() {
  return { preload: vi.fn(), play: vi.fn(), stopAll: vi.fn(), setMasterVolume: vi.fn(), unlock: vi.fn(), retain: vi.fn() }
}

let player: ReturnType<typeof fakePlayer>
function connected() {
  const store = createTableStore('T', { createSocket: (url) => new FakeSocket(url), onDmReceived: () => {}, soundPlayer: () => player as any })
  store.getState().actions.connect('Eu')
  FakeSocket.all[0].onopen?.({})
  FakeSocket.all[0].receive(welcome())
  return store
}
const sent = () => FakeSocket.all[0].sent.filter((m) => typeof m === 'object')

beforeEach(() => {
  FakeSocket.all = []
  player = fakePlayer()
  const mem = new Map<string, string>()
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' } })
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
})
afterEach(() => vi.unstubAllGlobals())

describe('soundboard no store', () => {
  it('welcome e soundboard atualizam o estado e mandam baixar as chaves', () => {
    const store = connected()
    expect(store.getState().soundboard).toEqual(view)
    expect(store.getState().soundKeys).toEqual([K])
    expect(player.preload).toHaveBeenCalledWith([K])
    const K2 = 'b'.repeat(64)
    FakeSocket.all[0].receive({ t: 'soundboard', view: { sounds: [], folders: [] }, soundKeys: [K, K2] })
    expect(store.getState().soundboard.sounds).toEqual([])
    expect(player.preload).toHaveBeenLastCalledWith([K, K2])
  })
  it('soundPlayed toca e pisca o pad', () => {
    const store = connected()
    FakeSocket.all[0].receive({ t: 'soundPlayed', soundId: 's1', assetKey: K, volume: 70 })
    FakeSocket.all[0].receive({ t: 'soundPlayed', soundId: 's1', assetKey: K, volume: 70 })
    expect(player.play).toHaveBeenCalledWith(K, 70)
    expect(store.getState().soundPulse.s1).toBe(2)
    expect(store.getState().soundsReceived).toBe(2)
  })
  it('soundStopped para tudo e bloqueia por blockMs', () => {
    const store = connected()
    const before = performance.now()
    FakeSocket.all[0].receive({ t: 'soundStopped', blockMs: 5000 })
    expect(player.stopAll).toHaveBeenCalled()
    expect(store.getState().soundBlockedUntil).toBeGreaterThanOrEqual(before + 5000)
  })
  it('ações mandam as mensagens certas (reqId s_; tocar e parar sem reqId)', () => {
    const store = connected()
    const a = store.getState().actions
    a.playSound('s1')
    a.stopAllSounds()
    a.updateSound('s1', { name: 'X', volume: 50 })
    a.deleteSound('s1')
    a.setSoundInFolder('f1', 's1', true)
    a.addFolder('Pasta')
    a.updateFolder('f1', { name: 'Y' })
    a.deleteFolder('f1')
    const m = sent()
    expect(m[1]).toEqual({ t: 'soundPlay', soundId: 's1' })
    expect(m[2]).toEqual({ t: 'soundStopAll' })
    const rest = m.slice(3)
    expect(rest.map((x) => x.t)).toEqual(['soundUpdate', 'soundDelete', 'folderSound', 'folderAdd', 'folderUpdate', 'folderDelete'])
    expect(rest.every((x) => x.reqId.startsWith('s_'))).toBe(true)
    expect(rest[0]).toMatchObject({ soundId: 's1', name: 'X', volume: 50 })
    expect(rest[2]).toMatchObject({ folderId: 'f1', soundId: 's1', inFolder: true })
  })
  it('volume geral grava e vai para o player', () => {
    const store = connected()
    store.getState().actions.setSoundVolume(35)
    expect(localStorage.getItem('mesa:soundVolume')).toBe('35')
    expect(player.setMasterVolume).toHaveBeenCalledWith(35)
    expect(store.getState().soundVolume).toBe(35)
  })

  it('recusas de som têm texto próprio', () => {
    expect(draftRejectText('forbidden', 'sound')).toBe('Sem permissão')
    expect(draftRejectText('sounds_full', 'sound')).toBe('Limite de 300 sons')
    expect(draftRejectText('folders_full', 'sound')).toBe('Limite de 30 pastas')
    expect(draftRejectText('rate_limited', 'sound')).toBe('Devagar…')
    expect(draftRejectText('not_found', 'sound')).toBe('Som ou pasta não encontrado')
    expect(draftRejectText('invalid', 'sound')).toBe('Não foi possível salvar o som')
    expect(draftRejectText('invalid')).toBe('Não foi possível salvar a nota')
  })
  it('reject s_ vira aviso de som', () => {
    const store = connected()
    store.getState().actions.addFolder('P')
    const reqId = sent().at(-1).reqId
    FakeSocket.all[0].receive({ t: 'draftReject', reqId, reason: 'invalid' })
    expect(store.getState().toasts.at(-1)?.text).toBe('Não foi possível salvar o som')
  })

  it('upload em lote: no máximo 4 soundAdd por segundo', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('AudioContext', class { decodeAudioData = async () => ({ duration: 1 }); close = async () => {} })
      vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ assetKey: K }) }))
      const store = connected()
      const mk = (n: string) => ({ name: n, type: 'audio/mpeg', size: 10, arrayBuffer: async () => new ArrayBuffer(1) }) as unknown as File
      const done = store.getState().actions.uploadSounds([mk('a.mp3'), mk('b.mp3'), mk('c.mp3')], null)
      await vi.advanceTimersByTimeAsync(0)
      expect(sent().filter((m) => m.t === 'soundAdd')).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(260)
      expect(sent().filter((m) => m.t === 'soundAdd')).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(260)
      await done
      expect(sent().filter((m) => m.t === 'soundAdd')).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('soundboard no store: desbloqueio e retain', () => {
  it('playSound libera o áudio (unlock) antes de pedir o toque', () => {
    const store = connected()
    store.getState().actions.playSound('s1')
    expect(player.unlock).toHaveBeenCalled()
    expect(sent().some((m: any) => m.t === 'soundPlay')).toBe(true)
  })
  it('welcome e soundboard chamam retain com as chaves, mesmo vazias', () => {
    connected()
    expect(player.retain).toHaveBeenLastCalledWith([K])
    FakeSocket.all[0].receive({ t: 'soundboard', view: { sounds: [], folders: [] }, soundKeys: [] })
    expect(player.retain).toHaveBeenLastCalledWith([])
  })
})
