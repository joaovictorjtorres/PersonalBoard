import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TURNS, type NewObject, type Op, type TokenEntry } from '@mesa/shared'
import { SqlStore } from '../src/engine/sql-store'
import { LOCAL, TestClient, createTable, playerKeyOf, tokenObject } from './helpers'

const SELF = exports.default

describe('TableDO', () => {
  it('mestre recebe 4 camadas; jogador 3; segredo errado vira jogador', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const { welcome: w1 } = await gm.hello('Mestre', { gmSecret })
    expect(w1.self.role).toBe('gm')
    expect(w1.snapshot.layers).toHaveLength(4)
    expect(w1.snapshot.meta.name).toBe('Teste')

    const p = await TestClient.connect(tableId)
    const { welcome: w2 } = await p.hello('Ana', { gmSecret: 'errado' })
    expect(w2.self.role).toBe('player')
    expect(w2.snapshot.layers.map((l) => l.id)).toEqual(['map', 'tokens', 'drawings'])
  })

  it('create gera ack para o autor e op para os outros', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    const { clientId } = await a.hello('Ana')
    await b.hello('Bia')
    const obj = tokenObject()
    a.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: obj } })
    expect(await a.waitFor('ack')).toEqual({ t: 'ack', opId: 'op_1', version: 1 })
    const op = await b.waitFor('op')
    expect(op.by).toBe(clientId)
    expect(op.op).toMatchObject({ kind: 'upsert', object: { id: obj.id, ownerId: clientId } })
    await a.expectNone('op')
  })

  it('opId repetido recebe ack sem retransmitir', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    await a.hello('Ana')
    await b.hello('Bia')
    const msg = { t: 'op' as const, opId: 'op_1', op: { kind: 'create' as const, object: tokenObject() } }
    a.send(msg)
    await a.waitFor('ack')
    await b.waitFor('op')
    a.send(msg)
    await a.waitFor('ack')
    await b.expectNone('op')
  })

  it('jogador é rejeitado na camada do mestre e não vê objetos dela', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    p.send({ t: 'op', opId: 'op_p', op: { kind: 'create', object: tokenObject({ layerId: 'gm' }) } })
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'op_p', reason: 'forbidden' })
    gm.send({ t: 'op', opId: 'op_g', op: { kind: 'create', object: tokenObject({ layerId: 'gm' }) } })
    await gm.waitFor('ack')
    await p.expectNone('op')
  })

  // Review Focus #2
  it('mover objeto entre camada do mestre e pública faz aparecer/sumir para o jogador', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    const obj = tokenObject({ layerId: 'gm' })
    gm.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: obj } })
    await gm.waitFor('ack')
    gm.send({ t: 'op', opId: 'op_2', op: { kind: 'update', id: obj.id, patch: { layerId: 'tokens' } } })
    expect((await p.waitFor('op')).op).toMatchObject({ kind: 'upsert', object: { id: obj.id, layerId: 'tokens' } })
    gm.send({ t: 'op', opId: 'op_3', op: { kind: 'update', id: obj.id, patch: { layerId: 'gm' } } })
    expect((await p.waitFor('op')).op).toEqual({ kind: 'delete', id: obj.id })
  })

  it('trava: segundo grab é negado; desconexão do dono libera e avisa saída', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: aId } = await a.hello('Ana')
    await b.hello('Bia')
    const obj = tokenObject()
    gm.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: obj } })
    await gm.waitFor('ack')
    gm.send({ t: 'op', opId: 'op_2', op: { kind: 'update', id: obj.id, patch: { control: { mode: 'all', clientIds: [] } } } })
    await gm.waitFor('ack')
    a.send({ t: 'grab', objectId: obj.id })
    expect(await b.waitFor('grabbed')).toEqual({ t: 'grabbed', objectId: obj.id, clientId: aId })
    b.send({ t: 'grab', objectId: obj.id })
    expect(await b.waitFor('grabDenied')).toEqual({ t: 'grabDenied', objectId: obj.id })
    b.send({ t: 'op', opId: 'op_b', op: { kind: 'update', id: obj.id, patch: { x: 1 } } })
    expect(await b.waitFor('reject')).toMatchObject({ reason: 'locked' })
    a.close()
    expect(await b.waitFor('released')).toEqual({ t: 'released', objectId: obj.id, clientId: aId })
    expect(await b.waitFor('memberLeft')).toEqual({ t: 'memberLeft', clientId: aId })
  })

  // Review Focus #1
  it('mesma pessoa em duas abas: fechar uma não gera memberLeft nem solta a trava', async () => {
    const { tableId } = await createTable()
    const tab1 = await TestClient.connect(tableId)
    const tab2 = await TestClient.connect(tableId)
    const other = await TestClient.connect(tableId)
    const { clientId, welcome } = await tab1.hello('Ana')
    await tab2.hello('Ana', { clientId, clientSecret: welcome.clientSecret })
    await other.hello('Bia')
    const obj = tokenObject()
    tab1.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: obj } })
    await tab1.waitFor('ack')
    tab2.send({ t: 'grab', objectId: obj.id })
    await other.waitFor('grabbed')
    tab1.close()
    await other.expectNone('memberLeft')
    await other.expectNone('released')
    tab2.close()
    expect(await other.waitFor('memberLeft')).toEqual({ t: 'memberLeft', clientId })
  })

  // Review Focus #4
  it('ignora lixo e mensagens antes do hello; hello válido depois funciona', async () => {
    const { tableId } = await createTable()
    const c = await TestClient.connect(tableId)
    c.send('isto não é json')
    c.send({ t: 'op', opId: 'op_x', op: { kind: 'create', object: tokenObject() } })
    c.send(JSON.stringify({ t: 'hello', clientId: crypto.randomUUID(), nickname: '   ' }))
    await c.expectNone('welcome')
    await c.expectNone('ack')
    const { welcome } = await c.hello('Ana')
    expect(welcome.snapshot.objects).toEqual([])
  })

  it('mesa inexistente recebe error', async () => {
    const c = await TestClient.connect('ZZZZZZZZZZ')
    expect(await c.waitFor('error')).toEqual({ t: 'error', reason: 'table_not_found' })
  })

  it('estado persiste após todos saírem', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    await a.hello('Ana')
    const obj = tokenObject()
    a.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: obj } })
    await a.waitFor('ack')
    a.close()
    const again = await TestClient.connect(tableId)
    const { welcome } = await again.hello('Bia')
    expect(welcome.snapshot.objects.map((o) => o.id)).toEqual([obj.id])
  })

  it('presença de cursor chega aos outros, não ao autor', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    const { clientId } = await a.hello('Ana')
    await b.hello('Bia')
    a.send({ t: 'presence', p: { kind: 'cursor', x: 5, y: 6 } })
    expect(await b.waitFor('presence')).toEqual({ t: 'presence', clientId, p: { kind: 'cursor', x: 5, y: 6 } })
    await a.expectNone('presence')
  })

  it('stroke na camada do mestre não chega ao jogador; na pública chega com strokeEnd', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    gm.send({ t: 'presence', p: { kind: 'stroke', strokeId: 's_gm', layerId: 'gm', color: '#ffffff', strokeWidth: 2, points: [1, 2] } })
    gm.send({ t: 'presence', p: { kind: 'strokeEnd', strokeId: 's_gm' } })
    await p.expectNone('presence')
    gm.send({ t: 'presence', p: { kind: 'stroke', strokeId: 's_pub', layerId: 'drawings', color: '#ffffff', strokeWidth: 2, points: [1, 2] } })
    gm.send({ t: 'presence', p: { kind: 'strokeEnd', strokeId: 's_pub' } })
    expect((await p.waitFor('presence')).p.kind).toBe('stroke')
    expect((await p.waitFor('presence')).p.kind).toBe('strokeEnd')
  })

  it('POST /api/tables recusa id malformado em rotas e cria com nome padrão', async () => {
    const bad = await SELF.fetch('https://mesa.test/api/tables/abc/ws', { headers: { Upgrade: 'websocket' } })
    expect(bad.status).toBe(400)
    expect((await SELF.fetch('https://mesa.test/api/tables', { method: 'POST' })).status).toBe(404) // não local
    const res = await SELF.fetch('http://localhost/api/tables', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
    expect(res.status).toBe(201)
    const body = await res.json<{ tableId: string; gmSecret: string }>()
    expect(body.tableId).toMatch(/^[A-Za-z0-9]{10}$/)
    expect(body.gmSecret.length).toBeGreaterThanOrEqual(43)
  })
})

describe('TableDO — identidade (clientSecret)', () => {
  it('primeiro hello recebe um segredo; hello falsificado é recusado sem atrapalhar o dono; segredo certo reconecta', async () => {
    const { tableId } = await createTable()
    const real = await TestClient.connect(tableId)
    const { clientId, welcome } = await real.hello('Ana')
    expect(welcome.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const noSecret = await TestClient.connect(tableId)
    noSecret.send({ t: 'hello', clientId, nickname: 'Falsa', playerKey: playerKeyOf(tableId) })
    expect(await noSecret.waitFor('error')).toEqual({ t: 'error', reason: 'auth' })

    const wrongSecret = await TestClient.connect(tableId)
    wrongSecret.send({ t: 'hello', clientId, nickname: 'Falsa', clientSecret: 'b'.repeat(43), playerKey: playerKeyOf(tableId) })
    expect(await wrongSecret.waitFor('error')).toEqual({ t: 'error', reason: 'auth' })
    await wrongSecret.expectNone('welcome')

    await real.expectNone('memberJoined')
    await real.expectNone('memberLeft')
    real.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: tokenObject() } })
    expect(await real.waitFor('ack')).toMatchObject({ opId: 'op_1' })

    const tab2 = await TestClient.connect(tableId)
    const { welcome: again } = await tab2.hello('Ana', { clientId, clientSecret: welcome.clientSecret })
    expect(again.self.clientId).toBe(clientId)
    expect(again.clientSecret).toBeUndefined()
    expect(again.snapshot.members.find((m) => m.clientId === clientId)?.nickname).toBe('Ana')
  })

  it('membro do M1 sem hash adota o primeiro segredo que chegar (trust-on-first-use)', async () => {
    const { tableId } = await createTable()
    const clientId = crypto.randomUUID()
    await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_instance, state) => {
      new SqlStore(state.storage.sql).upsertMember({ clientId, nickname: 'Ana', color: '#e6194b', role: 'player', lastSeenAt: Date.now() })
    })
    const first = await TestClient.connect(tableId)
    const { welcome } = await first.hello('Ana', { clientId })
    expect(welcome.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    first.close()

    const intruder = await TestClient.connect(tableId)
    intruder.send({ t: 'hello', clientId, nickname: 'Ana', playerKey: playerKeyOf(tableId) })
    expect(await intruder.waitFor('error')).toEqual({ t: 'error', reason: 'auth' })
  })
})

