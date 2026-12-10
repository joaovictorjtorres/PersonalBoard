import {
  GM_LAYER_ID,
  LOCK_TTL_MS,
  MEMBER_COLORS,
  MEMBER_RECENT_MS,
  ORPHAN_OWNER_ID,
  RollRequestSchema,
  TableObjectSchema,
  applyTurnOp,
  batchTargetsUnique,
  canControl,
  changedLayers,
  clearAllowed,
  clearTargets,
  insertLayer,
  isObjectOp,
  isTurnOp,
  mergePatch,
  mergeSettings,
  moveLayer,
  normalizeNickname,
  rollDice,
  type RollPreset,
  snapPatch,
  snapToGrid,
  uniformInt,
  type BatchOp,
  type ChatEntry,
  type DraftBody,
  type DraftEntry,
  type DraftRejectReason,
  DRAFT_LIMIT,
  SOUND_BLOCK_MS,
  SOUND_DEFAULT_VOLUME,
  SOUND_FOLDER_LIMIT,
  SOUND_LIMIT,
  type SoundEntry,
  type SoundboardView,
  TOKEN_LIMIT,
  TOKEN_VARIANT_LIMIT,
  type TokenEntry,
  type TokenFrame,
  type ClearObjectsOp,
  type Control,
  type KnownPlayer,
  type Layer,
  type LayerPatch,
  type LockInfo,
  type Member,
  type MemberPatch,
  type NewObject,
  type ObjectPatch,
  type Op,
  type RejectReason,
  type Role,
  type RollRequest,
  type SettingsPatch,
  type Snapshot,
  type TableObject,
  type TableSettings,
  type TurnOp,
  type Turns,
} from '@mesa/shared'
import { randomUint32 } from '../crypto'
import { StagedObjects, type ObjectTx } from './staged'
import type { StoredMember, TableStore } from './store'

export type SoundResult = { ok: true } | { ok: false; reason: DraftRejectReason }

export type LayerChange = { before: Layer | null; after: Layer }

/** `echo`: o servidor alterou o objeto (encaixe na grade); o autor também precisa recebê-lo. */
export interface ObjectChange {
  kind: 'object'
  before: TableObject | null
  after: TableObject | null
  echo?: true
}

/** O que mudou; o TableDO decide quem recebe o quê. */
export type OpEffect =
  | ObjectChange
  | { kind: 'layers'; changes: LayerChange[] }
  | { kind: 'layerRemoved'; layer: Layer }
  | { kind: 'note'; objectId: string; text: string }
  | { kind: 'memberRemoved'; clientId: string }
  | { kind: 'released'; objectId: string; clientId: string }
  | { kind: 'settings'; settings: TableSettings }
  | { kind: 'memberUpdated'; member: Member }
  /** Apagados em lote (clearObjects); cada pessoa recebe só os que enxerga. */
  | { kind: 'objectsRemoved'; objects: TableObject[] }
  /** Estado completo dos turnos; todos recebem (não há filtro por destinatário). */
  | { kind: 'turns'; turns: Turns }
  /** Lote (batch): as mudanças na ordem do lote; cada pessoa recebe num envio só o que enxerga. */
  | { kind: 'objects'; changes: ObjectChange[] }

export type OpResult =
  | { ok: true; duplicate: true; version: number }
  | { ok: true; duplicate: false; version: number; effects: OpEffect[] }
  | { ok: false; reason: RejectReason; current?: TableObject | null }

/** Resultado do apelido de quem entra com clientId desconhecido. */
export type NicknameMatch = { kind: 'none' } | { kind: 'taken' } | { kind: 'adopt'; clientId: string }

export type DraftResult = { ok: true; entry: DraftEntry } | { ok: false; reason: DraftRejectReason }
export type PlacedTokenChange = { before: TableObject; after: TableObject }
export type TokenResult = { ok: true; entry: TokenEntry; changes: PlacedTokenChange[] } | { ok: false; reason: DraftRejectReason }

/** Conteúdo de uma entrada do chat antes de o servidor dar id, hora e (na rolagem) o resultado. */
export type ChatBody =
  | { kind: 'message'; text: string }
  | { kind: 'image'; assetKey: string; width: number; height: number }
  | { kind: 'roll'; request: RollRequest; secret: boolean; preset?: RollPreset }

interface Lock {
  clientId: string
  role: Role
  expiresAt: number
}

const reject = (reason: RejectReason, current: TableObject | null): OpResult => ({ ok: false, reason, current })
// 'invalid' omite `current`: o cliente reverte para o `before` da operação pendente.
const rejectInvalid = (): OpResult => ({ ok: false, reason: 'invalid' })
const done = (version: number, ...effects: OpEffect[]): OpResult => ({ ok: true, duplicate: false, version, effects })

const toMember = (m: StoredMember, online: boolean): Member => ({
  clientId: m.clientId,
  nickname: m.nickname,
  color: m.color,
  role: m.role,
  online,
})

const touchesGeometry = (p: ObjectPatch) =>
  p.x !== undefined || p.y !== undefined || p.width !== undefined || p.height !== undefined

export class TableEngine {
  // Travas ficam só em memória: se o DO hibernar, elas somem — aceitável, pois expiram em 10 s.
  private locks = new Map<string, Lock>()

