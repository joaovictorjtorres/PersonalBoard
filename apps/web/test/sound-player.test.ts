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