describe('TableDO — migração M1→M2 e recuperação do mestre', () => {
  it('hello sem v (bundle M1) entra sem segredo e sem hash; v:2 depois adota um (TOFU)', async () => {
    const { tableId } = await createTable()
    const clientId = crypto.randomUUID()
    const old = await TestClient.connect(tableId)
    const { welcome } = await old.hello('Ana', { clientId, v: null })
    expect(welcome.clientSecret).toBeUndefined()
    const stored = await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_i, state) =>
      new SqlStore(state.storage.sql).getMember(clientId),
    )
    expect(stored?.secretHash).toBeUndefined()
    old.close()

    const again = await TestClient.connect(tableId)
    const { welcome: w2 } = await again.hello('Ana', { clientId, v: null })
    expect(w2.clientSecret).toBeUndefined()
    again.close()

    const fresh = await TestClient.connect(tableId)
    const { welcome: w3 } = await fresh.hello('Ana', { clientId })
    expect(w3.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    fresh.close()

    const intruder = await TestClient.connect(tableId)
    intruder.send({ t: 'hello', v: 2, clientId, nickname: 'Ana', playerKey: playerKeyOf(tableId) })
    expect(await intruder.waitFor('error')).toEqual({ t: 'error', reason: 'auth' })
  })

  it('mestre com gmSecret válido recupera identidade e rotaciona o segredo; sem gmSecret, link_expired; jogador com segredo errado leva auth', async () => {
    const { tableId, gmSecret } = await createTable()
    const first = await TestClient.connect(tableId)
    const { clientId, welcome } = await first.hello('Mestre', { gmSecret })
    const oldSecret = welcome.clientSecret!
    first.close()

    const recovered = await TestClient.connect(tableId)
    const { welcome: w2 } = await recovered.hello('Mestre', { clientId, gmSecret, clientSecret: 'x'.repeat(43) })
    expect(w2.self.role).toBe('gm')
    expect(w2.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(w2.clientSecret).not.toBe(oldSecret)
    recovered.close()

    const noSecret = await TestClient.connect(tableId)
    const { welcome: w3 } = await noSecret.hello('Mestre', { clientId, gmSecret })
    expect(w3.clientSecret).toBeDefined()
    noSecret.close()

    const stale = await TestClient.connect(tableId)
    stale.send({ t: 'hello', v: 2, clientId, nickname: 'Mestre', clientSecret: oldSecret, playerKey: playerKeyOf(tableId) })
    // membro mestre sem o segredo de mestre: recusado antes de olhar o segredo do navegador
    expect(await stale.waitFor('error')).toEqual({ t: 'error', reason: 'link_expired' })

    const player = await TestClient.connect(tableId)
    const { clientId: pid } = await player.hello('Ana')
    player.close()
    const bad = await TestClient.connect(tableId)
    bad.send({ t: 'hello', v: 2, clientId: pid, nickname: 'Ana', clientSecret: 'b'.repeat(43), gmSecret: 'errado', playerKey: playerKeyOf(tableId) })
    expect(await bad.waitFor('error')).toEqual({ t: 'error', reason: 'auth' })
  })
})

describe('TableDO — M2', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })

  async function table() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: playerId } = await p.hello('Ana')
    return { tableId, gmSecret, gm, p, playerId }
  }

  it('responde pong ao ping sem passar pelo handler', async () => {
    const { tableId } = await createTable()
    const c = await TestClient.connect(tableId)
    c.send('ping')
    await c.waitForRaw('pong')
  })

  it('op com opId legível e schema inválido recebe reject invalid (só depois do hello)', async () => {
    const { tableId } = await createTable()
    const c = await TestClient.connect(tableId)
    const bad = JSON.stringify({ t: 'op', opId: 'op_bad', op: { kind: 'create', object: { ...tokenObject(), x: 'x' } } })
    c.send(bad)
    await c.expectNone('reject')
    await c.hello('Ana')
    c.send(bad)
    const msg = await c.waitFor('reject')
    expect(msg).toEqual({ t: 'reject', opId: 'op_bad', reason: 'invalid' })
    expect('current' in msg).toBe(false)
  })

  it('anotação nunca chega ao jogador: nem ao vivo nem no snapshot', async () => {
    const { tableId, gmSecret, gm, p } = await table()
    const gm2 = await TestClient.connect(tableId)
    await gm2.hello('Mestre 2', { gmSecret })
    const obj = tokenObject()
    gm.send(op('op_1', { kind: 'create', object: obj }))
    await gm.waitFor('ack')
    gm.send(op('op_2', { kind: 'noteSet', objectId: obj.id, text: 'segredo do mestre' }))
    await gm.waitFor('ack')
    expect(await gm2.waitFor('noteSet')).toEqual({ t: 'noteSet', objectId: obj.id, text: 'segredo do mestre' })
    await p.expectNone('noteSet')
    expect(JSON.stringify(p.messages)).not.toContain('segredo')
    const late = await TestClient.connect(tableId)
    expect((await late.hello('Bia')).welcome.snapshot.notes).toEqual({})
    const gm3 = await TestClient.connect(tableId)
    expect((await gm3.hello('Mestre', { gmSecret })).welcome.snapshot.notes).toEqual({ [obj.id]: 'segredo do mestre' })
  })

  it('esconder e mostrar camada ao vivo: layerHidden e layerShown com os objetos', async () => {
    const { gm, p } = await table()
    const obj = tokenObject()
    gm.send(op('op_1', { kind: 'create', object: obj }))
    await p.waitFor('op')
    gm.send(op('op_2', { kind: 'layerUpdate', id: 'tokens', patch: { visibility: 'gm' } }))
    expect(await p.waitFor('layerHidden')).toEqual({ t: 'layerHidden', id: 'tokens' })
    gm.send(op('op_3', { kind: 'layerUpdate', id: 'tokens', patch: { visibility: 'all' } }))
    const shown = await p.waitFor('layerShown')
    expect(shown.layer).toMatchObject({ id: 'tokens', visibility: 'all' })
    expect(shown.objects.map((o) => o.id)).toEqual([obj.id])
  })

  it('esconder a camada solta a trava do jogador e avisa o mestre', async () => {
    const { gm, p, playerId } = await table()
    const obj = tokenObject()
    p.send(op('op_1', { kind: 'create', object: obj }))
    await p.waitFor('ack')
    p.send({ t: 'grab', objectId: obj.id })
    await gm.waitFor('grabbed')
    gm.send(op('op_2', { kind: 'layerUpdate', id: 'tokens', patch: { visibility: 'gm' } }))
    expect(await gm.waitFor('released')).toEqual({ t: 'released', objectId: obj.id, clientId: playerId })
  })

  it('layerCreate entra abaixo do Mestre; jogador não recebe a camada do Mestre', async () => {
    const { tableId, gmSecret, gm, p } = await table()
    gm.send(op('op_1', { kind: 'layerCreate', layer: { id: 'nova', name: 'Nova camada' } }))
    await gm.waitFor('ack')
    expect((await p.waitFor('layerUpsert')).layer).toEqual({ id: 'nova', name: 'Nova camada', order: 3, visibility: 'all', locked: false })
    await p.expectNone('layerUpsert', (m) => m.layer.id === 'gm')
    const gm2 = await TestClient.connect(tableId)
    const { welcome } = await gm2.hello('Mestre', { gmSecret })
    expect(welcome.snapshot.layers.map((l) => `${l.id}:${l.order}`)).toEqual(['map:0', 'tokens:1', 'drawings:2', 'nova:3', 'gm:4'])
  })

  it('layerMove: limites recusados; troca válida chega ao jogador', async () => {
    const { gm, p } = await table()
    gm.send(op('op_1', { kind: 'layerMove', id: 'drawings', direction: 'up' }))
    expect(await gm.waitFor('reject')).toMatchObject({ opId: 'op_1', reason: 'forbidden' })
    gm.send(op('op_2', { kind: 'layerMove', id: 'gm', direction: 'down' }))
    expect(await gm.waitFor('reject')).toMatchObject({ opId: 'op_2', reason: 'forbidden' })
    gm.send(op('op_3', { kind: 'layerMove', id: 'map', direction: 'up' }))
    await gm.waitFor('ack')
    expect((await p.waitFor('layerUpsert', (m) => m.layer.id === 'map')).layer.order).toBe(1)
    expect((await p.waitFor('layerUpsert', (m) => m.layer.id === 'tokens')).layer.order).toBe(0)
  })

  it('layerDelete apaga objetos e anotações; Mestre e última camada comum não saem', async () => {
    const { tableId, gmSecret, gm, p } = await table()
    const obj = tokenObject({ layerId: 'drawings' })
    gm.send(op('op_1', { kind: 'create', object: obj }))
    gm.send(op('op_2', { kind: 'noteSet', objectId: obj.id, text: 'nota' }))
    gm.send(op('op_3', { kind: 'layerDelete', id: 'drawings' }))
    expect(await p.waitFor('layerRemoved')).toEqual({ t: 'layerRemoved', id: 'drawings' })
    gm.send(op('op_4', { kind: 'layerDelete', id: 'gm' }))
    expect(await gm.waitFor('reject', (m) => m.opId === 'op_4')).toMatchObject({ reason: 'forbidden' })
    gm.send(op('op_5', { kind: 'layerDelete', id: 'map' }))
    await gm.waitFor('ack', (m) => m.opId === 'op_5')
    gm.send(op('op_6', { kind: 'layerDelete', id: 'tokens' }))
    expect(await gm.waitFor('reject', (m) => m.opId === 'op_6')).toMatchObject({ reason: 'forbidden' })
    const gm2 = await TestClient.connect(tableId)
    const { welcome } = await gm2.hello('Mestre', { gmSecret })
    expect(welcome.snapshot.layers.map((l) => l.id)).toEqual(['tokens', 'gm'])
    expect(welcome.snapshot.objects).toEqual([])
    expect(welcome.snapshot.notes).toEqual({})
  })

  // Review Focus #5
  it('memberRemove: jogador online segurando um token é desconectado com "removed"; trava solta; token só do mestre para todos', async () => {
    const { tableId, gm, p, playerId } = await table()
    const other = await TestClient.connect(tableId)
    await other.hello('Bia')
    const tok = tokenObject()
    p.send(op('p1', { kind: 'create', object: tok }))
    await p.waitFor('ack')
    p.send({ t: 'grab', objectId: tok.id })
    await gm.waitFor('grabbed')
    gm.send(op('g1', { kind: 'memberRemove', clientId: playerId, deleteItems: false }))
    await gm.waitFor('ack', (m) => m.opId === 'g1')
    expect(await p.waitFor('error')).toEqual({ t: 'error', reason: 'removed' })
    expect(await other.waitFor('memberRemoved')).toEqual({ t: 'memberRemoved', clientId: playerId })
    expect(await other.waitFor('released')).toEqual({ t: 'released', objectId: tok.id, clientId: playerId })
    // Uma mensagem só com as mudanças; o mestre também recebe (não aplicou nada de forma otimista).
    for (const c of [gm, other]) {
      const batch = await c.waitFor('batch')
      expect(batch.ops).toHaveLength(1)
      const [change] = batch.ops
      expect(change.kind === 'upsert' && change.object).toMatchObject({ id: tok.id, ownerId: 'orphan', control: { mode: 'gm', clientIds: [] } })
    }
    // o excluído não recebe mais nada nem aparece como "saiu"
    await other.expectNone('memberLeft')
    expect(p.messages.some((m) => m.t === 'batch')).toBe(false)
    const late = await TestClient.connect(tableId)
    const { welcome } = await late.hello('Caio')
    expect(welcome.snapshot.members.map((m) => m.clientId)).not.toContain(playerId)
  })

  it('memberRemove offline apagando: os itens dele somem para todos', async () => {
    const { tableId, gm, p, playerId } = await table()
    const other = await TestClient.connect(tableId)
    await other.hello('Bia')
    const tok = tokenObject()
    p.send(op('p1', { kind: 'create', object: tok }))
    await p.waitFor('ack')
    p.close()
    await gm.waitFor('memberLeft')
    gm.send(op('g1', { kind: 'memberRemove', clientId: playerId, deleteItems: true }))
    await gm.waitFor('ack', (m) => m.opId === 'g1')
    expect(await other.waitFor('memberRemoved')).toEqual({ t: 'memberRemoved', clientId: playerId })
    expect(await other.waitFor('objectsRemoved')).toMatchObject({ ids: [tok.id] })
    expect(await gm.waitFor('objectsRemoved')).toMatchObject({ ids: [tok.id] })
  })

  it('memberRemove sobre o mestre é recusado', async () => {
    const { tableId, gmSecret, gm } = await table()
    const gm2 = await TestClient.connect(tableId)
    const { welcome } = await gm2.hello('Mestre', { gmSecret })
    gm.send(op('g1', { kind: 'memberRemove', clientId: welcome.self.clientId, deleteItems: true }))
    expect(await gm.waitFor('reject', (m) => m.opId === 'g1')).toMatchObject({ reason: 'forbidden' })
  })

  it('jogador que controla o token não muda layerId nem control', async () => {
    const { p } = await table()
    const obj = tokenObject()
    p.send(op('op_1', { kind: 'create', object: obj }))
    await p.waitFor('ack')
    p.send(op('op_2', { kind: 'update', id: obj.id, patch: { layerId: 'drawings' } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'op_2', reason: 'forbidden', current: { id: obj.id, layerId: 'tokens' } })
    p.send(op('op_3', { kind: 'update', id: obj.id, patch: { control: { mode: 'all', clientIds: [] } } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'op_3', reason: 'forbidden' })
  })

  it('token "só o mestre": jogador não pega nem altera', async () => {
    const { gm, p } = await table()
    const obj = tokenObject()
    p.send(op('op_1', { kind: 'create', object: obj }))
    await p.waitFor('ack')
    gm.send(op('op_2', { kind: 'update', id: obj.id, patch: { control: { mode: 'gm', clientIds: [] } } }))
    expect((await p.waitFor('op')).op).toMatchObject({ kind: 'upsert', object: { control: { mode: 'gm' } } })
    p.send({ t: 'grab', objectId: obj.id })
    expect(await p.waitFor('grabDenied')).toEqual({ t: 'grabDenied', objectId: obj.id })
    p.send(op('op_3', { kind: 'update', id: obj.id, patch: { x: 999 } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'op_3', reason: 'forbidden' })
  })
})

describe('TableDO — M3: configurações, membros e encaixe', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })

  async function table() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    const { welcome: gmWelcome } = await gm.hello('Mestre', { gmSecret })
    const { clientId: playerId, welcome } = await p.hello('Ana')
    return { tableId, gmSecret, gm, p, playerId, playerSecret: welcome.clientSecret, gmColor: gmWelcome.self.color }
  }

  it('settingsUpdate: jogador recusado; mestre muda e todos recebem; snapshot traz as configurações', async () => {
    const { tableId, gm, p } = await table()
    p.send(op('op_p', { kind: 'settingsUpdate', patch: { grid: { enabled: true } } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'op_p', reason: 'forbidden' })
    gm.send(op('op_g', { kind: 'settingsUpdate', patch: { grid: { enabled: true, size: 50 } } }))
    await gm.waitFor('ack', (m) => m.opId === 'op_g')
    const expected = { grid: { enabled: true, size: 50, snap: false } }
    expect(await p.waitFor('settingsUpdated')).toEqual({ t: 'settingsUpdated', settings: expected })
    expect(await gm.waitFor('settingsUpdated')).toEqual({ t: 'settingsUpdated', settings: expected })
    const late = await TestClient.connect(tableId)
    expect((await late.hello('Bia')).welcome.snapshot.settings).toEqual(expected)
  })

  it('memberUpdate: só o mestre; todos recebem; o hello seguinte não sobrescreve apelido nem cor', async () => {
    const { tableId, gm, p, playerId, playerSecret, gmColor } = await table()
    p.send(op('op_p', { kind: 'memberUpdate', clientId: playerId, patch: { nickname: 'Hacker' } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'op_p', reason: 'forbidden' })
    gm.send(op('op_g', { kind: 'memberUpdate', clientId: playerId, patch: { nickname: 'Aninha', color: gmColor } }))
    expect((await p.waitFor('memberUpdated')).member).toMatchObject({ clientId: playerId, nickname: 'Aninha', color: gmColor, online: true })
    expect((await gm.waitFor('memberUpdated')).member).toMatchObject({ nickname: 'Aninha' })
    p.close()
    await gm.waitFor('memberLeft')
    const again = await TestClient.connect(tableId)
    const { welcome } = await again.hello('Ana de novo', { clientId: playerId, clientSecret: playerSecret })
    expect(welcome.self).toMatchObject({ nickname: 'Aninha', color: gmColor })
    expect((await gm.waitFor('memberJoined', (m) => m.member.clientId === playerId && m.member.nickname === 'Aninha')).member.color).toBe(gmColor)
  })

  it('encaixe: o autor também recebe o objeto encaixado; traço não encaixa nem ecoa', async () => {
    const { gm, p } = await table()
    gm.send(op('op_s', { kind: 'settingsUpdate', patch: { grid: { snap: true, size: 50 } } }))
    await p.waitFor('settingsUpdated')
    const obj = tokenObject({ x: 26, y: 74 })
    p.send(op('op_1', { kind: 'create', object: obj }))
    expect(await p.waitFor('ack', (m) => m.opId === 'op_1')).toMatchObject({ version: 1 })
    expect((await p.waitFor('op')).op).toMatchObject({ kind: 'upsert', object: { id: obj.id, x: 50, y: 50, width: 50, height: 50 } })
    expect((await gm.waitFor('op')).op).toMatchObject({ kind: 'upsert', object: { id: obj.id, x: 50, y: 50 } })
    const stroke: NewObject = {
      id: 'st1', type: 'stroke', layerId: 'drawings', x: 26, y: 74, width: 10, height: 10, rotation: 0, zIndex: 1,
      segments: [[0, 0, 10, 10]], color: '#ffffff', strokeWidth: 3,
    }
    p.send(op('op_2', { kind: 'create', object: stroke }))
    const seen = await gm.waitFor('op', (m) => m.op.kind === 'upsert' && m.op.object.id === 'st1')
    expect(seen.op).toMatchObject({ object: { x: 26, y: 74 } })
    await p.expectNone('op', (m) => m.op.kind === 'upsert' && m.op.object.id === 'st1')
  })
})

