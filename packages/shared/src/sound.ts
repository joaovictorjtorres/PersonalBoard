export interface SoundEntry {
  id: string
  name: string
  assetKey: string
  /** Inteiro de 0 a 100. */
  volume: number
  at: number
  /** clientId de quem enviou. */
  by: string
}

export interface SoundFolder {
  id: string
  name: string
  soundIds: string[]
  /** clientIds de jogadores com acesso. O jogador recebe sempre `[]`. */
  access: string[]
}

export interface SoundPlayerInfo {
  clientId: string
  nickname: string
  color: string
}

export interface SoundboardView {
  sounds: SoundEntry[]
  folders: SoundFolder[]
  /** Só o mestre recebe. */
  players?: SoundPlayerInfo[]
}

export const EMPTY_SOUNDBOARD: SoundboardView = { sounds: [], folders: [] }
