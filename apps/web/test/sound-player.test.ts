import { describe, expect, it, vi } from 'vitest'
import { SoundPlayer, type AudioLike } from '../src/lib/soundPlayer'

function setup(opts: { state?: string; durations?: Record<string, number>; manual?: boolean } = {}) {
  const sources: { stop: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> }[] = []
  const gains: { gain: { value: number } }[] = []
  const ctx: AudioLike = {
    state: opts.state ?? 'running',
    currentTime: 0,
    resume: async () => { ctx.state = 'running' },
    decodeAudioData: async (b) => ({ duration: opts.durations?.[new TextDecoder().decode(b)] ?? 1 }),
    createBufferSource: () => {
      const s = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null }
      sources.push(s)
      return s
    },
    createGain: () => {
      const g = { gain: { value: 1 }, connect: vi.fn() }
      gains.push(g)
      return g
    },
    destination: {},
  }
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => (release = r))
  const fetchBytes = async (k: string) => {
    if (opts.manual) await gate
    return new TextEncoder().encode(k).buffer as ArrayBuffer
  }
  const onNeedsUnlock = vi.fn()
  const player = new SoundPlayer(() => ctx, fetchBytes, onNeedsUnlock)
  return { player, sources, gains, onNeedsUnlock, release, ctx }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('SoundPlayer', () => {
  it('cada toque cria uma fonte nova: dois toques seguidos tocam os dois', async () => {
    const t = setup()
    t.player.play('a', 100)
    t.player.play('a', 100)
    await tick()
    expect(t.sources).toHaveLength(2)
    expect(t.sources.every((s) => s.start.mock.calls.length === 1)).toBe(true)
  })
  it('ganho = volume do som × volume geral', async () => {
    const t = setup()
    t.player.setMasterVolume(50)
    t.player.play('a', 60)
    await tick()
    expect(t.gains[0]!.gain.value).toBeCloseTo(0.3)
  })
  it('som com mais de 30 s não toca', async () => {
    const t = setup({ durations: { long: 31 } })
    t.player.play('long', 100)
    await tick()
    expect(t.sources).toHaveLength(0)
  })
  it('toque durante o carregamento toca quando termina; stopAll antes cancela', async () => {
    const t = setup({ manual: true })
    t.player.play('a', 100)
    await tick()
    expect(t.sources).toHaveLength(0)
    t.release()
    await tick()
    expect(t.sources).toHaveLength(1)

    const u = setup({ manual: true })
    u.player.play('a', 100)
    u.player.stopAll()
    u.release()
    await tick()
    expect(u.sources).toHaveLength(0)
  })
  it('contexto suspenso: avisa uma vez só, não toca; depois de unlock toca', async () => {
    const t = setup({ state: 'suspended' })
    t.player.play('a', 100)
    t.player.play('a', 100)
    await tick()
    expect(t.onNeedsUnlock).toHaveBeenCalledTimes(1)
    expect(t.sources).toHaveLength(0)
    t.player.unlock()
    await tick()
    t.player.play('a', 100)
    await tick()
    expect(t.sources).toHaveLength(1)
  })
  it('depois de unlock, contexto ainda suspenso avisa de novo', async () => {
    const t = setup({ state: 'suspended' })
    t.ctx.resume = async () => {}
    t.player.play('a', 100)
    t.player.unlock()
    t.player.play('a', 100)
    await tick()
    expect(t.onNeedsUnlock).toHaveBeenCalledTimes(2)
  })
  it('stopAll para todas as fontes ativas', async () => {
    const t = setup()
    t.player.play('a', 100)
    t.player.play('b', 100)
    await tick()
    expect(t.sources).toHaveLength(2)
    t.player.stopAll()
    expect(t.sources.every((s) => s.stop.mock.calls.length === 1)).toBe(true)
  })
})

describe('SoundPlayer: desbloqueio, retain e cache de falhas', () => {
  it('unlock() antes do toque chegar libera o contexto: o som toca e não há aviso', async () => {
    const t = setup({ state: 'suspended' })
    t.player.unlock()
    t.player.play('a', 100)
    await tick()
    expect(t.sources).toHaveLength(1)
    expect(t.onNeedsUnlock).not.toHaveBeenCalled()
  })
  it('toque durante o resume em andamento espera e toca', async () => {
    const t = setup({ state: 'suspended' })
    t.ctx.resume = () => new Promise<void>((r) => setTimeout(() => { t.ctx.state = 'running'; r() }, 5))
    t.player.unlock()
    t.player.play('a', 100)
    await new Promise((r) => setTimeout(r, 20))
    expect(t.sources).toHaveLength(1)
    expect(t.onNeedsUnlock).not.toHaveBeenCalled()
  })
  it('retain() descarta buffers que saíram da lista (baixa de novo ao precisar)', async () => {
    const fetches: string[] = []
    const t = setup()
    const base = (t.player as any).fetchBytes as (k: string) => Promise<ArrayBuffer>
    ;(t.player as any).fetchBytes = (k: string) => (fetches.push(k), base(k))
    t.player.preload(['a', 'b'])
    await tick()
    t.player.retain(['a'])
    t.player.preload(['a', 'b'])
    await tick()
    expect(fetches).toEqual(['a', 'b', 'b'])
  })
  it('som de 31 s é decodificado uma vez só e não toca', async () => {
    let decodes = 0
    const t = setup({ durations: { big: 31 } })
    const dec = t.ctx.decodeAudioData
    t.ctx.decodeAudioData = (b) => (decodes++, dec(b))
    t.player.preload(['big'])
    await tick()
    t.player.play('big', 100)
    await tick()
    t.player.preload(['big'])
    await tick()
    expect(decodes).toBe(1)
    expect(t.sources).toHaveLength(0)
  })
  it('falha de decodificar fica marcada (não baixa de novo); retain limpa a marca', async () => {
    let fetches = 0
    const t = setup()
    ;(t.player as any).fetchBytes = async () => { fetches++; return new ArrayBuffer(1) }
    t.ctx.decodeAudioData = async () => { throw new Error('ilegível') }
    t.player.preload(['f'])
    await tick()
    t.player.preload(['f'])
    await tick()
    expect(fetches).toBe(1)
    t.player.retain([])
    t.player.preload(['f'])
    await tick()
    expect(fetches).toBe(2)
  })
  it('falha de rede não deixa o som mudo: o próximo toque tenta de novo e toca', async () => {
    const t = setup()
    const ok = (t.player as any).fetchBytes as (k: string) => Promise<ArrayBuffer>
    let calls = 0
    ;(t.player as any).fetchBytes = (k: string) => (++calls === 1 ? Promise.reject(new Error('rede')) : ok(k))
    t.player.preload(['a'])
    await tick()
    expect(t.sources).toHaveLength(0)
    t.player.play('a', 100)
    await tick()
    expect(calls).toBe(2)
    expect(t.sources).toHaveLength(1)
  })
  it('áudio de 31 s não fica no cache de buffers e é decodificado uma vez só', async () => {
    let decodes = 0
    const t = setup({ durations: { big: 31 } })
    const dec = t.ctx.decodeAudioData
    t.ctx.decodeAudioData = (b) => (decodes++, dec(b))
    t.player.preload(['big'])
    await tick()
    t.player.preload(['big'])
    t.player.play('big', 100)
    await tick()
    expect((t.player as any).buffers.has('big')).toBe(false)
    expect(decodes).toBe(1)
    expect(t.sources).toHaveLength(0)
  })
})