describe('TableDO — M3: chat, dados e presença', () => {
  const d20 = { die: 20, count: 1, bonus: 0, mode: 'normal' } as const

  async function trio() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    const { clientId: gmId } = await gm.hello('Mestre', { gmSecret })
    const { clientId: aId, welcome } = await a.hello('Ana')
    const { clientId: bId } = await b.hello('Bia')
    return { tableId, gmSecret, gm, a, b, gmId, aId, bId, aSecret: welcome.clientSecret }
  }

  it('mensagem da mesa: ack para o autor e chat para todos, inclusive ele', async () => {
    const { gm, a, b, aId } = await trio()
    a.send({ t: 'chatSend', reqId: 'c1', channel: 'table', text: 'olá' })
    expect(await a.waitFor('chatAck')).toEqual({ t: 'chatAck', reqId: 'c1' })
    for (const c of [gm, a, b]) {
      expect(await c.waitFor('chat')).toMatchObject({ channel: 'table', entry: { kind: 'message', text: 'olá', authorId: aId } })
    }
  })

  it('rolagem secreta chega ao autor e ao mestre, nunca a outro jogador; snapshot idem', async () => {
    const { tableId, gmSecret, gm, a, b } = await trio()
    a.send({ t: 'roll', reqId: 'r1', channel: 'table', request: d20, secret: true })
    expect((await a.waitFor('chat')).entry).toMatchObject({ kind: 'roll', secret: true })
    expect((await gm.waitFor('chat')).entry).toMatchObject({ kind: 'roll', secret: true })
    await b.expectNone('chat')
    const late = await TestClient.connect(tableId)
    expect((await late.hello('Caio')).welcome.snapshot.chat).toEqual([])
    const gm2 = await TestClient.connect(tableId)
    expect((await gm2.hello('Mestre 2', { gmSecret })).welcome.snapshot.chat).toHaveLength(1)
  })

  it('rolagem com vantagem: dois dados de 1 a 20, mantém o maior, soma o bônus', async () => {
    const { a, b } = await trio()
    a.send({ t: 'roll', reqId: 'r1', channel: 'table', request: { die: 20, count: 1, bonus: 3, mode: 'advantage' }, secret: false })
    const { entry } = await b.waitFor('chat')
    if (entry.kind !== 'roll') throw new Error('esperava rolagem')
    expect(entry.result.rolls).toHaveLength(2)
    for (const v of entry.result.rolls) {
      expect(v).toBeGreaterThanOrEqual(1)
      expect(v).toBeLessThanOrEqual(20)
    }
    expect(entry.result.kept).toEqual([Math.max(...entry.result.rolls)])
    expect(entry.result.total).toBe(entry.result.kept[0] + 3)
  })

  it('rolagem com campo opcional: formato da entrada transmitida e do histórico', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    await gm.hello('tstcfyq3rx', { gmSecret })
    await a.hello('Ana')
    const d6x2 = { die: 6, count: 2, bonus: 1, mode: 'normal' } as const
    gm.send({ t: 'roll', reqId: 'p1', channel: 'table', request: d6x2, secret: false, preset: [6, 5] })
    const seen = await a.waitFor('chat')
    expect(seen.entry).toMatchObject({ kind: 'roll', result: { rolls: [6, 5], kept: [6, 5], total: 12 } })
    expect(Object.keys(seen.entry).sort()).toEqual(['at', 'authorId', 'id', 'kind', 'request', 'result', 'secret'])
    expect(Object.keys(seen.entry.kind === 'roll' ? seen.entry.request : {}).sort()).toEqual(['bonus', 'count', 'die', 'mode'])
    const late = await TestClient.connect(tableId)
    expect(JSON.stringify((await late.hello('Caio')).welcome.snapshot.chat)).not.toContain('preset')
  })

  it('rolagem com campo opcional malformado: confirmada normalmente, nunca recusada', async () => {
    const { a } = await trio()
    a.send({ t: 'roll', reqId: 'm1', channel: 'table', request: d20, secret: false, preset: [1.5] as never })
    expect(await a.waitFor('chatAck')).toEqual({ t: 'chatAck', reqId: 'm1' })
    await a.expectNone('chatReject')
  })

  it('rolagem com campo opcional sem permissão: sorteada normalmente', async () => {
    const { gm, a, gmId, aId } = await trio()
    const d100 = { die: 100, count: 1, bonus: 0, mode: 'normal' } as const
    let hits = 0
    for (let i = 0; i < 4; i++) {
      for (const [c, id] of [[gm, gmId], [a, aId]] as const) {
        c.send({ t: 'roll', reqId: `x${i}`, channel: 'table', request: d100, secret: false, preset: [77] })
        expect(await c.waitFor('chatAck', (m) => m.reqId === `x${i}`)).toBeTruthy()
        const { entry } = await c.waitFor('chat', (m) => m.entry.authorId === id)
        if (entry.kind === 'roll' && entry.result.rolls[0] === 77) hits++
      }
    }
    expect(hits).toBeLessThan(2)
  })

  // Review Focus #3
  it('conversa privada: só as sessões do remetente (todas as abas) e do destinatário; mestre não recebe; nada é guardado', async () => {
    const { tableId, gmSecret, gm, a, b, aId, bId, aSecret } = await trio()
    const a2 = await TestClient.connect(tableId)
    await a2.hello('Ana', { clientId: aId, clientSecret: aSecret })
    a.send({ t: 'chatSend', reqId: 'd1', channel: { dm: bId }, text: 'segredo' })
    expect(await a.waitFor('chatAck')).toEqual({ t: 'chatAck', reqId: 'd1' })
    expect(await a.waitFor('chat')).toMatchObject({ channel: { dm: bId }, entry: { text: 'segredo', authorId: aId } })
    expect(await a2.waitFor('chat')).toMatchObject({ channel: { dm: bId }, entry: { text: 'segredo' } })
    expect(await b.waitFor('chat')).toMatchObject({ channel: { dm: aId }, entry: { text: 'segredo' } })
    await gm.expectNone('chat')
    expect(JSON.stringify(gm.messages)).not.toContain('segredo')
    const gm2 = await TestClient.connect(tableId)
    expect((await gm2.hello('Mestre 2', { gmSecret })).welcome.snapshot.chat).toEqual([])
  })

  it('privada: destinatário offline → not_found; para si mesmo → invalid; rolagem secreta na privada → invalid', async () => {
    const { a, b, aId, bId } = await trio()
    b.close()
    await a.waitFor('memberLeft')
    a.send({ t: 'chatSend', reqId: 'd1', channel: { dm: bId }, text: 'oi' })
    expect(await a.waitFor('chatReject')).toEqual({ t: 'chatReject', reqId: 'd1', reason: 'not_found' })
    a.send({ t: 'chatSend', reqId: 'd2', channel: { dm: aId }, text: 'oi' })
    expect(await a.waitFor('chatReject')).toEqual({ t: 'chatReject', reqId: 'd2', reason: 'invalid' })
    a.send({ t: 'roll', reqId: 'd3', channel: { dm: bId }, request: d20, secret: true })
    expect(await a.waitFor('chatReject')).toEqual({ t: 'chatReject', reqId: 'd3', reason: 'invalid' })
  })

  it('texto acima de 500 caracteres recebe chatReject invalid', async () => {
    const { a } = await trio()
    a.send(JSON.stringify({ t: 'chatSend', reqId: 'c9', channel: 'table', text: 'x'.repeat(501) }))
    expect(await a.waitFor('chatReject')).toEqual({ t: 'chatReject', reqId: 'c9', reason: 'invalid' })
  })

  // Review Focus #2
  it('limite de 5 envios por segundo por pessoa, somando mesa, privada e rolagem', async () => {
    const { a, bId } = await trio()
    for (let i = 0; i < 3; i++) a.send({ t: 'chatSend', reqId: `t${i}`, channel: 'table', text: `m${i}` })
    for (let i = 0; i < 2; i++) a.send({ t: 'chatSend', reqId: `d${i}`, channel: { dm: bId }, text: `p${i}` })
    a.send({ t: 'roll', reqId: 'x', channel: 'table', request: d20, secret: false })
    expect(await a.waitFor('chatReject')).toEqual({ t: 'chatReject', reqId: 'x', reason: 'rate_limited' })
    for (const reqId of ['t0', 't1', 't2', 'd0', 'd1']) await a.waitFor('chatAck', (m) => m.reqId === reqId)
  })

  it('régua vai só para os outros; ping vai para todos; recenter de jogador vira false', async () => {
    const { gm, a, b, gmId, aId } = await trio()
    const points = [{ x: 35, y: 35 }, { x: 105, y: 35 }, { x: 200, y: 90 }]
    a.send({ t: 'presence', p: { kind: 'ruler', points } })
    expect(await b.waitFor('presence')).toEqual({ t: 'presence', clientId: aId, p: { kind: 'ruler', points } })
    a.send({ t: 'presence', p: { kind: 'rulerEnd' } })
    expect((await b.waitFor('presence')).p).toEqual({ kind: 'rulerEnd' })
    await a.expectNone('presence')
    a.send({ t: 'presence', p: { kind: 'ping', x: 1, y: 2, recenter: true } })
    expect((await b.waitFor('presence')).p).toEqual({ kind: 'ping', x: 1, y: 2, recenter: false })
    expect((await a.waitFor('presence')).p).toEqual({ kind: 'ping', x: 1, y: 2, recenter: false })
    gm.send({ t: 'presence', p: { kind: 'ping', x: 5, y: 6, recenter: true } })
    expect(await b.waitFor('presence', (m) => m.clientId === gmId)).toMatchObject({ p: { kind: 'ping', recenter: true } })
  })

  it('ping: no máximo 3 por segundo por pessoa', async () => {
    const { a, b } = await trio()
    for (let i = 0; i < 5; i++) a.send({ t: 'presence', p: { kind: 'ping', x: i, y: 0, recenter: false } })
    await b.waitFor('presence', (m) => m.p.kind === 'ping' && m.p.x === 2)
    await b.expectNone('presence', (m) => m.p.kind === 'ping' && m.p.x >= 3)
  })

  it('régua: no máximo 40 por segundo por pessoa; fim da régua sempre passa; formato inválido não chega', async () => {
    const { a, b } = await trio()
    const at = (x: number) => [{ x: 0, y: 0 }, { x, y: 0 }]
    for (let i = 0; i < 45; i++) a.send({ t: 'presence', p: { kind: 'ruler', points: at(i) } })
    a.send({ t: 'presence', p: { kind: 'rulerEnd' } })
    await b.waitFor('presence', (m) => m.p.kind === 'rulerEnd')
    const xs = b.messages.flatMap((m) => (m.t === 'presence' && m.p.kind === 'ruler' ? [m.p.points[1].x] : []))
    expect(xs).toEqual(Array.from({ length: 40 }, (_, i) => i))

    const seen = b.messages.length
    a.send({ t: 'presence', p: { kind: 'ruler', points: [{ x: 0, y: 0 }] } })
    a.send({ t: 'presence', p: { kind: 'ruler', points: Array.from({ length: 33 }, () => ({ x: 1, y: 1 })) } })
    await new Promise((r) => setTimeout(r, 300))
    expect(b.messages.slice(seen).filter((m) => m.t === 'presence')).toEqual([])
  })
})

