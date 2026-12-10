import {
  APPLIED_OPS_KEEP,
  CHAT_HISTORY_LIMIT,
  DEFAULT_SETTINGS,
  defaultTurns,
  type ChatEntry,
  type DraftEntry,
  type TokenEntry,
  type SoundEntry,
  type SoundFolder,
  type Layer,
  type TableObject,
  type TableSettings,
  type Turns,
} from '@mesa/shared'
import type { StoredMember, TableMeta, TableStore } from './store'

export class MemoryStore implements TableStore {
  private meta: TableMeta | null = null
  private layers: Layer[] = []
  private members = new Map<string, StoredMember>()
  private objects = new Map<string, TableObject>()
  private notes = new Map<string, string>()
  private applied = new Map<string, number>()
  private appliedOrder = new Map<string, string[]>()
  private settings: TableSettings = structuredClone(DEFAULT_SETTINGS)
  private chat: ChatEntry[] = []
  private turns: Turns = defaultTurns()
  private playerKeyHash: string | null = null
  /** clientId → notas em ordem de criação. */
  private drafts = new Map<string, DraftEntry[]>()
  private tokens = new Map<string, TokenEntry[]>()
  private sounds: SoundEntry[] = []
  private soundFolders: SoundFolder[] = []

  getMeta() { return this.meta }

  initTable(meta: TableMeta, layers: Layer[]) {
    this.meta = meta
    this.layers = layers.map((l) => ({ ...l }))
  }

  renameTable(name: string) {
    if (this.meta) this.meta = { ...this.meta, name }
  }

  getPlayerKeyHash(): string | null {
    return this.playerKeyHash
  }

  setPlayerKeyHash(hash: string): void {
    this.playerKeyHash = hash
  }

  setGmSecretHash(hash: string): void {
    if (this.meta) this.meta = { ...this.meta, gmSecretHash: hash }
  }

  getLayers() { return [...this.layers].sort((a, b) => a.order - b.order) }
  putLayer(layer: Layer) { this.layers = [...this.layers.filter((l) => l.id !== layer.id), { ...layer }] }
  deleteLayer(id: string) { this.layers = this.layers.filter((l) => l.id !== id) }
  getMember(clientId: string) { return this.members.get(clientId) ?? null }
  upsertMember(member: StoredMember) { this.members.set(member.clientId, { ...member }) }
  deleteMember(clientId: string) { this.members.delete(clientId) }
  listMembers() { return [...this.members.values()] }
  getObject(id: string) { return this.objects.get(id) ?? null }
  listObjects() { return [...this.objects.values()] }
  putObject(object: TableObject) { this.objects.set(object.id, object) }
  deleteObject(id: string) { this.objects.delete(id) }
  listNotes() { return Object.fromEntries(this.notes) }

  setNote(objectId: string, text: string) {
    if (text === '') this.notes.delete(objectId)
    else this.notes.set(objectId, text)
  }

  deleteNote(objectId: string) { this.notes.delete(objectId) }

  getAppliedOp(clientId: string, opId: string) {
    return this.applied.get(`${clientId}:${opId}`) ?? null
  }

  recordAppliedOp(clientId: string, opId: string, version: number) {
    this.applied.set(`${clientId}:${opId}`, version)
    const order = this.appliedOrder.get(clientId) ?? []
    order.push(opId)
    while (order.length > APPLIED_OPS_KEEP) this.applied.delete(`${clientId}:${order.shift()}`)
    this.appliedOrder.set(clientId, order)
  }

  getSettings() { return structuredClone(this.settings) }
  putSettings(settings: TableSettings) { this.settings = structuredClone(settings) }
  appendChat(entry: ChatEntry) { this.chat = [...this.chat, entry].slice(-CHAT_HISTORY_LIMIT) }
  listChat() { return [...this.chat] }
  listDrafts(clientId: string) { return [...(this.drafts.get(clientId) ?? [])] }
  getDraft(clientId: string, id: string) { return this.drafts.get(clientId)?.find((d) => d.id === id) ?? null }
  putDraft(clientId: string, entry: DraftEntry) {
    const list = this.drafts.get(clientId) ?? []
    const i = list.findIndex((d) => d.id === entry.id)
    this.drafts.set(clientId, i >= 0 ? list.map((d, j) => (j === i ? entry : d)) : [...list, entry])
  }
  deleteDraft(clientId: string, id: string) {
    const list = this.drafts.get(clientId)
    if (list) this.drafts.set(clientId, list.filter((d) => d.id !== id))
  }
  countDrafts(clientId: string) { return this.drafts.get(clientId)?.length ?? 0 }
  deleteDraftsOf(clientId: string) { this.drafts.delete(clientId) }
  listDraftImageKeys() { return [...this.drafts.values()].flat().flatMap((d) => (d.kind === 'image' ? [d.assetKey] : [])) }
  listTokens(clientId: string) { return [...(this.tokens.get(clientId) ?? [])] }
  getToken(clientId: string, id: string) { return this.tokens.get(clientId)?.find((t) => t.id === id) ?? null }
  putToken(clientId: string, entry: TokenEntry) {
    const list = this.tokens.get(clientId) ?? []
    const i = list.findIndex((t) => t.id === entry.id)
    this.tokens.set(clientId, i >= 0 ? list.map((t, j) => (j === i ? entry : t)) : [...list, entry])
  }
  deleteToken(clientId: string, id: string) {
    const list = this.tokens.get(clientId)
    if (list) this.tokens.set(clientId, list.filter((t) => t.id !== id))
  }
  countTokens(clientId: string) { return this.tokens.get(clientId)?.length ?? 0 }
  deleteTokensOf(clientId: string) { this.tokens.delete(clientId) }
  listTokenImageKeys() { return [...this.tokens.values()].flat().flatMap((t) => t.variants.map((v) => v.assetKey)) }

  listSounds() { return [...this.sounds] }
  getSound(id: string) { return this.sounds.find((s) => s.id === id) ?? null }
  putSound(s: SoundEntry) {
    const i = this.sounds.findIndex((x) => x.id === s.id)
    this.sounds = i >= 0 ? this.sounds.map((x, j) => (j === i ? s : x)) : [...this.sounds, s]
  }
  deleteSound(id: string) { this.sounds = this.sounds.filter((s) => s.id !== id) }
  listSoundFolders() { return [...this.soundFolders] }
  getSoundFolder(id: string) { return this.soundFolders.find((f) => f.id === id) ?? null }
  putSoundFolder(f: SoundFolder) {
    const i = this.soundFolders.findIndex((x) => x.id === f.id)
    this.soundFolders = i >= 0 ? this.soundFolders.map((x, j) => (j === i ? f : x)) : [...this.soundFolders, f]
  }
  deleteSoundFolder(id: string) { this.soundFolders = this.soundFolders.filter((f) => f.id !== id) }
  listSoundKeys() { return [...new Set(this.sounds.map((s) => s.assetKey))] }

  getTurns() { return structuredClone(this.turns) }
  putTurns(turns: Turns) { this.turns = structuredClone(turns) }
}
