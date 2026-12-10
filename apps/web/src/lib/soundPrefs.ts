import { SOUND_MASTER_DEFAULT_VOLUME } from '@mesa/shared'

export const SOUND_VOLUME_KEY = 'mesa:soundVolume'

export function readSoundVolume(): number {
  try {
    const raw = localStorage.getItem(SOUND_VOLUME_KEY)
    if (raw === null || raw.trim() === '') return SOUND_MASTER_DEFAULT_VOLUME
    const n = Number(raw)
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : SOUND_MASTER_DEFAULT_VOLUME
  } catch {
    return SOUND_MASTER_DEFAULT_VOLUME
  }
}

export function writeSoundVolume(v: number): void {
  try {
    localStorage.setItem(SOUND_VOLUME_KEY, String(Math.round(Math.min(100, Math.max(0, v)))))
  } catch {
    // sem armazenamento: vale só nesta aba
  }
}
