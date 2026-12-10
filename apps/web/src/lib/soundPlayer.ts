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
  /** Chaves que não decodificam ou passam de SOUND_MAX_SECONDS: não baixa nem decodifica de novo. */
  private failed = new Set<string>()
  private keep: Set<string> | null = null
  private resuming: Promise<void> | null = null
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
    if (this.failed.has(key)) return Promise.resolve(null)
    let p = this.loading.get(key)
    if (!p) {
      const markFailed = () => {
        if (!this.keep || this.keep.has(key)) this.failed.add(key)
      }
      p = this.fetchBytes(key)
        .then(
          (bytes) =>
            this.context()
              .decodeAudioData(bytes)
              .then((buf) => {
                if (buf.duration > SOUND_MAX_SECONDS) {
                  markFailed()
                  return null
                }
                if (!this.keep || this.keep.has(key)) this.buffers.set(key, buf)
                return buf
              })
              .catch(() => {
                markFailed() // áudio ilegível: baixar de novo não adianta
                return null
              }),
          () => null, // rede ou HTTP: não marca, o próximo toque ou carregamento tenta de novo
        )
        .finally(() => this.loading.delete(key))
      this.loading.set(key, p)
    }
    return p
  }

  preload(keys: string[]): void {
    for (const k of keys) void this.load(k)
  }

  /** Esquece buffers e falhas de chaves que não estão mais na lista. */
  retain(keys: string[]): void {
    const keep = (this.keep = new Set(keys))
    for (const k of [...this.buffers.keys()]) if (!keep.has(k)) this.buffers.delete(k)
    for (const k of [...this.failed]) if (!keep.has(k)) this.failed.delete(k)
  }

  setMasterVolume(v: number): void {
    this.master = Math.min(100, Math.max(0, v))
  }

  play(assetKey: string, volume: number): void {
    const gen = this.generation
    const ctx = this.context()
    if (ctx.state === 'suspended' && this.resuming) {
      // Um desbloqueio já está em andamento: espera terminar e toca.
      void this.resuming.then(() => {
        if (gen !== this.generation) return
        if (ctx.state !== 'suspended') this.play(assetKey, volume)
        else if (!this.warned) {
          this.warned = true
          this.onNeedsUnlock()
        }
      })
      return
    }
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
    const p: Promise<void> = this.context()
      .resume()
      .catch(() => {})
      .finally(() => {
        if (this.resuming === p) this.resuming = null
      })
    this.resuming = p
  }
}