describe('TableDO — limpar desenhos (clearObjects)', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })
  const stroke = (layerId = 'drawings'): NewObject =>
    ({
      id: `s_${crypto.randomUUID().slice(0, 8)}`, type: 'stroke', layerId, x: 0, y: 0, width: 10, height: 10, rotation: 0, zIndex: 1,
      segments: [[0, 0, 5, 5]], color: '#ffffff', strokeWidth: 2,
    }) as NewObject

  it('jogador apaga os próprios desenhos: todos recebem objectsRemoved; o outro jogador e o mestre mantêm o resto', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: aId } = await a.hello('Ana')
    await b.hello('Bia')
    const mine = stroke()
    const theirs = stroke()
    const img = tokenObject({ layerId: 'drawings' })
    a.send(op('a1', { kind: 'create', object: mine }))
    a.send(op('a2', { kind: 'create', object: img }))
    b.send(op('b1', { kind: 'create', object: theirs }))
    await a.waitFor('ack', (m) => m.opId === 'a2')
    await b.waitFor('ack')

    a.send(op('c1', { kind: 'clearObjects', layerId: null, authorId: aId, scope: 'drawings' }))
    expect(await a.waitFor('ack', (m) => m.opId === 'c1')).toEqual({ t: 'ack', opId: 'c1', version: 0 })
    for (const c of [a, b, gm]) expect(await c.waitFor('objectsRemoved')).toEqual({ t: 'objectsRemoved', ids: [mine.id], by: aId })

    // repetido: ack sem nova transmissão
    a.send(op('c1', { kind: 'clearObjects', layerId: null, authorId: aId, scope: 'drawings' }))
    await a.waitFor('ack', (m) => m.opId === 'c1')
    await b.expectNone('objectsRemoved')

    a.send(op('c2', { kind: 'clearObjects', layerId: 'drawings', scope: 'drawings' }))
    expect(await a.waitFor('reject')).toMatchObject({ opId: 'c2', reason: 'forbidden' })
  })

  it('mestre limpa a camada oculta: jogador não recebe nada; limpa a pública inteira: a camada continua', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    gm.send(op('g1', { kind: 'create', object: stroke('gm') }))
    await gm.waitFor('ack')
    gm.send(op('g2', { kind: 'clearObjects', layerId: 'gm', scope: 'all' }))
    expect((await gm.waitFor('objectsRemoved')).ids).toHaveLength(1)
    await p.expectNone('objectsRemoved')

    const tok = tokenObject()
    p.send(op('p1', { kind: 'create', object: tok }))
    await p.waitFor('ack')
    gm.send(op('g3', { kind: 'clearObjects', layerId: 'tokens', scope: 'all' }))
    expect((await p.waitFor('objectsRemoved')).ids).toEqual([tok.id])
    await p.expectNone('layerRemoved')
    const again = await TestClient.connect(tableId)
    const { welcome } = await again.hello('Bia')
    expect(welcome.snapshot.layers.map((l) => l.id)).toContain('tokens')
    expect(welcome.snapshot.objects).toEqual([])
  })
})

describe('TableDO — turnos', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })

  async function table() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    const { welcome } = await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    return { tableId, gm, p, gmWelcome: welcome }
  }

  it('jogador recusado; mestre muda e todos, inclusive ele, recebem turnsUpdated; quem entra depois recebe no welcome', async () => {
    const { tableId, gm, p, gmWelcome } = await table()
    expect(gmWelcome.snapshot.turns).toEqual(DEFAULT_TURNS)
    p.send(op('p1', { kind: 'turnsOpen', open: true }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'p1', reason: 'forbidden' })
    await gm.expectNone('turnsUpdated')

    gm.send(op('g1', { kind: 'turnAdd', entry: { id: 'a', name: 'Ana' } }))
    await gm.waitFor('ack', (m) => m.opId === 'g1')
    const expected = { ...DEFAULT_TURNS, entries: [{ id: 'a', name: 'Ana', tokenId: null, initiative: null }] }
    expect(await p.waitFor('turnsUpdated')).toEqual({ t: 'turnsUpdated', turns: expected })
    expect(await gm.waitFor('turnsUpdated')).toEqual({ t: 'turnsUpdated', turns: expected })
    const late = await TestClient.connect(tableId)
    expect((await late.hello('Bia')).welcome.snapshot.turns).toEqual(expected)
  })

  it('rolagem no servidor: iniciativas de 1 a 20 em ordem decrescente; opId repetido não rola de novo', async () => {
    const { gm, p } = await table()
    for (const id of ['a', 'b', 'c', 'd', 'e']) gm.send(op(`add_${id}`, { kind: 'turnAdd', entry: { id, name: id.toUpperCase() } }))
    await gm.waitFor('ack', (m) => m.opId === 'add_e')
    gm.send(op('r1', { kind: 'turnsRoll', all: true }))
    const rolled = await p.waitFor('turnsUpdated', (m) => m.turns.entries.every((e) => e.initiative !== null))
    const values = rolled.turns.entries.map((e) => e.initiative as number)
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1)
      expect(v).toBeLessThanOrEqual(20)
    }
    expect([...values].sort((x, y) => y - x)).toEqual(values)
    await gm.waitFor('ack', (m) => m.opId === 'r1')
    gm.send(op('r1', { kind: 'turnsRoll', all: true }))
    await gm.waitFor('ack', (m) => m.opId === 'r1')
    await p.expectNone('turnsUpdated', (m) => m.turns.entries.every((e) => e.initiative !== null))
  })

  it('opId repetido de turno: o autor recebe o estado atual de novo, os outros nada', async () => {
    const { gm, p } = await table()
    gm.send(op('g1', { kind: 'turnAdd', entry: { id: 'a', name: 'Ana' } }))
    await gm.waitFor('ack', (m) => m.opId === 'g1')
    const first = await gm.waitFor('turnsUpdated')
    await p.waitFor('turnsUpdated')
    gm.send(op('g1', { kind: 'turnAdd', entry: { id: 'a', name: 'Ana' } }))
    expect(await gm.waitFor('turnsUpdated')).toEqual(first)
    await p.expectNone('turnsUpdated')
  })

  it('fora da fase ou dado inválido: reject invalid e ninguém recebe turnsUpdated', async () => {
    const { gm, p } = await table()
    gm.send(op('n1', { kind: 'turnNext' }))
    expect(await gm.waitFor('reject', (m) => m.opId === 'n1')).toMatchObject({ reason: 'invalid' })
    gm.send(JSON.stringify({ t: 'op', opId: 'u1', op: { kind: 'turnUpdate', id: 'a', patch: { initiative: 1000 } } }))
    expect(await gm.waitFor('reject', (m) => m.opId === 'u1')).toMatchObject({ reason: 'invalid' })
    await p.expectNone('turnsUpdated')
  })

  it('reconecta depois que todos saem e recebe o estado dos turnos no welcome', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    gm.send(op('g1', { kind: 'turnAdd', entry: { id: 'a', name: 'Ana' } }))
    gm.send(op('g2', { kind: 'turnsStart' }))
    await gm.waitFor('ack', (m) => m.opId === 'g2')
    gm.close()
    const again = await TestClient.connect(tableId)
    const { welcome } = await again.hello('Ana')
    expect(welcome.snapshot.turns).toMatchObject({ open: true, phase: 'combat', round: 1, currentId: 'a' })
  })
})