  /** Escrita direta no store; apagar leva junto a anotação e a trava. */
  private readonly direct: ObjectTx = {
    get: (id) => this.store.getObject(id),
    put: (object) => this.store.putObject(object),
    remove: (id) => {
      this.store.deleteObject(id)
      this.store.deleteNote(id)
      this.locks.delete(id)
    },
  }

  constructor(
    private store: TableStore,
    private now: () => number = Date.now,
    /** Gerador de uint32 dos dados; injetável nos testes. */
    private rng: () => number = randomUint32,
  ) {}

  private layer(id: string): Layer | null {
    return this.store.getLayers().find((l) => l.id === id) ?? null
  }

  canSeeLayer(role: Role, layerId: string): boolean {
    const layer = this.layer(layerId)
    return !!layer && (layer.visibility === 'all' || role === 'gm')
  }

  canEditLayer(role: Role, layerId: string): boolean {
    const layer = this.layer(layerId)
    return !!layer && this.canSeeLayer(role, layerId) && (!layer.locked || role === 'gm')
  }

  canSeeObject(role: Role, object: TableObject): boolean {
    return this.canSeeLayer(role, object.layerId)
  }

  canEditObject(clientId: string, role: Role, object: TableObject): boolean {
    return this.canEditLayer(role, object.layerId) && canControl(object, clientId, role)
  }

  /** Rolagem secreta: só o autor e os mestres. O resto: todos. */
  canSeeChat(viewerId: string, role: Role, entry: ChatEntry): boolean {
    return entry.kind !== 'roll' || !entry.secret || role === 'gm' || entry.authorId === viewerId
  }

  join(input: { clientId: string; nickname: string; role: Role; secretHash?: string }, online: Set<string>): Member {
    const existing = this.store.getMember(input.clientId)
    const usedByOthers = new Set(
      this.store
        .listMembers()
        .filter((m) => m.clientId !== input.clientId && online.has(m.clientId))
        .map((m) => m.color),
    )
    // Cor escolhida pelo mestre nunca é reatribuída, mesmo repetida.
    const color =
      existing && (existing.colorSetByGm || !usedByOthers.has(existing.color))
        ? existing.color
        : (MEMBER_COLORS.find((c) => !usedByOthers.has(c)) ?? MEMBER_COLORS[usedByOthers.size % MEMBER_COLORS.length])
    // Apelido definido pelo mestre vence o enviado no hello.
    const nickname = existing?.nicknameSetByGm ? existing.nickname : input.nickname
    const secretHash = input.secretHash ?? existing?.secretHash
    const stored: StoredMember = {
      clientId: input.clientId,
      nickname,
      role: input.role,
      color,
      lastSeenAt: this.now(),
      ...(secretHash ? { secretHash } : {}),
      ...(existing?.nicknameSetByGm ? { nicknameSetByGm: true } : {}),
      ...(existing?.colorSetByGm ? { colorSetByGm: true } : {}),
    }
    this.store.upsertMember(stored)
    return toMember(stored, true)
  }

  touchMember(clientId: string): void {
    const m = this.store.getMember(clientId)
    if (m) this.store.upsertMember({ ...m, lastSeenAt: this.now() })
  }

  /**
   * Apelido de alguém online: recusado. De jogador fora da mesa: assume esse membro (o visto por último,
   * se houver vários). O mestre nunca é assumido por apelido.
   */
  matchNickname(nickname: string, online: Set<string>): NicknameMatch {
    const key = normalizeNickname(nickname)
    const same = this.store.listMembers().filter((m) => normalizeNickname(m.nickname) === key)
    if (same.some((m) => online.has(m.clientId))) return { kind: 'taken' }
    const player = same.filter((m) => m.role === 'player').sort((a, b) => b.lastSeenAt - a.lastSeenAt)[0]
    return player ? { kind: 'adopt', clientId: player.clientId } : { kind: 'none' }
  }

  /** Membro mestre visto por último (o link de mestre num navegador novo volta a ser ele). */
  gmMember(): StoredMember | null {
    return this.store.listMembers().filter((m) => m.role === 'gm').sort((a, b) => b.lastSeenAt - a.lastSeenAt)[0] ?? null
  }

  /** "Já jogou aqui?": jogadores fora da mesa vistos nos últimos 7 dias, mais recentes primeiro. */
  knownPlayers(online: Set<string>): KnownPlayer[] {
    const now = this.now()
    return this.store
      .listMembers()
      .filter((m) => m.role === 'player' && !online.has(m.clientId) && now - m.lastSeenAt <= MEMBER_RECENT_MS)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((m) => ({ nickname: m.nickname, color: m.color }))
  }

