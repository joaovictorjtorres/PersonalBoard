import { SOUND_MAX_SECONDS, SOUND_MASTER_DEFAULT_VOLUME } from '@mesa/shared'

export interface AudioLike {
  state: string
  currentTime: number
  resume(): Promise<void>
  decodeAudioData(b: ArrayBuffer): Promise<{ duration: number }>
  createBufferSource(): any
  createGain(): any
  destination: unknown
}

/** Toca sons pelo Web Audio: cada toque é uma fonte nova, vários podem soar juntos. */
export class SoundPlayer {
  private ctx: AudioLike | null = null
  private buffers = new Map<string, { duration: number }>()
  private loading = new Map<string, Promise<{ duration: number } | null>>()
  private active = new Set<any>()
  private generation = 0
  private master = SOUND_MASTER_DEFAULT_VOLUME
  private warned = false

  constructor(
    private makeCtx: () => AudioLike,
    private fetchBytes: (assetKey: string) => Promise<ArrayBuffer>,
    private onNeedsUnlock: () => void,
  ) {}

  private context(): AudioLike {
    return (this.ctx ??= this.makeCtx())
  }

  private load(key: string): Promise<{ duration: number } | null> {
    const have = this.buffers.get(key)
    if (have) return Promise.resolve(have)
    let p = this.loading.get(key)
    if (!p) {
      p = this.fetchBytes(key)
        .then((bytes) => this.context().decodeAudioData(bytes))
        .then((buf) => {
          this.buffers.set(key, buf)
          return buf
        })
        .catch(() => null)
        .finally(() => this.loading.delete(key))
      this.loading.set(key, p)
    }
    return p
  }

  preload(keys: string[]): void {
    for (const k of keys) void this.load(k)
  }

  setMasterVolume(v: number): void {
    this.master = Math.min(100, Math.max(0, v))
  }

  play(assetKey: string, volume: number): void {
    const gen = this.generation
    const ctx = this.context()
    if (ctx.state === 'suspended') {
      if (!this.warned) {
        this.warned = true
        this.onNeedsUnlock()
      }
      return
    }
    void this.load(assetKey).then((buf) => {
      if (!buf || gen !== this.generation || buf.duration > SOUND_MAX_SECONDS) return
      this.start(buf, volume)
    })
  }

  private start(buf: { duration: number }, volume: number): void {
    const ctx = this.context()
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    src.buffer = buf
    gain.gain.value = (volume / 100) * (this.master / 100)
    src.connect(gain)
    gain.connect(ctx.destination)
    this.active.add(src)
    src.onended = () => this.active.delete(src)
    src.start(0)
  }

  stopAll(): void {
    this.generation++
    for (const src of this.active) {
      try {
        src.stop()
      } catch {
        // já terminou
      }
    }
    this.active.clear()
  }

  unlock(): void {
    this.warned = false
    void this.context().resume().catch(() => {})
  }
}