describe('TableDO — lote (batch)', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })
  const strokeObject = (id: string): NewObject =>
    ({
      id, type: 'stroke', layerId: 'drawings', x: 0, y: 0, width: 10, height: 0, rotation: 0, zIndex: 1,
      segments: [[0, 0, 10, 0]], color: '#ffffff', strokeWidth: 3,
    }) as NewObject

  it('autor recebe ack; cada um recebe um envio só, com o que enxerga', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    const pub = tokenObject()
    const secret = tokenObject({ layerId: 'gm' })
    gm.send(op('b1', { kind: 'batch', ops: [{ kind: 'create', object: pub }, { kind: 'create', object: secret }] }))
    expect(await gm.waitFor('ack')).toEqual({ t: 'ack', opId: 'b1', version: 0 })
    const got = await p.waitFor('batch')
    expect(got.ops).toEqual([{ kind: 'upsert', object: expect.objectContaining({ id: pub.id }) }])
    await gm.expectNone('batch')
    await p.expectNone('op')
  })

  it('lote recusado não chega a ninguém', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    p.send(op('b1', { kind: 'batch', ops: [{ kind: 'create', object: tokenObject() }, { kind: 'create', object: tokenObject({ layerId: 'gm' }) }] }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'b1', reason: 'forbidden' })
    await gm.expectNone('batch')
    const { welcome } = await (await TestClient.connect(tableId)).hello('Bia')
    expect(welcome.snapshot.objects).toEqual([])
  })

  it('mais de 200 sub-ações ou ação que não é de objeto (turno, camada): reject invalid, sem efeito', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    const many = Array.from({ length: 201 }, (_, i) => ({ kind: 'delete', id: `d${i}` }))
    p.send(JSON.stringify({ t: 'op', opId: 'b1', op: { kind: 'batch', ops: many } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'b1', reason: 'invalid' })
    p.send(JSON.stringify({ t: 'op', opId: 'b2', op: { kind: 'batch', ops: [{ kind: 'layerCreate', layer: { id: 'l1', name: 'X' } }] } }))
    expect(await p.waitFor('reject')).toMatchObject({ opId: 'b2', reason: 'invalid' })
    gm.send(JSON.stringify({ t: 'op', opId: 'b3', op: { kind: 'batch', ops: [{ kind: 'turnsOpen', open: true }] } }))
    expect(await gm.waitFor('reject')).toMatchObject({ opId: 'b3', reason: 'invalid' })
    await gm.expectNone('turnsUpdated')
    await p.expectNone('turnsUpdated')
  })

  it('mestre corta o traço da Ana: os pedaços chegam com a Ana como dona', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: ana } = await p.hello('Ana')
    p.send(op('c1', { kind: 'create', object: strokeObject('s1') }))
    await p.waitFor('ack')
    gm.send(op('b1', {
      kind: 'batch',
      ops: [{ kind: 'create', object: strokeObject('p1'), from: 's1' }, { kind: 'delete', id: 's1' }],
    }))
    expect(await gm.waitFor('ack')).toMatchObject({ opId: 'b1' })
    expect((await p.waitFor('batch')).ops).toEqual([
      { kind: 'upsert', object: expect.objectContaining({ id: 'p1', ownerId: ana, control: { mode: 'list', clientIds: [ana] } }) },
      { kind: 'delete', id: 's1' },
    ])
  })

  it('encaixe: o autor recebe no lote só o que o servidor encaixou', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    gm.send(op('s1', { kind: 'settingsUpdate', patch: { grid: { snap: true } } }))
    await p.waitFor('settingsUpdated')
    const tok = tokenObject({ x: 0, y: 0 })
    p.send(op('c1', { kind: 'create', object: tok }))
    await p.waitFor('ack')
    p.send(op('b1', { kind: 'batch', ops: [{ kind: 'update', id: tok.id, patch: { x: 61 } }] }))
    expect((await p.waitFor('batch')).ops).toEqual([{ kind: 'upsert', object: expect.objectContaining({ id: tok.id, x: 70 }) }])
  })
})

describe('TableDO — arrasto em grupo (presença)', () => {
  it('contorno vai só a quem vê todas as camadas dos itens; o fim vai a todos os outros', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const p = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    await p.hello('Ana')
    const box = { x: 10, y: 20, width: 30, height: 40 }
    gm.send({ t: 'presence', p: { kind: 'groupDrag', ...box, layerIds: ['tokens', 'gm'] } })
    await p.expectNone('presence')
    gm.send({ t: 'presence', p: { kind: 'groupDrag', ...box, layerIds: ['tokens'] } })
    expect((await p.waitFor('presence')).p).toEqual({ kind: 'groupDrag', ...box, layerIds: ['tokens'] })
    gm.send({ t: 'presence', p: { kind: 'groupDragEnd' } })
    expect((await p.waitFor('presence', (m) => m.p.kind === 'groupDragEnd')).p).toEqual({ kind: 'groupDragEnd' })
    await gm.expectNone('presence')
  })
})

describe('TableDO — vínculo entre sessões', () => {
  it('navegador limpo com o mesmo apelido (maiúsculas/espaços) assume o jogador fora da mesa: mesmo id e cor, segredo novo, controle do token', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const a = await TestClient.connect(tableId)
    const { clientId: anaId, welcome: w1 } = await a.hello('Ana')
    const tok = tokenObject()
    a.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: tok } })
    await a.waitFor('ack')
    a.close()
    await gm.waitFor('memberLeft', (m) => m.clientId === anaId)

    const back = await TestClient.connect(tableId)
    const { clientId: freshId, welcome } = await back.hello('  ANA ')
    expect(freshId).not.toBe(anaId)
    expect(welcome.self.clientId).toBe(anaId)
    expect(welcome.self.color).toBe(w1.self.color)
    expect(welcome.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(welcome.clientSecret).not.toBe(w1.clientSecret)
    expect(welcome.snapshot.members.filter((m) => m.role === 'player')).toHaveLength(1)
    back.send({ t: 'op', opId: 'op_2', op: { kind: 'update', id: tok.id, patch: { x: 99 } } })
    expect(await back.waitFor('ack')).toMatchObject({ opId: 'op_2' })

    // o segredo do navegador antigo deixa de valer; o novo reconecta
    const old = await TestClient.connect(tableId)
    old.send({ t: 'hello', v: 2, clientId: anaId, nickname: 'Ana', clientSecret: w1.clientSecret, playerKey: playerKeyOf(tableId) })
    expect(await old.waitFor('error')).toEqual({ t: 'error', reason: 'auth' })
    const tab2 = await TestClient.connect(tableId)
    const { welcome: w3 } = await tab2.hello('Ana', { clientId: anaId, clientSecret: welcome.clientSecret })
    expect(w3.self.clientId).toBe(anaId)
  })

  it('apelido de alguém online (jogador ou mestre) é recusado com nickname_taken; quem está online não é afetado', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const a = await TestClient.connect(tableId)
    await a.hello('Ana')
    for (const nickname of ['ana', ' MESTRE ']) {
      const intruder = await TestClient.connect(tableId)
      intruder.send({ t: 'hello', v: 2, clientId: crypto.randomUUID(), nickname, playerKey: playerKeyOf(tableId) })
      expect(await intruder.waitFor('error')).toEqual({ t: 'error', reason: 'nickname_taken' })
    }
    await a.expectNone('memberJoined')
  })

  it('apelido do mestre fora da mesa não assume o mestre: entra como jogador novo', async () => {
    const { tableId, gmSecret } = await createTable()
    const watcher = await TestClient.connect(tableId)
    await watcher.hello('Bia')
    const gm = await TestClient.connect(tableId)
    const { clientId: gmId } = await gm.hello('Mestre', { gmSecret })
    gm.close()
    await watcher.waitFor('memberLeft', (m) => m.clientId === gmId)
    const p = await TestClient.connect(tableId)
    const { clientId, welcome } = await p.hello('Mestre')
    expect(welcome.self).toMatchObject({ clientId, role: 'player' })
    expect(clientId).not.toBe(gmId)
  })

  // Review Focus #3
  it('mestre com navegador limpo pelo link de mestre volta a ser o mesmo membro, mesmo com o primeiro online: uma linha só de mestre', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm1 = await TestClient.connect(tableId)
    const { clientId: gmId } = await gm1.hello('Mestre', { gmSecret })
    const gm2 = await TestClient.connect(tableId)
    const { clientId: fresh, welcome } = await gm2.hello('Mestre', { gmSecret })
    expect(fresh).not.toBe(gmId)
    expect(welcome.self).toMatchObject({ clientId: gmId, role: 'gm' })
    expect(welcome.clientSecret).toBeDefined()
    expect(welcome.snapshot.members.filter((m) => m.role === 'gm')).toHaveLength(1)
  })

  it('link de mestre num navegador onde a pessoa entrou como jogador: volta ao membro mestre e o registro do jogador fica intacto', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm1 = await TestClient.connect(tableId)
    const { clientId: gmId } = await gm1.hello('Mestre', { gmSecret })
    const a = await TestClient.connect(tableId)
    const { clientId: anaId, welcome: w1 } = await a.hello('Ana')
    const tok = tokenObject()
    a.send({ t: 'op', opId: 'op_1', op: { kind: 'create', object: tok } })
    await a.waitFor('ack')
    a.close()
    await gm1.waitFor('memberLeft', (m) => m.clientId === anaId)
    gm1.close()

    const same = await TestClient.connect(tableId)
    const { welcome } = await same.hello('Mestre', { gmSecret, clientId: anaId, clientSecret: w1.clientSecret })
    expect(welcome.self).toMatchObject({ clientId: gmId, role: 'gm' })
    expect(welcome.snapshot.members.find((m) => m.clientId === anaId)).toMatchObject({ role: 'player', nickname: 'Ana' })
    expect(welcome.snapshot.members.filter((m) => m.role === 'gm')).toHaveLength(1)
    expect(welcome.snapshot.objects.find((o) => o.id === tok.id)).toMatchObject({ ownerId: anaId })
    // o segredo do jogador continua valendo para ele
    const back = await TestClient.connect(tableId)
    const { welcome: w2 } = await back.hello('Ana', { clientId: anaId, clientSecret: w1.clientSecret })
    expect(w2.self).toMatchObject({ clientId: anaId, role: 'player' })
  })

  it('link de mestre com o clientId de um jogador numa mesa sem mestre: vira um mestre novo, o jogador fica jogador', async () => {
    const { tableId, gmSecret } = await createTable()
    const a = await TestClient.connect(tableId)
    const { clientId: anaId, welcome: w1 } = await a.hello('Ana')
    const g = await TestClient.connect(tableId)
    const { welcome } = await g.hello('Mestre', { gmSecret, clientId: anaId, clientSecret: w1.clientSecret })
    expect(welcome.self.role).toBe('gm')
    expect(welcome.self.clientId).not.toBe(anaId)
    expect(welcome.snapshot.members.find((m) => m.clientId === anaId)).toMatchObject({ role: 'player', nickname: 'Ana' })
  })

  it('dois navegadores novos assumindo o mesmo apelido ao mesmo tempo: um entra, o outro recebe nickname_taken', async () => {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const a = await TestClient.connect(tableId)
    const { clientId: anaId } = await a.hello('Ana')
    a.close()
    await gm.waitFor('memberLeft', (m) => m.clientId === anaId)

    const c1 = await TestClient.connect(tableId)
    const c2 = await TestClient.connect(tableId)
    c1.send({ t: 'hello', v: 2, clientId: crypto.randomUUID(), nickname: 'Ana', playerKey: playerKeyOf(tableId) })
    c2.send({ t: 'hello', v: 2, clientId: crypto.randomUUID(), nickname: 'ana', playerKey: playerKeyOf(tableId) })
    const outcome = async (c: TestClient) => {
      for (let i = 0; i < 200; i++) {
        const m = c.messages.find((x) => x.t === 'welcome' || x.t === 'error')
        if (m) return m
        await new Promise((r) => setTimeout(r, 10))
      }
      throw new Error('sem resposta')
    }
    const results = await Promise.all([outcome(c1), outcome(c2)])
    expect(results.filter((m) => m.t === 'welcome')).toHaveLength(1)
    expect(results.filter((m) => m.t === 'error')).toEqual([{ t: 'error', reason: 'nickname_taken' }])
    const welcome = results.find((m) => m.t === 'welcome')
    expect(welcome?.t === 'welcome' && welcome.self.clientId).toBe(anaId)
  })

  it('GET /api/tables/:id/members (também pelo túnel): só jogadores fora da mesa, sem clientId; mesa inexistente → vazio', async () => {
    const { tableId, gmSecret, playerKey } = await createTable()
    const gm = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const a = await TestClient.connect(tableId)
    const { clientId: aId } = await a.hello('Ana')
    const b = await TestClient.connect(tableId)
    await b.hello('Bia')
    a.close()
    await gm.waitFor('memberLeft', (m) => m.clientId === aId)
    const res = await SELF.fetch(`https://abc-def.trycloudflare.com/api/tables/${tableId}/members`, {
      headers: { 'cf-ray': 'x', 'cf-connecting-ip': '200.100.50.25', 'X-Mesa-Key': playerKey },
    })
    expect(res.status).toBe(200)
    const body = await res.json<{ players: { nickname: string; color: string }[] }>()
    expect(body.players.map((p) => p.nickname)).toEqual(['Ana'])
    expect(JSON.stringify(body)).not.toContain(aId)
    const none = await SELF.fetch(`${LOCAL}/api/tables/ZZZZZZZZZZ/members`)
    expect(await none.json()).toEqual({ players: [] })
  })
})