  snapshot(role: Role, online: Set<string>, viewerId = ''): Snapshot {
    const meta = this.store.getMeta()!
    const now = this.now()
    return {
      meta: { id: meta.id, name: meta.name },
      members: this.store
        .listMembers()
        .filter((m) => online.has(m.clientId) || now - m.lastSeenAt <= MEMBER_RECENT_MS)
        .map((m) => toMember(m, online.has(m.clientId))),
      layers: this.store.getLayers().filter((l) => this.canSeeLayer(role, l.id)),
      objects: this.store.listObjects().filter((o) => this.canSeeObject(role, o)),
      locks: this.activeLocks().filter((l) => {
        const o = this.store.getObject(l.objectId)
        return !!o && this.canSeeObject(role, o)
      }),
      notes: role === 'gm' ? this.store.listNotes() : {},
      settings: this.store.getSettings(),
      chat: this.store.listChat().filter((e) => this.canSeeChat(viewerId, role, e)),
      turns: this.store.getTurns(),
      drafts: viewerId ? this.store.listDrafts(viewerId) : [],
      tokens: viewerId ? this.store.listTokens(viewerId) : [],
      soundboard: this.soundboardView(viewerId, role),
      soundKeys: this.store.listSoundKeys(),
      soundBlockMs: this.soundBlockRemaining(),
    }
  }

  // ---- Soundboard ----------------------------------------------------------

  /** Fim do bloqueio de sons (só em memória: some se a mesa reiniciar, o que é aceitável). */
  private soundBlockedUntil = 0

  soundBlockRemaining(): number {
    return Math.max(0, this.soundBlockedUntil - this.now())
  }

  soundboardView(viewerId: string, role: Role): SoundboardView {
    const sounds = this.store.listSounds()
    const folders = this.store.listSoundFolders()
    if (role === 'gm') {
      const players = this.store
        .listMembers()
        .filter((m) => m.role === 'player')
        .map((m) => ({ clientId: m.clientId, nickname: m.nickname, color: m.color }))
      return { sounds, folders, players }
    }
    const mine = folders.filter((f) => f.access.includes(viewerId))
    const ids = new Set(mine.flatMap((f) => f.soundIds))
    return {
      sounds: sounds.filter((s) => ids.has(s.id)),
      folders: mine.map((f) => ({ ...f, access: [] })),
    }
  }

  soundAdd(clientId: string, role: Role, assetKey: string, name: string, folderId?: string): SoundResult {
    const folder = folderId ? this.store.getSoundFolder(folderId) : null
    if (role !== 'gm' && !(folder && folder.access.includes(clientId))) return { ok: false, reason: 'forbidden' }
    if (folderId && !folder) return { ok: false, reason: 'not_found' }
    const clean = name.trim()
    if (!clean) return { ok: false, reason: 'invalid' }
    if (this.store.listSounds().length >= SOUND_LIMIT) return { ok: false, reason: 'sounds_full' }
    const sound: SoundEntry = { id: `snd_${crypto.randomUUID()}`, name: clean, assetKey, volume: SOUND_DEFAULT_VOLUME, at: this.now(), by: clientId }
    this.store.putSound(sound)
    if (folder) this.store.putSoundFolder({ ...folder, soundIds: [...folder.soundIds, sound.id] })
    return { ok: true }
  }

  soundUpdate(role: Role, soundId: string, patch: { name?: string; volume?: number }): SoundResult {
    if (role !== 'gm') return { ok: false, reason: 'forbidden' }
    const sound = this.store.getSound(soundId)
    if (!sound) return { ok: false, reason: 'not_found' }
    const next = { ...sound }
    if (patch.name !== undefined) {
      next.name = patch.name.trim()
      if (!next.name) return { ok: false, reason: 'invalid' }
    }
    if (patch.volume !== undefined) next.volume = patch.volume
    this.store.putSound(next)
    return { ok: true }
  }

  soundDelete(role: Role, soundId: string): SoundResult {
    if (role !== 'gm') return { ok: false, reason: 'forbidden' }
    if (!this.store.getSound(soundId)) return { ok: false, reason: 'not_found' }
    for (const f of this.store.listSoundFolders()) {
      if (f.soundIds.includes(soundId)) this.store.putSoundFolder({ ...f, soundIds: f.soundIds.filter((id) => id !== soundId) })
    }
    this.store.deleteSound(soundId)
    return { ok: true }
  }

  folderAdd(role: Role, name: string): SoundResult {
    if (role !== 'gm') return { ok: false, reason: 'forbidden' }
    const clean = name.trim()
    if (!clean) return { ok: false, reason: 'invalid' }
    if (this.store.listSoundFolders().length >= SOUND_FOLDER_LIMIT) return { ok: false, reason: 'folders_full' }
    this.store.putSoundFolder({ id: `sf_${crypto.randomUUID()}`, name: clean, soundIds: [], access: [] })
    return { ok: true }
  }

  folderUpdate(role: Role, folderId: string, patch: { name?: string; access?: string[] }): SoundResult {
    if (role !== 'gm') return { ok: false, reason: 'forbidden' }
    const folder = this.store.getSoundFolder(folderId)
    if (!folder) return { ok: false, reason: 'not_found' }
    const next = { ...folder }
    if (patch.name !== undefined) {
      next.name = patch.name.trim()
      if (!next.name) return { ok: false, reason: 'invalid' }
    }
    if (patch.access !== undefined) {
      const players = new Set(this.store.listMembers().filter((m) => m.role === 'player').map((m) => m.clientId))
      next.access = [...new Set(patch.access)].filter((id) => players.has(id))
    }
    this.store.putSoundFolder(next)
    return { ok: true }
  }

