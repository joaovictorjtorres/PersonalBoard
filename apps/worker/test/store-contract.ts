import { expect } from 'vitest'
import { CHAT_HISTORY_LIMIT, DEFAULT_LAYERS, DEFAULT_SETTINGS, DEFAULT_TURNS, type Turns } from '@mesa/shared'
import type { TableStore } from '../src/engine/store'

/** Verificações síncronas válidas para qualquer TableStore recém-criado. */
export function checkStoreContract(store: TableStore): void {
  store.initTable({ id: 'T', name: 'Mesa', gmSecretHash: 'h', createdAt: 0 }, DEFAULT_LAYERS)

  store.putLayer({ id: 'nova', name: 'Nova camada', order: 3, visibility: 'all', locked: false })
  store.putLayer({ ...DEFAULT_LAYERS[3], order: 4 })
  expect(store.getLayers().map((l) => `${l.id}:${l.order}`)).toEqual(['map:0', 'tokens:1', 'drawings:2', 'nova:3', 'gm:4'])
  store.putLayer({ id: 'nova', name: 'Renomeada', order: 3, visibility: 'gm', locked: true })
  expect(store.getLayers().find((l) => l.id === 'nova')).toEqual({ id: 'nova', name: 'Renomeada', order: 3, visibility: 'gm', locked: true })
  store.deleteLayer('nova')
  expect(store.getLayers().map((l) => l.id)).toEqual(['map', 'tokens', 'drawings', 'gm'])

  store.setNote('o1', 'segredo')
  store.setNote('o2', 'outra')
  store.setNote('o2', 'outra editada')
  expect(store.listNotes()).toEqual({ o1: 'segredo', o2: 'outra editada' })
  store.setNote('o1', '')
  store.deleteNote('o2')
  expect(store.listNotes()).toEqual({})

  store.upsertMember({ clientId: 'A', nickname: 'Ana', color: '#e6194b', role: 'player', lastSeenAt: 1 })
  store.deleteMember('A')
  expect(store.getMember('A')).toBeNull()
  expect(store.listMembers()).toEqual([])

  // M3 — configurações
  expect(store.getSettings()).toEqual(DEFAULT_SETTINGS)
  store.putSettings({ grid: { enabled: true, size: 50, snap: true } })
  expect(store.getSettings()).toEqual({ grid: { enabled: true, size: 50, snap: true } })
  store.getSettings().grid.size = 999 // o retorno é cópia: mexer nele não altera o guardado
  expect(store.getSettings().grid.size).toBe(50)

  // M3 — chat: só as últimas 200, da mais antiga para a mais nova
  expect(store.listChat()).toEqual([])
  for (let i = 0; i < CHAT_HISTORY_LIMIT + 5; i++) {
    store.appendChat({ id: `m${i}`, at: i, authorId: 'A', kind: 'message', text: `t${i}` })
  }
  const chat = store.listChat()
  expect(chat).toHaveLength(CHAT_HISTORY_LIMIT)
  expect(chat[0]).toEqual({ id: 'm5', at: 5, authorId: 'A', kind: 'message', text: 't5' })
  expect(chat.at(-1)?.id).toBe('m204')

  // M3 — marcas do mestre no membro
  store.upsertMember({ clientId: 'B', nickname: 'Bia', color: '#3cb44b', role: 'player', lastSeenAt: 1, nicknameSetByGm: true, colorSetByGm: true })
  expect(store.getMember('B')).toMatchObject({ nicknameSetByGm: true, colorSetByGm: true })

  // Turnos: padrão, gravação inteira e retorno em cópia
  expect(store.getTurns()).toEqual(DEFAULT_TURNS)
  const turns: Turns = {
    open: true, phase: 'combat', round: 3, currentId: 'b',
    entries: [
      { id: 'a', name: 'Ana', tokenId: null, initiative: 12 },
      { id: 'b', name: 'Goblin', tokenId: 'tok1', initiative: 7 },
    ],
  }
  store.putTurns(turns)
  expect(store.getTurns()).toEqual(turns)
  store.getTurns().entries.pop()
  expect(store.getTurns().entries).toHaveLength(2)
  store.renameTable('Outra mesa')
  expect(store.getMeta()?.name).toBe('Outra mesa')
  expect(store.getPlayerKeyHash()).toBeNull()
  store.setPlayerKeyHash('k1')
  store.setPlayerKeyHash('k2')
  expect(store.getPlayerKeyHash()).toBe('k2')
  store.setGmSecretHash('novo')
  expect(store.getMeta()?.gmSecretHash).toBe('novo')

  // Rascunho: por membro, em ordem de criação; substituir mantém a posição
  const k = 'c'.repeat(64)
  expect(store.listDrafts('A')).toEqual([])
  store.putDraft('A', { id: 'n1', at: 1, kind: 'text', text: 'um' })
  store.putDraft('A', { id: 'n2', at: 2, kind: 'image', assetKey: k, width: 4, height: 5 })
  store.putDraft('B', { id: 'n3', at: 3, kind: 'text', text: 'da Bia' })
  store.putDraft('A', { id: 'n1', at: 1, editedAt: 9, kind: 'text', text: 'um editado' })
  expect(store.listDrafts('A').map((d) => d.id)).toEqual(['n1', 'n2'])
  expect(store.getDraft('A', 'n1')).toEqual({ id: 'n1', at: 1, editedAt: 9, kind: 'text', text: 'um editado' })
  expect(store.getDraft('A', 'n3')).toBeNull()
  expect(store.countDrafts('A')).toBe(2)
  expect(store.listDraftImageKeys()).toEqual([k])
  store.deleteDraft('A', 'n3') // de outro dono: nada muda
  expect(store.countDrafts('B')).toBe(1)
  store.deleteDraft('A', 'n1')
  expect(store.listDrafts('A').map((d) => d.id)).toEqual(['n2'])
  store.deleteDraftsOf('A')
  expect(store.listDrafts('A')).toEqual([])
  expect(store.listDraftImageKeys()).toEqual([])
  expect(store.listDrafts('B')).toEqual([{ id: 'n3', at: 3, kind: 'text', text: 'da Bia' }])

  // Tokens: biblioteca por membro, em ordem de criação
  const t1 = { id: 'tk1', at: 1, frame: { color: '#ff0000', width: 6 }, variants: [{ id: 'v1', assetKey: '1'.repeat(64) }] }
  const t2 = { id: 'tk2', at: 2, frame: { color: '#00ff00', width: 0 }, variants: [{ id: 'v2', assetKey: '2'.repeat(64) }] }
  expect(store.listTokens('A')).toEqual([])
  store.putToken('A', t1)
  store.putToken('A', t2)
  store.putToken('B', { ...t1, id: 'tk3' })
  store.putToken('A', { ...t1, variants: [...t1.variants, { id: 'v9', assetKey: '9'.repeat(64) }] })
  expect(store.listTokens('A').map((t) => t.id)).toEqual(['tk1', 'tk2'])
  expect(store.getToken('A', 'tk1')?.variants).toHaveLength(2)
  expect(store.getToken('A', 'tk3')).toBeNull()
  expect(store.countTokens('A')).toBe(2)
  expect([...new Set(store.listTokenImageKeys())].sort()).toEqual(['1'.repeat(64), '2'.repeat(64), '9'.repeat(64)])
  store.deleteToken('A', 'tk3')
  expect(store.countTokens('B')).toBe(1)
  store.deleteToken('A', 'tk2')
  expect(store.listTokens('A').map((t) => t.id)).toEqual(['tk1'])
  store.deleteTokensOf('A')
  expect(store.listTokens('A')).toEqual([])
  expect(store.listTokens('B').map((t) => t.id)).toEqual(['tk3'])

  // sons e pastas: ordem de criação, substituir mantém a posição, apagar, chaves sem repetir
  checkSoundsAndFolders(store)
}

