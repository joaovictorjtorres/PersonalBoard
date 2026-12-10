import type { ChatEntry, DraftEntry, Layer, TokenEntry, Role, SoundEntry, SoundFolder, TableObject, TableSettings, Turns } from '@mesa/shared'

export interface TableMeta {
  id: string
  name: string
  gmSecretHash: string
  createdAt: number
}

export interface StoredMember {
  clientId: string
  nickname: string
  color: string
  role: Role
  lastSeenAt: number
  /** SHA-256 hex do clientSecret; ausente em membros gravados pelo M1. */
  secretHash?: string
  /** M3: o mestre definiu o apelido; o `hello` não o sobrescreve. */
  nicknameSetByGm?: boolean
  /** M3: o mestre definiu a cor; o `hello` não a reatribui. */
  colorSetByGm?: boolean
}

export interface TableStore {
  getMeta(): TableMeta | null
  initTable(meta: TableMeta, layers: Layer[]): void
  renameTable(name: string): void
  /** Hash da chave do link de jogador; null = mesa sem chave (antiga): entrada livre. */
  getPlayerKeyHash(): string | null
  setPlayerKeyHash(hash: string): void
  setGmSecretHash(hash: string): void
  getLayers(): Layer[]
  putLayer(layer: Layer): void
  deleteLayer(id: string): void
  getMember(clientId: string): StoredMember | null
  upsertMember(member: StoredMember): void
  deleteMember(clientId: string): void
  listMembers(): StoredMember[]
  getObject(id: string): TableObject | null
  listObjects(): TableObject[]
  putObject(object: TableObject): void
  deleteObject(id: string): void
  listNotes(): Record<string, string>
  /** Texto vazio apaga a anotação. */
  setNote(objectId: string, text: string): void
  deleteNote(objectId: string): void
  getAppliedOp(clientId: string, opId: string): number | null
  recordAppliedOp(clientId: string, opId: string, version: number): void
  /** Padrão quando nunca foi gravado; sempre devolve uma cópia. */
  getSettings(): TableSettings
  putSettings(settings: TableSettings): void
  /** Guarda a entrada e apaga as mais antigas além de CHAT_HISTORY_LIMIT. */
  appendChat(entry: ChatEntry): void
  /** Da mais antiga para a mais nova. */
  listChat(): ChatEntry[]
  /** Padrão (DEFAULT_TURNS) quando nunca foi gravado; sempre devolve uma cópia. */
  getTurns(): Turns
  putTurns(turns: Turns): void
  /** Rascunho do membro, em ordem de criação. */
  listDrafts(clientId: string): DraftEntry[]
  getDraft(clientId: string, id: string): DraftEntry | null
  /** Cria ou substitui pelo id (substituir mantém a posição). */
  putDraft(clientId: string, entry: DraftEntry): void
  /** Só apaga se a nota for desse membro. */
  deleteDraft(clientId: string, id: string): void
  countDrafts(clientId: string): number
  deleteDraftsOf(clientId: string): void
  /** Chaves das imagens de todos os rascunhos (limpeza de arquivos ao apagar a mesa). */
  listDraftImageKeys(): string[]
  /** Biblioteca de tokens por membro, em ordem de criação. */
  listTokens(clientId: string): TokenEntry[]
  getToken(clientId: string, id: string): TokenEntry | null
  putToken(clientId: string, entry: TokenEntry): void
  deleteToken(clientId: string, id: string): void
  countTokens(clientId: string): number
  deleteTokensOf(clientId: string): void
  /** Chaves de todas as variações de todas as bibliotecas (limpeza de arquivos). */
  listTokenImageKeys(): string[]
  /** Sons da mesa, em ordem de criação. */
  listSounds(): SoundEntry[]
  getSound(id: string): SoundEntry | null
  /** Cria ou substitui pelo id (substituir mantém a posição). */
  putSound(s: SoundEntry): void
  deleteSound(id: string): void
  /** Pastas de sons, em ordem de criação. */
  listSoundFolders(): SoundFolder[]
  getSoundFolder(id: string): SoundFolder | null
  putSoundFolder(f: SoundFolder): void
  deleteSoundFolder(id: string): void
  /** assetKey de todos os sons, sem repetir (limpeza de arquivos). */
  listSoundKeys(): string[]
}