  folderDelete(role: Role, folderId: string): SoundResult {
    if (role !== 'gm') return { ok: false, reason: 'forbidden' }
    if (!this.store.getSoundFolder(folderId)) return { ok: false, reason: 'not_found' }
    this.store.deleteSoundFolder(folderId)
    return { ok: true }
  }

  folderSound(clientId: string, role: Role, folderId: string, soundId: string, inFolder: boolean): SoundResult {
    const folder = this.store.getSoundFolder(folderId)
    const sound = this.store.getSound(soundId)
    if (role !== 'gm') {
      if (inFolder || !folder || !folder.access.includes(clientId) || !sound || sound.by !== clientId) return { ok: false, reason: 'forbidden' }
    }
    if (!folder || !sound) return { ok: false, reason: 'not_found' }
    const has = folder.soundIds.includes(soundId)
    if (inFolder !== has) {
      const soundIds = inFolder ? [...folder.soundIds, soundId] : folder.soundIds.filter((id) => id !== soundId)
      this.store.putSoundFolder({ ...folder, soundIds })
    }
    return { ok: true }
  }

  /** Devolve o som a tocar, ou null se recusado (o mestre ignora bloqueio e pastas). */
  soundPlay(clientId: string, role: Role, soundId: string): SoundEntry | null {
    const sound = this.store.getSound(soundId)
    if (!sound) return null
    if (role === 'gm') return sound
    if (this.soundBlockRemaining() > 0) return null
    const allowed = this.store.listSoundFolders().some((f) => f.access.includes(clientId) && f.soundIds.includes(soundId))
    return allowed ? sound : null
  }

  soundStopAll(role: Role): boolean {
    if (role !== 'gm') return false
    this.soundBlockedUntil = this.now() + SOUND_BLOCK_MS
    return true
  }

  applyOp(clientId: string, role: Role, opId: string, op: Op, online: Set<string> = new Set()): OpResult {
    const duplicate = this.store.getAppliedOp(clientId, opId)
    if (duplicate !== null) return { ok: true, duplicate: true, version: duplicate }
    const result = this.execute(clientId, role, op, online)
    if (result.ok) this.store.recordAppliedOp(clientId, opId, result.version)
    return result
  }

  private execute(clientId: string, role: Role, op: Op, online: Set<string>): OpResult {
    // `from` (pedaço de um traço) só vale dentro de um lote que apaga o original.
    if (op.kind === 'create') return op.from === undefined ? this.create(clientId, role, op.object) : rejectInvalid()
    if (op.kind === 'update' || op.kind === 'delete') return this.change(clientId, role, op)
    if (op.kind === 'clearObjects') return this.clearObjects(clientId, role, op)
    if (op.kind === 'batch') return this.batch(clientId, role, op)
    // Camadas, anotações, membros e configurações: só o mestre.
    if (role !== 'gm') return reject('forbidden', null)
    if (isTurnOp(op)) return this.turnOp(op)
    switch (op.kind) {
      case 'layerCreate': return this.layerCreate(op.layer)
      case 'layerUpdate': return this.layerUpdate(op.id, op.patch)
      case 'layerDelete': return this.layerDelete(op.id)
      case 'layerMove': return this.layerMove(op.id, op.direction)
      case 'noteSet': return this.noteSet(op.objectId, op.text)
      case 'memberRemove': return this.memberRemove(op.clientId, op.deleteItems)
      case 'settingsUpdate': return this.settingsUpdate(op.patch)
      case 'memberUpdate': return this.memberUpdate(op.clientId, op.patch, online)
    }
  }

  /** `inherit`: dono e controle do traço original (pedaço criado num lote com `from`). */
  private create(
    clientId: string,
    role: Role,
    object: NewObject,
    tx: ObjectTx = this.direct,
    inherit?: Pick<TableObject, 'ownerId' | 'control'>,
  ): OpResult {
    if (!this.canEditLayer(role, object.layerId)) return reject('forbidden', null)
    const existing = tx.get(object.id)
    if (existing) return reject('exists', this.canSeeObject(role, existing) ? existing : null)
    // Encaixe só para imagens (mapa e tokens); traços e formas ficam onde foram soltos.
    const grid = this.store.getSettings().grid
    const snap = object.type === 'image' && grid.snap
    const placed = snap ? { ...object, ...snapToGrid(object, grid.size) } : object
    const after = {
      ...placed,
      control: inherit?.control ?? { mode: 'list', clientIds: [clientId] },
      ownerId: inherit?.ownerId ?? clientId,
      version: 1,
      updatedBy: clientId,
    } as TableObject
    tx.put(after)
    return done(1, { kind: 'object', before: null, after, ...(snap ? { echo: true as const } : {}) })
  }