function checkSoundsAndFolders(store: TableStore): void {
  const s = (id: string, key: string) => ({ id, name: id, assetKey: key.repeat(64), volume: 80, at: 1, by: 'A' })
  const sA = s('s1', 'a')
  const sB = s('s2', 'b')
  const sC = s('s3', 'a')
  expect(store.listSounds()).toEqual([])
  store.putSound(sA)
  store.putSound(sB)
  store.putSound(sC)
  store.putSound({ ...sA, name: 'editado' })
  expect(store.listSounds().map((x) => x.id)).toEqual(['s1', 's2', 's3'])
  expect(store.getSound('s1')?.name).toBe('editado')
  expect(store.getSound('nada')).toBeNull()
  expect(store.listSoundKeys().sort()).toEqual(['a'.repeat(64), 'b'.repeat(64)])
  store.deleteSound('s2')
  expect(store.listSounds().map((x) => x.id)).toEqual(['s1', 's3'])
  expect(store.listSoundKeys()).toEqual(['a'.repeat(64)])

  const f1 = { id: 'f1', name: 'Combate', soundIds: ['s1'], access: [] }
  const f2 = { id: 'f2', name: 'Clima', soundIds: [], access: ['A'] }
  const f3 = { id: 'f3', name: 'Taverna', soundIds: ['s3'], access: [] }
  expect(store.listSoundFolders()).toEqual([])
  store.putSoundFolder(f1)
  store.putSoundFolder(f2)
  store.putSoundFolder(f3)
  store.putSoundFolder({ ...f1, name: 'Batalha' })
  expect(store.listSoundFolders().map((x) => x.id)).toEqual(['f1', 'f2', 'f3'])
  expect(store.getSoundFolder('f1')?.name).toBe('Batalha')
  expect(store.getSoundFolder('nada')).toBeNull()
  store.deleteSoundFolder('f2')
  expect(store.listSoundFolders().map((x) => x.id)).toEqual(['f1', 'f3'])
}