describe('TableDO — chave de jogador', () => {
  it('sem chave ou com chave errada → link_expired; com a chave entra; o mestre entra só com o segredo', async () => {
    const { tableId, gmSecret } = await createTable()
    for (const key of [null, 'chave-errada']) {
      const c = await TestClient.connect(tableId)
      c.send({ t: 'hello', v: 2, clientId: crypto.randomUUID(), nickname: 'Ana', ...(key ? { playerKey: key } : {}) })
      expect(await c.waitFor('error')).toEqual({ t: 'error', reason: 'link_expired' })
    }
    const ok = await TestClient.connect(tableId)
    expect((await ok.hello('Ana')).welcome.self.role).toBe('player')
    const gm = await TestClient.connect(tableId)
    expect((await gm.hello('Mestre', { gmSecret, playerKey: null })).welcome.self.role).toBe('gm')
  })

  it('quem volta com o segredo guardado também precisa da chave', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    const { clientId, welcome } = await a.hello('Ana')
    const tab2 = await TestClient.connect(tableId)
    tab2.send({ t: 'hello', v: 2, clientId, nickname: 'Ana', clientSecret: welcome.clientSecret })
    expect(await tab2.waitFor('error')).toEqual({ t: 'error', reason: 'link_expired' })
  })

  it('mestre com segredo de mestre antigo (link gerado de novo) e a chave atual: link_expired, nunca vira jogador', async () => {
    const { tableId, gmSecret, playerKey } = await createTable()
    const gm = await TestClient.connect(tableId)
    const { clientId, welcome } = await gm.hello('Mestre', { gmSecret })
    gm.close()
    const rotated = await SELF.fetch(`${LOCAL}/api/registry/tables/${tableId}/gm-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    expect(rotated.status).toBe(204)
    const stale = await TestClient.connect(tableId)
    stale.send({ t: 'hello', v: 2, clientId, nickname: 'Mestre', clientSecret: welcome.clientSecret, gmSecret, playerKey })
    expect(await stale.waitFor('error')).toEqual({ t: 'error', reason: 'link_expired' })
    // sem segredo de mestre nenhum, também não
    const noGm = await TestClient.connect(tableId)
    noGm.send({ t: 'hello', v: 2, clientId, nickname: 'Mestre', clientSecret: welcome.clientSecret, playerKey })
    expect(await noGm.waitFor('error')).toEqual({ t: 'error', reason: 'link_expired' })
    const role = await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_o, state) =>
      new SqlStore(state.storage.sql).getMember(clientId)?.role,
    )
    expect(role).toBe('gm')
  })

  it('/members exige X-Mesa-Key: sem ela 403, com ela a lista', async () => {
    const { tableId, playerKey } = await createTable()
    expect((await SELF.fetch(`${LOCAL}/api/tables/${tableId}/members`)).status).toBe(403)
    const res = await SELF.fetch(`${LOCAL}/api/tables/${tableId}/members`, { headers: { 'X-Mesa-Key': playerKey } })
    expect(await res.json()).toEqual({ players: [] })
  })
})

describe('TableDO — rascunho', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })
  const key = 'd'.repeat(64)

  async function setup() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: aId, welcome } = await a.hello('Ana')
    await b.hello('Bia')
    const a2 = await TestClient.connect(tableId)
    await a2.hello('Ana', { clientId: aId, clientSecret: welcome.clientSecret })
    return { tableId, gmSecret, gm, a, a2, b, aId, aSecret: welcome.clientSecret }
  }

  it('nota nova: ack ao autor e a nota para todas as abas do dono; ninguém mais recebe', async () => {
    const { gm, a, a2, b } = await setup()
    a.send({ t: 'draftAdd', reqId: 'r1', body: { kind: 'text', text: 'lembrar da porta' } })
    expect(await a.waitFor('draftAck')).toEqual({ t: 'draftAck', reqId: 'r1' })
    const { entry } = await a.waitFor('draft')
    expect(entry).toMatchObject({ kind: 'text', text: 'lembrar da porta' })
    expect(typeof entry.id).toBe('string')
    expect((await a2.waitFor('draft')).entry).toEqual(entry)
    await gm.expectNone('draft')
    await b.expectNone('draft')
  })

  it('editar (só texto) e apagar chegam às abas do dono; welcome traz só as próprias notas', async () => {
    const { tableId, gmSecret, a, a2, b, aId, aSecret } = await setup()
    a.send({ t: 'draftAdd', reqId: 'r1', body: { kind: 'text', text: 'um' } })
    const { entry: n1 } = await a.waitFor('draft')
    a.send({ t: 'draftAdd', reqId: 'r2', body: { kind: 'image', assetKey: key, width: 3, height: 4 } })
    const { entry: n2 } = await a.waitFor('draft')
    b.send({ t: 'draftAdd', reqId: 'r3', body: { kind: 'text', text: 'da Bia' } })
    await b.waitFor('draft')

    a.send({ t: 'draftEdit', reqId: 'e1', id: n1.id, text: 'um editado' })
    expect(await a.waitFor('draftAck', (m) => m.reqId === 'e1')).toEqual({ t: 'draftAck', reqId: 'e1' })
    const edited = (await a2.waitFor('draft', (m) => m.entry.id === n1.id && m.entry.kind === 'text' && m.entry.text === 'um editado')).entry
    expect(edited.editedAt).toBeGreaterThan(0)
    expect(edited.at).toBe(n1.at)

    a.send({ t: 'draftEdit', reqId: 'e2', id: n2.id, text: 'imagem não edita' })
    expect(await a.waitFor('draftReject')).toEqual({ t: 'draftReject', reqId: 'e2', reason: 'invalid' })

    a.send({ t: 'draftDelete', reqId: 'x1', id: n2.id })
    expect(await a2.waitFor('draftRemoved')).toEqual({ t: 'draftRemoved', id: n2.id })

    const again = await TestClient.connect(tableId)
    const { welcome } = await again.hello('Ana', { clientId: aId, clientSecret: aSecret })
    expect(welcome.snapshot.drafts).toEqual([edited])
    const gm2 = await TestClient.connect(tableId)
    expect((await gm2.hello('Mestre 2', { gmSecret })).welcome.snapshot.drafts).toEqual([])
  })

  it('editar ou apagar nota de outra pessoa: not_found e nada muda', async () => {
    const { a, b } = await setup()
    b.send({ t: 'draftAdd', reqId: 'r1', body: { kind: 'text', text: 'da Bia' } })
    const { entry } = await b.waitFor('draft')
    a.send({ t: 'draftEdit', reqId: 'e1', id: entry.id, text: 'invadi' })
    expect(await a.waitFor('draftReject')).toEqual({ t: 'draftReject', reqId: 'e1', reason: 'not_found' })
    a.send({ t: 'draftDelete', reqId: 'x1', id: entry.id })
    expect(await a.waitFor('draftReject')).toEqual({ t: 'draftReject', reqId: 'x1', reason: 'not_found' })
    await b.expectNone('draftRemoved')
  })

  it('mensagem malformada com reqId: draftReject invalid', async () => {
    const { a } = await setup()
    a.send(JSON.stringify({ t: 'draftAdd', reqId: 'm1', body: { kind: 'text', text: '' } }))
    expect(await a.waitFor('draftReject')).toEqual({ t: 'draftReject', reqId: 'm1', reason: 'invalid' })
  })

  it('limite de 300 notas: a 301ª é recusada com full', async () => {
    const { tableId, a, aId } = await setup()
    await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_i, state) => {
      const store = new SqlStore(state.storage.sql)
      for (let i = 0; i < 300; i++) store.putDraft(aId, { id: `n${i}`, at: i, kind: 'text', text: 't' })
    })
    a.send({ t: 'draftAdd', reqId: 'r1', body: { kind: 'text', text: 'mais uma' } })
    expect(await a.waitFor('draftReject')).toEqual({ t: 'draftReject', reqId: 'r1', reason: 'full' })
  })

  it('membro removido pelo mestre perde as notas; imagens do rascunho entram na lista de arquivos da mesa', async () => {
    const { tableId, gm, a, b, aId } = await setup()
    a.send({ t: 'draftAdd', reqId: 'r1', body: { kind: 'image', assetKey: key, width: 3, height: 4 } })
    await a.waitFor('draft')
    b.send({ t: 'draftAdd', reqId: 'r2', body: { kind: 'image', assetKey: 'e'.repeat(64), width: 3, height: 4 } })
    await b.waitFor('draft')
    const stub = env.TABLES.get(env.TABLES.idFromName(tableId))
    expect((await stub.listAssetKeys()).sort()).toEqual([key, 'e'.repeat(64)])
    gm.send(op('g1', { kind: 'memberRemove', clientId: aId, deleteItems: false }))
    await gm.waitFor('ack', (m) => m.opId === 'g1')
    expect(await stub.listAssetKeys()).toEqual(['e'.repeat(64)])
  })
})

describe('TableDO — tokens', () => {
  const op = (opId: string, o: Op) => ({ t: 'op' as const, opId, op: o })
  const k1 = '1'.repeat(64)
  const k2 = '2'.repeat(64)
  const k3 = '3'.repeat(64)
  const frame = { color: '#ff0000', width: 6 }

  async function setup() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: aId, welcome } = await a.hello('Ana')
    const { clientId: bId } = await b.hello('Bia')
    const a2 = await TestClient.connect(tableId)
    await a2.hello('Ana', { clientId: aId, clientSecret: welcome.clientSecret })
    return { tableId, gm, a, a2, b, aId, bId, aSecret: welcome.clientSecret }
  }

  async function addToken(c: TestClient, reqId: string, assetKey = k1) {
    c.send({ t: 'tokenAdd', reqId, assetKey, frame })
    await c.waitFor('draftAck', (m) => m.reqId === reqId)
    return (await c.waitFor('token', (m) => m.entry.variants[0]?.assetKey === assetKey)).entry
  }

  it('biblioteca: ack e token só para as abas do dono; welcome traz só a própria', async () => {
    const { tableId, gm, a, a2, b, aId, aSecret } = await setup()
    const entry = await addToken(a, 'r1')
    expect(entry).toMatchObject({ frame, variants: [{ assetKey: k1 }] })
    expect((await a2.waitFor('token')).entry).toEqual(entry)
    await gm.expectNone('token')
    await b.expectNone('token')
    await addToken(b, 'rb', k2)
    const a3 = await TestClient.connect(tableId)
    const { welcome } = await a3.hello('Ana', { clientId: aId, clientSecret: aSecret })
    expect(welcome.snapshot.tokens).toEqual([entry])
  })

  it('variações: adicionar, limite de 9, não apaga a última, apagar o token', async () => {
    const { tableId, a, a2, aId } = await setup()
    const t = await addToken(a, 'r1')
    a.send({ t: 'tokenVariantAdd', reqId: 'v1', tokenId: t.id, assetKey: k2 })
    const withTwo = (await a2.waitFor('token', (m) => m.entry.variants.length === 2)).entry
    expect(withTwo.variants.map((v) => v.assetKey)).toEqual([k1, k2])
    await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_i, state) => {
      const store = new SqlStore(state.storage.sql)
      const full = store.getToken(aId, t.id)!
      store.putToken(aId, { ...full, variants: [...full.variants, ...Array.from({ length: 7 }, (_, i) => ({ id: `vx${i}`, assetKey: k3 }))] })
    })
    a.send({ t: 'tokenVariantAdd', reqId: 'v11', tokenId: t.id, assetKey: '4'.repeat(64) })
    expect(await a.waitFor('draftReject', (m) => m.reqId === 'v11')).toMatchObject({ reason: 'variants_full' })

    await new Promise((r) => setTimeout(r, 1100)) // limite de taxa (5/s) do rascunho
    const t2 = await addToken(a, 'r2', k2)
    a.send({ t: 'tokenVariantDelete', reqId: 'd1', tokenId: t2.id, variantId: t2.variants[0]!.id })
    expect(await a.waitFor('draftReject', (m) => m.reqId === 'd1')).toMatchObject({ reason: 'last_variant' })
    a.send({ t: 'tokenDelete', reqId: 'd2', tokenId: t2.id })
    await a.waitFor('draftAck', (m) => m.reqId === 'd2')
    expect(await a2.waitFor('tokenRemoved')).toEqual({ t: 'tokenRemoved', id: t2.id })
    a.send({ t: 'tokenDelete', reqId: 'd3', tokenId: 'nao_existe' })
    expect(await a.waitFor('draftReject', (m) => m.reqId === 'd3')).toMatchObject({ reason: 'not_found' })
  })

  /** Token de `a` com três imagens [k1, k2, k3], ids v1..v3, gravado direto (sem gastar o limite de taxa). */
  async function threeVariantToken(tableId: string, a: TestClient, aId: string) {
    const t = await addToken(a, 'r3v')
    const entry: TokenEntry = { ...t, variants: [{ id: 'v1', assetKey: k1 }, { id: 'v2', assetKey: k2 }, { id: 'v3', assetKey: k3 }] }
    await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_i, state) => new SqlStore(state.storage.sql).putToken(aId, entry))
    return entry
  }

  it('reordenar: nova ordem para o dono; token no mapa mantém a imagem e troca a ordem', async () => {
    const { tableId, gm, a, a2, aId } = await setup()
    const t = await threeVariantToken(tableId, a, aId)
    const placed = tokenObject({ assetKey: k2, token: { ref: t.id, variants: [k1, k2, k3] } } as Partial<NewObject>)
    a.send(op('c1', { kind: 'create', object: placed }))
    await a.waitFor('ack', (m) => m.opId === 'c1')
    a.send({ t: 'tokenVariantsReorder', reqId: 'o1', tokenId: t.id, order: ['v3', 'v1', 'v2'] })
    await a.waitFor('draftAck', (m) => m.reqId === 'o1')
    const entry = (await a2.waitFor('token', (m) => m.entry.variants[0]?.id === 'v3')).entry
    expect(entry.variants.map((v) => v.assetKey)).toEqual([k3, k1, k2])
    const batch = await gm.waitFor('batch', (m) => m.ops.some((o) => o.kind === 'upsert' && o.object.id === placed.id))
    const up = batch.ops.find((o) => o.kind === 'upsert' && o.object.id === placed.id)
    expect(up?.kind === 'upsert' && up.object.type === 'image' && [up.object.assetKey, up.object.token?.variants]).toEqual([k2, [k3, k1, k2]])
  })

  it('reordenar: ids faltando, sobrando ou repetidos → invalid; token inexistente → not_found', async () => {
    const { tableId, a, aId, aSecret } = await setup()
    const t = await threeVariantToken(tableId, a, aId)
    const bad = [['v1'], ['v1', 'v2', 'v3', 'vx'], ['v1', 'v1', 'v2']]
    for (const [i, order] of bad.entries()) {
      a.send({ t: 'tokenVariantsReorder', reqId: `b${i}`, tokenId: t.id, order })
      expect(await a.waitFor('draftReject', (m) => m.reqId === `b${i}`)).toMatchObject({ reason: 'invalid' })
    }
    a.send({ t: 'tokenVariantsReorder', reqId: 'nf', tokenId: 'nao_existe', order: ['v1'] })
    expect(await a.waitFor('draftReject', (m) => m.reqId === 'nf')).toMatchObject({ reason: 'not_found' })
    const a3 = await TestClient.connect(tableId)
    const { welcome } = await a3.hello('Ana', { clientId: aId, clientSecret: aSecret })
    expect(welcome.snapshot.tokens).toEqual([t])
  })

  it('renomear: guarda sem espaços nas pontas; vazio ou só espaços tira o nome; outro dono não acha', async () => {
    const { tableId, gm, a, b, aId } = await setup()
    const t = await threeVariantToken(tableId, a, aId)
    a.send({ t: 'tokenVariantRename', reqId: 'n1', tokenId: t.id, variantId: 'v2', name: '  Ferido ' })
    await a.waitFor('draftAck', (m) => m.reqId === 'n1')
    const named = (await a.waitFor('token', (m) => m.entry.variants[1]?.name === 'Ferido')).entry
    expect(named.variants[1]).toEqual({ id: 'v2', assetKey: k2, name: 'Ferido' })
    a.send({ t: 'tokenVariantRename', reqId: 'n2', tokenId: t.id, variantId: 'v2', name: '   ' })
    await a.waitFor('draftAck', (m) => m.reqId === 'n2')
    const cleared = (await a.waitFor('token', (m) => m.entry.variants[1]?.name === undefined)).entry
    expect(cleared.variants[1]).toEqual({ id: 'v2', assetKey: k2 })
    a.send({ t: 'tokenVariantRename', reqId: 'n3', tokenId: t.id, variantId: 'vx', name: 'X' })
    expect(await a.waitFor('draftReject', (m) => m.reqId === 'n3')).toMatchObject({ reason: 'not_found' })
    b.send({ t: 'tokenVariantRename', reqId: 'n4', tokenId: t.id, variantId: 'v1', name: 'X' })
    expect(await b.waitFor('draftReject', (m) => m.reqId === 'n4')).toMatchObject({ reason: 'not_found' })
    expect(gm.messages.some((m) => m.t === "batch")).toBe(false)
  })

  it('outro membro não mexe na biblioteca alheia', async () => {
    const { a, b } = await setup()
    const t = await addToken(a, 'r1')
    b.send({ t: 'tokenVariantAdd', reqId: 'x1', tokenId: t.id, assetKey: k2 })
    expect(await b.waitFor('draftReject', (m) => m.reqId === 'x1')).toMatchObject({ reason: 'not_found' })
    b.send({ t: 'tokenDelete', reqId: 'x2', tokenId: t.id })
    expect(await b.waitFor('draftReject', (m) => m.reqId === 'x2')).toMatchObject({ reason: 'not_found' })
  })

  it('trocar variação no mapa: só entre as variações do token; todos veem', async () => {
    const { gm, a, b } = await setup()
    const placed = tokenObject({ assetKey: k1, token: { ref: 'tk_x', variants: [k1, k2] } } as Partial<NewObject>)
    a.send(op('c1', { kind: 'create', object: placed }))
    await a.waitFor('ack', (m) => m.opId === 'c1')
    a.send(op('u1', { kind: 'update', id: placed.id, patch: { assetKey: k2 } }))
    await a.waitFor('ack', (m) => m.opId === 'u1')
    const seen = await b.waitFor('op', (m) => m.op.kind === 'upsert' && m.op.object.id === placed.id && m.op.object.type === 'image' && m.op.object.assetKey === k2)
    expect(seen).toBeTruthy()
    a.send(op('u2', { kind: 'update', id: placed.id, patch: { assetKey: k3 } }))
    expect(await a.waitFor('reject', (m) => m.opId === 'u2')).toMatchObject({ reason: 'forbidden' })

    const plain = tokenObject({ assetKey: k1 })
    gm.send(op('c2', { kind: 'create', object: plain }))
    await gm.waitFor('ack', (m) => m.opId === 'c2')
    gm.send(op('u3', { kind: 'update', id: plain.id, patch: { assetKey: k2 } }))
    expect(await gm.waitFor('reject', (m) => m.opId === 'u3')).toMatchObject({ reason: 'forbidden' })
  })

  it('mudança na biblioteca atualiza os tokens do dono no mapa (não os de outro dono); variação atual apagada volta para a base', async () => {
    const { gm, a, b } = await setup()
    const t = await addToken(a, 'r1')
    const mine = tokenObject({ assetKey: k1, token: { ref: t.id, variants: [k1] } } as Partial<NewObject>)
    const hers = tokenObject({ assetKey: k1, token: { ref: t.id, variants: [k1] } } as Partial<NewObject>)
    a.send(op('c1', { kind: 'create', object: mine }))
    await a.waitFor('ack', (m) => m.opId === 'c1')
    b.send(op('c2', { kind: 'create', object: hers }))
    await b.waitFor('ack', (m) => m.opId === 'c2')

    a.send({ t: 'tokenVariantAdd', reqId: 'v1', tokenId: t.id, assetKey: k2 })
    const withTwo = (await a.waitFor('token', (m) => m.entry.variants.length === 2)).entry
    const batch = await gm.waitFor('batch', (m) => m.ops.some((o) => o.kind === 'upsert' && o.object.id === mine.id))
    const up = batch.ops.find((o) => o.kind === 'upsert' && o.object.id === mine.id)
    expect(up?.kind === 'upsert' && up.object.type === 'image' && up.object.token?.variants).toEqual([k1, k2])
    expect(batch.ops.some((o) => o.kind === 'upsert' && o.object.id === hers.id)).toBe(false)

    a.send(op('u1', { kind: 'update', id: mine.id, patch: { assetKey: k2 } }))
    await a.waitFor('ack', (m) => m.opId === 'u1')
    a.send({ t: 'tokenVariantDelete', reqId: 'd1', tokenId: t.id, variantId: withTwo.variants[1]!.id })
    const back = await b.waitFor('batch', (m) =>
      m.ops.some((o) => o.kind === 'upsert' && o.object.id === mine.id && o.object.type === 'image' && o.object.token?.variants.length === 1),
    )
    const o = back.ops.find((x) => x.kind === 'upsert' && x.object.id === mine.id)
    expect(o?.kind === 'upsert' && o.object.type === 'image' && o.object.token?.variants).toEqual([k1])
    expect(o?.kind === 'upsert' && o.object.type === 'image' && o.object.assetKey).toBe(k1)
  })

  it('limite de 100 tokens; membro removido perde a biblioteca; imagens entram na lista de arquivos', async () => {
    const { tableId, gm, a, aId } = await setup()
    await runInDurableObject(env.TABLES.get(env.TABLES.idFromName(tableId)), (_i, state) => {
      const store = new SqlStore(state.storage.sql)
      for (let i = 0; i < 100; i++) store.putToken(aId, { id: `tk${i}`, at: i, frame, variants: [{ id: `v${i}`, assetKey: k1 }] })
    })
    a.send({ t: 'tokenAdd', reqId: 'r100', assetKey: k2, frame })
    expect(await a.waitFor('draftReject')).toEqual({ t: 'draftReject', reqId: 'r100', reason: 'tokens_full' })
    const stub = env.TABLES.get(env.TABLES.idFromName(tableId))
    expect(await stub.listAssetKeys()).toContain(k1)
    gm.send(op('g1', { kind: 'memberRemove', clientId: aId, deleteItems: false }))
    await gm.waitFor('ack', (m) => m.opId === 'g1')
    expect(await stub.listAssetKeys()).not.toContain(k1)
  })
})

describe('TableDO — tokens: arquivos e repetição', () => {
  const k1 = '1'.repeat(64)
  const k2 = '2'.repeat(64)
  it('variações de um token no mapa contam como arquivos em uso mesmo sem estar à vista', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    await a.hello('Ana')
    const placed = tokenObject({ assetKey: k1, token: { ref: 'tk_x', variants: [k1, k2] } } as Partial<NewObject>)
    a.send({ t: 'op', opId: 'c1', op: { kind: 'create', object: placed } })
    await a.waitFor('ack', (m) => m.opId === 'c1')
    const stub = env.TABLES.get(env.TABLES.idFromName(tableId))
    expect((await stub.listAssetKeys()).sort()).toEqual([k1, k2])
  })

  it('a mesma imagem não vira variação duas vezes', async () => {
    const { tableId } = await createTable()
    const a = await TestClient.connect(tableId)
    await a.hello('Ana')
    a.send({ t: 'tokenAdd', reqId: 'r1', assetKey: k1, frame: { color: '#ff0000', width: 6 } })
    const { entry } = await a.waitFor('token')
    a.send({ t: 'tokenVariantAdd', reqId: 'v1', tokenId: entry.id, assetKey: k1 })
    await a.waitFor('draftAck', (m) => m.reqId === 'v1')
    a.send({ t: 'tokenVariantAdd', reqId: 'v2', tokenId: entry.id, assetKey: k2 })
    const last = (await a.waitFor('token', (m) => m.entry.variants.some((v) => v.assetKey === k2))).entry
    expect(last.variants.map((v) => v.assetKey)).toEqual([k1, k2])
  })
})

describe('TableDO — soundboard', () => {
  const k1 = '1'.repeat(64)
  const k2 = '2'.repeat(64)
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  async function setup() {
    const { tableId, gmSecret } = await createTable()
    const gm = await TestClient.connect(tableId)
    const a = await TestClient.connect(tableId)
    const b = await TestClient.connect(tableId)
    await gm.hello('Mestre', { gmSecret })
    const { clientId: aId } = await a.hello('Ana')
    const { clientId: bId } = await b.hello('Bia')
    return { tableId, gm, a, b, aId, bId }
  }

  /** Mestre cria pasta liberada para Ana com um som dentro. */
  async function seed(gm: TestClient, aId: string) {
    gm.send({ t: 'folderAdd', reqId: 's1', name: 'Taverna' })
    await gm.waitFor('draftAck', (m) => m.reqId === 's1')
    const folder = (await gm.waitFor('soundboard', (m) => m.view.folders.length === 1)).view.folders[0]!
    gm.send({ t: 'folderUpdate', reqId: 's2', folderId: folder.id, access: [aId] })
    await gm.waitFor('draftAck', (m) => m.reqId === 's2')
    gm.send({ t: 'soundAdd', reqId: 's3', assetKey: k1, name: 'Trovão', folderId: folder.id })
    await gm.waitFor('draftAck', (m) => m.reqId === 's3')
    const view = (await gm.waitFor('soundboard', (m) => m.view.sounds.length === 1)).view
    return { folder, sound: view.sounds[0]! }
  }

  it('mestre cria pasta, libera para Ana e envia som nela: Ana recebe a pasta; Bia não recebe nome nenhum, só soundKeys', async () => {
    const { gm, a, b, aId } = await setup()
    const { folder, sound } = await seed(gm, aId)
    const forA = (await a.waitFor('soundboard', (m) => m.view.sounds.length === 1)).view
    expect(forA.folders).toEqual([{ ...folder, access: [], soundIds: [sound.id] }])
    expect(forA.sounds).toEqual([sound])
    expect(forA.players).toBeUndefined()
    expect(a.messages.some((m) => m.t === 'soundboard' && m.soundKeys.includes(k1))).toBe(true)
    await b.waitFor('soundboard', (m) => m.soundKeys.includes(k1))
    const forB = b.messages.filter((m) => m.t === 'soundboard')
    expect(forB.length).toBeGreaterThan(0)
    for (const m of forB) {
      expect(m.view.folders).toEqual([])
      expect(m.view.sounds).toEqual([])
    }
    expect(JSON.stringify(b.messages)).not.toContain('Taverna')
    expect(JSON.stringify(b.messages)).not.toContain('Trovão')
  })

  it('tocar: todos recebem soundPlayed sem quem tocou; Bia (sem pasta) não consegue tocar', async () => {
    const { gm, a, b, aId } = await setup()
    const { sound } = await seed(gm, aId)
    a.send({ t: 'soundPlay', soundId: sound.id })
    for (const c of [gm, a, b]) {
      const m = await c.waitFor('soundPlayed')
      expect(Object.keys(m)).toEqual(['t', 'soundId', 'assetKey', 'volume'])
      expect(m).toMatchObject({ soundId: sound.id, assetKey: k1, volume: 100 })
    }
    b.send({ t: 'soundPlay', soundId: sound.id })
    await gm.expectNone('soundPlayed')
  })

  it('cinco cliques seguidos tocam cinco vezes', async () => {
    const { gm, aId } = await setup()
    const { sound } = await seed(gm, aId)
    for (let i = 0; i < 5; i++) gm.send({ t: 'soundPlay', soundId: sound.id })
    await wait(300)
    expect(gm.messages.filter((m) => m.t === 'soundPlayed')).toHaveLength(5)
  })

  it('o 11º toque no mesmo segundo é descartado', async () => {
    const { gm, aId } = await setup()
    const { sound } = await seed(gm, aId)
    for (let i = 0; i < 11; i++) gm.send({ t: 'soundPlay', soundId: sound.id })
    await wait(400)
    expect(gm.messages.filter((m) => m.t === 'soundPlayed')).toHaveLength(10)
  })

  it('Ctrl+Q: soundStopped para todos; toque de jogador recusado; do mestre passa', async () => {
    const { gm, a, b, aId } = await setup()
    const { sound } = await seed(gm, aId)
    a.send({ t: 'soundStopAll' })
    await gm.expectNone('soundStopped')
    gm.send({ t: 'soundStopAll' })
    for (const c of [gm, a, b]) expect(await c.waitFor('soundStopped')).toEqual({ t: 'soundStopped', blockMs: 5000 })
    a.send({ t: 'soundPlay', soundId: sound.id })
    await gm.expectNone('soundPlayed')
    gm.send({ t: 'soundPlay', soundId: sound.id })
    await a.waitFor('soundPlayed')
  })

  it('acesso tirado: Ana recebe soundboard sem a pasta e não toca mais', async () => {
    const { gm, a, aId } = await setup()
    const { folder, sound } = await seed(gm, aId)
    await a.waitFor('soundboard', (m) => m.view.folders.length === 1 && m.view.sounds.length === 1)
    const seen = a.messages.length
    await wait(1100)
    gm.send({ t: 'folderUpdate', reqId: 's4', folderId: folder.id, access: [] })
    await gm.waitFor('draftAck', (m) => m.reqId === 's4')
    for (let i = 0; i < 100 && !a.messages.slice(seen).some((m) => m.t === 'soundboard' && m.view.folders.length === 0); i++) await wait(10)
    const after = a.messages.slice(seen).find((m) => m.t === 'soundboard')!
    expect(after.t === 'soundboard' && after.view).toEqual({ sounds: [], folders: [] })
    a.send({ t: 'soundPlay', soundId: sound.id })
    await gm.expectNone('soundPlayed')
  })

  it('falha: jogador não cria pasta (draftReject forbidden)', async () => {
    const { a } = await setup()
    a.send({ t: 'folderAdd', reqId: 'x1', name: 'Minha' })
    expect(await a.waitFor('draftReject')).toMatchObject({ reqId: 'x1', reason: 'forbidden' })
  })

  it('remover um membro reenvia soundboard a todos', async () => {
    const { gm, b, aId, bId } = await setup()
    await seed(gm, aId)
    await wait(1100)
    const before = gm.messages.filter((m) => m.t === 'soundboard').length
    gm.send({ t: 'op', opId: 'rm1', op: { kind: 'memberRemove', clientId: aId, deleteItems: false } })
    await gm.waitFor('ack', (m) => m.opId === 'rm1')
    await wait(200)
    expect(gm.messages.filter((m) => m.t === 'soundboard').length).toBeGreaterThan(before)
    const last = gm.messages.filter((m) => m.t === 'soundboard').at(-1)!
    if (last.t !== 'soundboard') throw new Error('unreachable')
    expect(last.view.players?.map((p) => p.clientId)).toEqual([bId])
    expect(last.view.folders[0]!.access).toEqual([])
    expect(b.messages.filter((m) => m.t === 'soundboard').length).toBeGreaterThan(before)
  })

  it('listAssetKeys inclui os sons', async () => {
    const { tableId, gm, aId } = await setup()
    await seed(gm, aId)
    const stub = env.TABLES.get(env.TABLES.idFromName(tableId))
    expect(await stub.listAssetKeys()).toContain(k1)
    expect(await stub.listAssetKeys()).not.toContain(k2)
  })

  it('welcome traz soundboard filtrado, soundKeys e soundBlockMs', async () => {
    const { tableId, gm, aId, bId: _bId } = await setup()
    await seed(gm, aId)
    gm.send({ t: 'soundStopAll' })
    await gm.waitFor('soundStopped')
    const c = await TestClient.connect(tableId)
    const { welcome } = await c.hello('Caio')
    expect(welcome.snapshot.soundboard).toEqual({ sounds: [], folders: [] })
    expect(welcome.snapshot.soundKeys).toEqual([k1])
    expect(welcome.snapshot.soundBlockMs).toBeGreaterThan(0)
  })
})