  private change(
    clientId: string,
    role: Role,
    op: Extract<Op, { kind: 'update' | 'delete' }>,
    tx: ObjectTx = this.direct,
  ): OpResult {
    const before = tx.get(op.id)
    if (!before || !this.canSeeObject(role, before)) return reject('not_found', null)
    if (!this.canEditObject(clientId, role, before)) return reject('forbidden', before)
    if (this.lockHeldByOther(op.id, clientId)) return reject('locked', before)

    if (op.kind === 'delete') {
      tx.remove(op.id)
      return done(0, { kind: 'object', before, after: null })
    }

    const { patch } = op
    // Mudar controle ou camada é só do mestre — mesmo que o valor seja o atual.
    if ((patch.control !== undefined || patch.layerId !== undefined) && role !== 'gm') return reject('forbidden', before)
    if (patch.layerId !== undefined && !this.canEditLayer(role, patch.layerId)) return reject('forbidden', before)
    // Trocar a imagem só vale para token e só entre as variações dele.
    if (patch.assetKey !== undefined && (before.type !== 'image' || !before.token?.variants.includes(patch.assetKey))) return reject('forbidden', before)
    const grid = this.store.getSettings().grid
    const snap = before.type === 'image' && grid.snap && touchesGeometry(patch)
    const parsed = TableObjectSchema.safeParse({
      ...mergePatch(before, snap ? snapPatch(patch, grid.size) : patch),
      version: before.version + 1,
      updatedBy: clientId,
    })
    if (!parsed.success) return rejectInvalid()
    tx.put(parsed.data)
    return done(parsed.data.version, { kind: 'object', before, after: parsed.data, ...(snap ? { echo: true as const } : {}) })
  }

  /**
   * Apagar em lote. Objetos travados (sendo arrastados) por outra pessoa também saem: a limpeza é uma
   * decisão explícita, confirmada em um aviso, e esperar todas as travas a tornaria imprevisível. As travas
   * somem junto; quem arrastava recebe o objectsRemoved e o arrasto termina.
   */
  private clearObjects(clientId: string, role: Role, op: ClearObjectsOp): OpResult {
    const actor = { clientId, role }
    if (!clearAllowed(op, actor)) return reject('forbidden', null)
    // Camada específica oculta ou travada para o jogador: recusa (com null, essas camadas são puladas).
    if (op.layerId !== null && !this.canEditLayer(role, op.layerId)) return reject('forbidden', null)
    const removed = clearTargets(this.store.listObjects(), this.store.getLayers(), op, actor)
    for (const o of removed) {
      this.store.deleteObject(o.id)
      this.store.deleteNote(o.id)
      this.locks.delete(o.id)
    }
    return done(0, { kind: 'objectsRemoved', objects: removed })
  }

  /**
   * Lote atômico: cada sub-ação passa pelas regras de create/update/delete numa cópia de trabalho;
   * a primeira falha recusa tudo (nada muda). Id repetido no lote é contraditório → invalid.
   * `create … from: X` (pedaço de traço): o lote também apaga X, X existia antes do lote e os dois
   * são traços; o pedaço herda dono e controle de X (a permissão sobre X vem do `delete` de X) e, para
   * o jogador, fica na camada de X.
   */
  private batch(clientId: string, role: Role, op: BatchOp): OpResult {
    if (!batchTargetsUnique(op.ops)) return rejectInvalid()
    const deleted = new Set(op.ops.flatMap((sub) => (sub.kind === 'delete' ? [sub.id] : [])))
    const tx = new StagedObjects(this.direct)
    const changes: ObjectChange[] = []
    for (const sub of op.ops) {
      // O schema já garante; defesa para uma op que chegue por outro caminho.
      if (!isObjectOp(sub)) return rejectInvalid()
      let r: OpResult
      if (sub.kind !== 'create') r = this.change(clientId, role, sub, tx)
      else if (sub.from === undefined) r = this.create(clientId, role, sub.object, tx)
      else {
        if (!deleted.has(sub.from) || sub.object.type !== 'stroke') return rejectInvalid()
        const origin = this.store.getObject(sub.from)
        if (!origin || !this.canSeeObject(role, origin)) return { ok: false, reason: 'not_found' }
        if (origin.type !== 'stroke') return rejectInvalid()
        // Mudar de camada é só do mestre: o pedaço do jogador fica na camada do original.
        if (role !== 'gm' && sub.object.layerId !== origin.layerId) return { ok: false, reason: 'forbidden' }
        r = this.create(clientId, role, sub.object, tx, { ownerId: origin.ownerId, control: origin.control })
      }
      // `current` fala de um objeto só; o cliente volta o lote inteiro para o estado de antes.
      if (!r.ok) return { ok: false, reason: r.reason }
      if (!r.duplicate) for (const e of r.effects) if (e.kind === 'object') changes.push(e)
    }
    tx.commit()
    return done(0, { kind: 'objects', changes })
  }

  private saveLayers(before: Layer[], after: Layer[], extra: OpEffect[] = []): OpResult {
    const changes = changedLayers(before, after)
    for (const change of changes) this.store.putLayer(change.after)
    return done(0, { kind: 'layers', changes }, ...extra)
  }

  private layerCreate(input: { id: string; name: string }): OpResult {
    const layers = this.store.getLayers()
    if (layers.some((l) => l.id === input.id)) return reject('exists', null)
    return this.saveLayers(layers, insertLayer(layers, input))
  }

  private layerUpdate(id: string, patch: LayerPatch): OpResult {
    const layers = this.store.getLayers()
    const before = layers.find((l) => l.id === id)
    if (!before) return reject('not_found', null)
    if (id === GM_LAYER_ID && patch.visibility !== undefined) return reject('forbidden', null)
    const after: Layer = { ...before, ...patch }
    const hidden = before.visibility === 'all' && after.visibility === 'gm'
    const locked = !before.locked && after.locked
    const released = hidden || locked ? this.releasePlayerLocks(id) : []
    return this.saveLayers(layers, layers.map((l) => (l.id === id ? after : l)), released)
  }

  private layerDelete(id: string): OpResult {
    const layers = this.store.getLayers()
    const layer = layers.find((l) => l.id === id)
    if (!layer) return reject('not_found', null)
    const common = layers.filter((l) => l.id !== GM_LAYER_ID)
    if (id === GM_LAYER_ID || common.length <= 1) return reject('forbidden', null)
    for (const o of this.store.listObjects()) {
      if (o.layerId !== id) continue
      this.store.deleteObject(o.id)
      this.store.deleteNote(o.id)
      this.locks.delete(o.id)
    }
    this.store.deleteLayer(id)
    return done(0, { kind: 'layerRemoved', layer })
  }

  private layerMove(id: string, direction: 'up' | 'down'): OpResult {
    const layers = this.store.getLayers()
    if (!layers.some((l) => l.id === id)) return reject('not_found', null)
    const after = moveLayer(layers, id, direction)
    if (!after) return reject('forbidden', null)
    return this.saveLayers(layers, after)
  }

  private noteSet(objectId: string, text: string): OpResult {
    if (!this.store.getObject(objectId)) return reject('not_found', null)
    const value = text.trim() === '' ? '' : text
    this.store.setNote(objectId, value)
    return done(0, { kind: 'note', objectId, text: value })
  }

  /**
   * Excluir jogador (online ou offline). Apagar: some tudo o que ele criou, em todas as camadas.
   * Manter: o que ele criou fica sem autor e só do mestre; nos itens de outros, ele sai da lista de controle.
   * Travas de outros jogadores em itens que eles deixaram de controlar são soltas na hora.
   */
  private memberRemove(clientId: string, deleteItems: boolean): OpResult {
    const member = this.store.getMember(clientId)
    if (!member) return reject('not_found', null)
    if (member.role === 'gm') return reject('forbidden', null)
    this.store.deleteMember(clientId)
    this.store.deleteDraftsOf(clientId)
    this.store.deleteTokensOf(clientId)
    for (const f of this.store.listSoundFolders()) {
      if (f.access.includes(clientId)) this.store.putSoundFolder({ ...f, access: f.access.filter((id) => id !== clientId) })
    }
    const effects: OpEffect[] = [{ kind: 'memberRemoved', clientId }]
    const ownLocks = this.releaseAll(clientId)
    const removed: TableObject[] = []
    const changes: ObjectChange[] = []
    const lockReleases: OpEffect[] = []
    for (const o of this.store.listObjects()) {
      const owned = o.ownerId === clientId
      if (owned && deleteItems) {
        this.direct.remove(o.id)
        removed.push(o)
        continue
      }
      if (!owned && !o.control.clientIds.includes(clientId)) continue
      const clientIds = o.control.clientIds.filter((id) => id !== clientId)
      const control: Control =
        owned || (o.control.mode === 'list' && clientIds.length === 0) ? { mode: 'gm', clientIds: [] } : { ...o.control, clientIds }
      const after = { ...o, ...(owned ? { ownerId: ORPHAN_OWNER_ID } : {}), control, version: o.version + 1 } as TableObject
      this.store.putObject(after)
      const lock = this.locks.get(o.id)
      if (lock && !canControl(after, lock.clientId, lock.role)) {
        this.locks.delete(o.id)
        lockReleases.push({ kind: 'released', objectId: o.id, clientId: lock.clientId })
      }
      // `echo`: o mestre que pediu também recebe (ele não aplicou isto de forma otimista).
      changes.push({ kind: 'object', before: o, after, echo: true })
    }
    // Itens apagados não geram `released`: o `objectsRemoved` já some com eles (e não espalha ids que a pessoa não via).
    const removedIds = new Set(removed.map((o) => o.id))
    for (const objectId of ownLocks) if (!removedIds.has(objectId)) effects.push({ kind: 'released', objectId, clientId })
    effects.push(...lockReleases)
    if (changes.length > 0) effects.push({ kind: 'objects', changes })
    if (removed.length > 0) effects.push({ kind: 'objectsRemoved', objects: removed })
    return done(0, ...effects)
  }

  // Mudar o tamanho ou ligar o encaixe não move objetos existentes.
  private settingsUpdate(patch: SettingsPatch): OpResult {
    const settings = mergeSettings(this.store.getSettings(), patch)
    this.store.putSettings(settings)
    return done(0, { kind: 'settings', settings })
  }

  /** Estado atual dos turnos (o gateway reenvia quando a ação chega repetida). */
  turns(): Turns {
    return this.store.getTurns()
  }

  /** Turnos: regras puras do shared; a rolagem usa o mesmo sorteio imparcial dos dados. */
  private turnOp(op: TurnOp): OpResult {
    if (op.kind === 'turnAdd' && op.entry.tokenId) {
      const linked = this.store.getObject(op.entry.tokenId)
      if (!linked || linked.type !== 'image') return rejectInvalid()
    }
    const after = applyTurnOp(this.store.getTurns(), op, () => uniformInt(20, this.rng) + 1)
    if (!after) return rejectInvalid()
    this.store.putTurns(after)
    return done(0, { kind: 'turns', turns: after })
  }

  private memberUpdate(clientId: string, patch: MemberPatch, online: Set<string>): OpResult {
    const member = this.store.getMember(clientId)
    if (!member) return reject('not_found', null)
    const updated: StoredMember = {
      ...member,
      ...(patch.nickname !== undefined ? { nickname: patch.nickname, nicknameSetByGm: true } : {}),
      ...(patch.color !== undefined ? { color: patch.color, colorSetByGm: true } : {}),
    }
    this.store.upsertMember(updated)
    return done(0, { kind: 'memberUpdated', member: toMember(updated, online.has(clientId)) })
  }

  chatEntry(authorId: string, body: ChatBody): ChatEntry {
    const base = { id: crypto.randomUUID(), at: this.now(), authorId }
    switch (body.kind) {
      case 'message':
        return { ...base, kind: 'message', text: body.text }
      case 'image':
        return { ...base, kind: 'image', assetKey: body.assetKey, width: body.width, height: body.height }
      case 'roll': {
        // Defesa em profundidade: um dado inválido nunca pode chegar ao gerador (laço infinito = DO travado).
        const parsed = RollRequestSchema.safeParse(body.request)
        if (!parsed.success) throw new Error('invalid roll request')
        return { ...base, kind: 'roll', request: parsed.data, result: rollDice(parsed.data, this.rng, body.preset), secret: body.secret }
      }
    }
  }

  /** Rascunho: nota nova do próprio membro (até DRAFT_LIMIT). */
  draftAdd(clientId: string, body: DraftBody): DraftResult {
    if (this.store.countDrafts(clientId) >= DRAFT_LIMIT) return { ok: false, reason: 'full' }
    const entry: DraftEntry = { id: `n_${crypto.randomUUID()}`, at: this.now(), ...body }
    this.store.putDraft(clientId, entry)
    return { ok: true, entry }
  }

  /** Só nota de texto do próprio membro; mantém `at` e marca `editedAt`. */
  draftEdit(clientId: string, id: string, text: string): DraftResult {
    const current = this.store.getDraft(clientId, id)
    if (!current) return { ok: false, reason: 'not_found' }
    if (current.kind !== 'text') return { ok: false, reason: 'invalid' }
    const entry: DraftEntry = { ...current, text, editedAt: this.now() }
    this.store.putDraft(clientId, entry)
    return { ok: true, entry }
  }

  draftDelete(clientId: string, id: string): { ok: true } | { ok: false; reason: DraftRejectReason } {
    if (!this.store.getDraft(clientId, id)) return { ok: false, reason: 'not_found' }
    this.store.deleteDraft(clientId, id)
    return { ok: true }
  }

  /** Biblioteca de tokens: token novo do próprio membro (até TOKEN_LIMIT). */
  tokenAdd(clientId: string, assetKey: string, frame: TokenFrame): TokenResult {
    if (this.store.countTokens(clientId) >= TOKEN_LIMIT) return { ok: false, reason: 'tokens_full' }
    const entry: TokenEntry = { id: `k_${crypto.randomUUID()}`, at: this.now(), frame, variants: [{ id: `v_${crypto.randomUUID()}`, assetKey }] }
    this.store.putToken(clientId, entry)
    return { ok: true, entry, changes: [] }
  }

  tokenVariantAdd(clientId: string, tokenId: string, assetKey: string): TokenResult {
    const current = this.store.getToken(clientId, tokenId)
    if (!current) return { ok: false, reason: 'not_found' }
    // Mesma imagem de novo: nada muda (evita variação repetida).
    if (current.variants.some((v) => v.assetKey === assetKey)) return { ok: true, entry: current, changes: [] }
    if (current.variants.length >= TOKEN_VARIANT_LIMIT) return { ok: false, reason: 'variants_full' }
    const entry: TokenEntry = { ...current, variants: [...current.variants, { id: `v_${crypto.randomUUID()}`, assetKey }] }
    this.store.putToken(clientId, entry)
    return { ok: true, entry, changes: this.syncPlacedTokens(clientId, entry) }
  }

  /** A base (primeira) só sai apagando o token inteiro. */
  tokenVariantDelete(clientId: string, tokenId: string, variantId: string): TokenResult {
    const current = this.store.getToken(clientId, tokenId)
    if (!current || !current.variants.some((v) => v.id === variantId)) return { ok: false, reason: 'not_found' }
    if (current.variants.length <= 1) return { ok: false, reason: 'last_variant' }
    const entry: TokenEntry = { ...current, variants: current.variants.filter((v) => v.id !== variantId) }
    this.store.putToken(clientId, entry)
    return { ok: true, entry, changes: this.syncPlacedTokens(clientId, entry) }
  }

  /** Nova ordem (mesmos ids, sem faltar nem repetir); a primeira vira a base. Tokens no mapa mantêm a imagem. */
  tokenVariantsReorder(clientId: string, tokenId: string, order: string[]): TokenResult {
    const current = this.store.getToken(clientId, tokenId)
    if (!current) return { ok: false, reason: 'not_found' }
    const byId = new Map(current.variants.map((v) => [v.id, v]))
    if (order.length !== byId.size || new Set(order).size !== order.length || !order.every((id) => byId.has(id))) {
      return { ok: false, reason: 'invalid' }
    }
    const entry: TokenEntry = { ...current, variants: order.map((id) => byId.get(id)!) }
    this.store.putToken(clientId, entry)
    return { ok: true, entry, changes: this.syncPlacedTokens(clientId, entry) }
  }

  /** Nome só existe na biblioteca (o mapa guarda só as imagens); vazio tira o nome. */
  tokenVariantRename(clientId: string, tokenId: string, variantId: string, name: string): TokenResult {
    const current = this.store.getToken(clientId, tokenId)
    if (!current || !current.variants.some((v) => v.id === variantId)) return { ok: false, reason: 'not_found' }
    const trimmed = name.trim()
    const variants = current.variants.map((v) => {
      if (v.id !== variantId) return v
      const { name: _old, ...rest } = v
      return trimmed ? { ...rest, name: trimmed } : rest
    })
    const entry: TokenEntry = { ...current, variants }
    this.store.putToken(clientId, entry)
    return { ok: true, entry, changes: [] }
  }

  /** Apagar da biblioteca não mexe nos tokens já colocados. */
  tokenDelete(clientId: string, tokenId: string): { ok: true } | { ok: false; reason: DraftRejectReason } {
    if (!this.store.getToken(clientId, tokenId)) return { ok: false, reason: 'not_found' }
    this.store.deleteToken(clientId, tokenId)
    return { ok: true }
  }

  /**
   * Tokens que o dono colocou a partir de `entry` passam a ter as variações dela. Se a imagem atual saiu,
   * volta para a base. Tokens de outro dono com o mesmo `ref` ficam como estão.
   */
  private syncPlacedTokens(clientId: string, entry: TokenEntry): PlacedTokenChange[] {
    const variants = entry.variants.map((v) => v.assetKey)
    const changes: PlacedTokenChange[] = []
    for (const before of this.store.listObjects()) {
      if (before.type !== 'image' || before.ownerId !== clientId || before.token?.ref !== entry.id) continue
      const assetKey = variants.includes(before.assetKey) ? before.assetKey : variants[0]!
      const after: TableObject = { ...before, assetKey, token: { ref: entry.id, variants }, version: before.version + 1, updatedBy: clientId }
      this.store.putObject(after)
      changes.push({ before, after })
    }
    return changes
  }

  /** Só o canal da mesa é guardado; conversas privadas nunca passam por aqui. */
  appendTableChat(entry: ChatEntry): void {
    this.store.appendChat(entry)
  }

  private releasePlayerLocks(layerId: string): OpEffect[] {
    const out: OpEffect[] = []
    for (const [objectId, lock] of this.locks) {
      if (lock.role === 'gm' || this.store.getObject(objectId)?.layerId !== layerId) continue
      this.locks.delete(objectId)
      out.push({ kind: 'released', objectId, clientId: lock.clientId })
    }
    return out
  }

  grab(clientId: string, role: Role, objectId: string): boolean {
    const object = this.store.getObject(objectId)
    if (!object || !this.canSeeObject(role, object) || !this.canEditObject(clientId, role, object)) return false
    if (this.lockHeldByOther(objectId, clientId)) return false
    this.locks.set(objectId, { clientId, role, expiresAt: this.now() + LOCK_TTL_MS })
    return true
  }

  touchLock(clientId: string, objectId: string): boolean {
    const lock = this.locks.get(objectId)
    if (!lock || lock.clientId !== clientId || lock.expiresAt <= this.now()) return false
    const object = this.store.getObject(objectId)
    if (!object || !this.canSeeObject(lock.role, object) || !this.canEditObject(clientId, lock.role, object)) {
      this.locks.delete(objectId)
      return false
    }
    lock.expiresAt = this.now() + LOCK_TTL_MS
    return true
  }

  release(clientId: string, objectId: string): boolean {
    const lock = this.locks.get(objectId)
    if (!lock || lock.clientId !== clientId) return false
    this.locks.delete(objectId)
    return true
  }

  releaseAll(clientId: string): string[] {
    const released: string[] = []
    for (const [objectId, lock] of this.locks) {
      if (lock.clientId === clientId) {
        this.locks.delete(objectId)
        released.push(objectId)
      }
    }
    return released
  }

  activeLocks(): LockInfo[] {
    const now = this.now()
    const out: LockInfo[] = []
    for (const [objectId, lock] of this.locks) {
      if (lock.expiresAt > now) out.push({ objectId, clientId: lock.clientId })
      else this.locks.delete(objectId)
    }
    return out
  }

  private lockHeldByOther(objectId: string, clientId: string): boolean {
    const lock = this.locks.get(objectId)
    if (!lock) return false
    if (lock.expiresAt <= this.now()) {
      this.locks.delete(objectId)
      return false
    }
    return lock.clientId !== clientId
  }
}
