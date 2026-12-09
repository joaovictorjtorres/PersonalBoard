# Painéis ajustáveis, aba Privado e som: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Os painéis da direita podem ser minimizados e redimensionados sem sobrepor; as conversas privadas ficam numa aba "Privado" com seletor; mensagem privada recebida toca um bipe.

**Architecture:** O chat troca `chatTabs`/`chatActive` por `chatView` ('table' | 'private') + `chatPeer`. Um módulo puro de preferências da coluna (largura, pesos de altura, minimizados) alimenta um componente `RightColumn` com divisórias. O bipe é uma dependência injetável do store, chamada quando chega entrada privada de outra pessoa.

**Tech Stack:** React + store próprio (`store/tableStore.ts`), Vitest, Playwright, CSS puro. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-09-mesa-virtual-paineis-privado-design.md`

## Global Constraints

- Largura da coluna: mínimo 240px, máximo 50% da janela, padrão 300px.
- Preferências no localStorage, por mesa; armazenamento bloqueado ou corrompido = padrão.
- Conversas privadas continuam só no navegador (sem servidor).
- Bipe com Web Audio, sem arquivo; erro de áudio é engolido em silêncio.
- Textos da interface em português.
- Comandos: `corepack pnpm --filter @mesa/web test`, `corepack pnpm typecheck`, `corepack pnpm e2e` (Node em `C:\Program Files\nodejs` no PATH).

## Review Focus

- Janela estreita (largura < 480px): máximo 50% < mínimo 240px. Esperado: largura = 240px, sem erro.
- Pessoa escolhida em Privado sai da mesa (removida) com conversa aberta: seletor volta para "Escolha…" e envio fica bloqueado com aviso, sem enviar para id inexistente.
- Todos os três painéis minimizados: coluna mostra só três cabeçalhos no topo, sem buraco esticado.
- Mensagem privada minha (eco do servidor) não toca o bipe.
- Prefs salvas com pesos zerados ou negativos: tratadas como padrão (sem painel com altura 0).

---

### Task 1: Modelo do chat com aba Privado

**Files:**
- Modify: `apps/web/src/store/chat.ts`, `apps/web/src/store/state.ts:151-160,220-226`, `apps/web/src/store/tableStore.ts:91-93,415-441`, `apps/web/src/ui/chat/DiceModal.tsx:18`
- Test: `apps/web/test/chat.test.ts`, `apps/web/test/chat-actions.test.ts`

**Interfaces:**
- Produces (state): `chatView: 'table' | 'private'` (padrão 'table'), `chatPeer: string | null` (padrão null). Removidos: `chatTabs`, `chatActive`. `chatDms`, `chatUnread` (chave 'table' ou clientId) e `chatOpen` ficam.
- Produces (chat.ts): `activeTab(s): ChatTab | null` ('table' na Mesa, `chatPeer` em Privado); `openDmTab(s, clientId)` (abre painel, view 'private', peer = clientId, zera não lidas dele); `selectChatView(s, view)`; `selectDmPeer(s, clientId)`; `clearDm(s, clientId)` (apaga histórico e não lidas dele; mantém view e peer); `privateUnread(s): number`. `setChatOpen` e `reduceChatEntry` usam `activeTab`.
- Produces (actions): `openDm(clientId)`, `selectChatView(view)`, `selectDmPeer(clientId)`, `clearDm(clientId)`. Removidos `closeDm`, `selectChatTab`.

- [ ] **Step 1: Reescrever os testes de `describe('conversas privadas')` em `chat.test.ts`**

```ts
it('mensagem recebida não tira o foco da Mesa e conta não lida da pessoa', () => {
  const s = receive(joined(), { dm: 'bia' }, msg('d1'))
  expect(s.chatView).toBe('table')
  expect(s.chatUnread.bia).toBe(1)
  expect(privateUnread(s)).toBe(1)
  expect(ids(s.chatDms.bia)).toEqual(['d1'])
})
it('openDmTab abre o painel na aba Privado com a pessoa escolhida e zera as não lidas dela', () => {
  let s = setChatOpen(receive(joined(), { dm: 'bia' }, msg('d1')), false)
  s = openDmTab(s, 'bia')
  expect([s.chatOpen, s.chatView, s.chatPeer, s.chatUnread.bia]).toEqual([true, 'private', 'bia', undefined])
})
it('em Privado com outra pessoa escolhida, mensagem da Bia conta não lida', () => {
  let s = selectDmPeer(selectChatView(joined(), 'private'), 'caio')
  s = receive(s, { dm: 'bia' }, msg('d1'))
  expect(s.chatUnread.bia).toBe(1)
})
it('selectDmPeer zera as não lidas da pessoa; selectChatView("table") zera as da Mesa', () => {
  let s = receive(receive(selectChatView(joined(), 'private'), 'table', msg('t1')), { dm: 'bia' }, msg('d1'))
  s = selectDmPeer(s, 'bia')
  expect(s.chatUnread.bia).toBeUndefined()
  expect(s.chatUnread.table).toBe(1)
  s = selectChatView(s, 'table')
  expect(s.chatUnread.table).toBeUndefined()
})
it('clearDm apaga histórico e não lidas e mantém a pessoa escolhida', () => {
  let s = openDmTab(receive(joined(), { dm: 'bia' }, msg('d1')), 'bia')
  s = clearDm(s, 'bia')
  expect([s.chatDms.bia, s.chatPeer, s.chatView]).toEqual([undefined, 'bia', 'private'])
})
it('reconexão mantém conversas, aba e pessoa escolhida', () => {
  let s: TableState = { ...openDmTab(receive(joined(), { dm: 'bia' }, msg('d1')), 'bia'), chatPending: { r1: 'table' } }
  s = reduceServer(s, welcome([msg('t1')]), 0)
  expect([s.chatView, s.chatPeer]).toEqual(['private', 'bia'])
  expect(ids(s.chatDms.bia)).toEqual(['d1'])
  expect(s.chatPending).toEqual({})
})
```

Ajustar o teste 'welcome carrega…' para `expect(s.chatView).toBe('table')`.

- [ ] **Step 2: Em `chat-actions.test.ts`, adicionar**

```ts
it('em Privado sem pessoa escolhida: avisa "Escolha para quem enviar" e não envia', () => {
  const store = connected()
  store.getState().actions.selectChatView('private')
  expect(store.getState().actions.sendChatText('oi')).toBe(false)
  expect(chatSent()).toEqual([])
  expect(store.getState().toasts.at(-1)?.text).toBe('Escolha para quem enviar')
})
it('em Privado com a Bia escolhida: chatSend vai no canal { dm: "bia" }', () => {
  const store = connected()
  store.getState().actions.openDm('bia')
  store.getState().actions.sendChatText('oi')
  expect(chatSent()[0].channel).toEqual({ dm: 'bia' })
})
it('pessoa escolhida que saiu da mesa: avisa e não envia', () => {
  const store = connected()
  store.getState().actions.openDm('fantasma')
  expect(store.getState().actions.sendChatText('oi')).toBe(false)
  expect(chatSent()).toEqual([])
})
```

Ajustar o teste existente de `sendRoll` para usar `openDm('bia')` no lugar da aba antiga.

- [ ] **Step 3: Rodar e ver falhar**

Run: `corepack pnpm --filter @mesa/web test -- chat`
Expected: FAIL (`privateUnread`/`selectChatView` não existem).

- [ ] **Step 4: Implementar as funções e ações das Interfaces**

`sendChatText`, `sendRoll` e `sendChatImage` calculam o canal com `activeTab`; `null` ou peer fora de `members` → toast `Escolha para quem enviar` e retorno `false` (imagem: não envia). `DiceModal`: `onTable = s.chatView === 'table'`. Remover `chatTabs`/`chatActive` de `state.ts`.

- [ ] **Step 5: Rodar testes e typecheck**

Run: `corepack pnpm --filter @mesa/web test && corepack pnpm typecheck`
Expected: PASS nos testes de store; typecheck acusa só `ChatPanel.tsx` (resolvido na Task 3; se preferir, deixe um ajuste mínimo nele para compilar).

- [ ] **Step 6: Commit** `feat(chat): conversas privadas numa aba só`

### Task 2: Bipe de mensagem privada

**Files:**
- Create: `apps/web/src/lib/dmSound.ts`
- Modify: `apps/web/src/store/tableStore.ts:119-121,221-234`
- Test: `apps/web/test/chat-actions.test.ts`

**Interfaces:**
- Produces: `playDmSound(): void` (Web Audio: oscilador senoidal ~880Hz, ~150ms, volume baixo; reutiliza um `AudioContext`; qualquer erro é engolido).
- Produces: `createTableStore(tableId, deps: { createSocket?, onDmReceived?: () => void })`; padrão `playDmSound`.

- [ ] **Step 1: Teste**

```ts
it('toca o aviso ao receber mensagem privada de outra pessoa, nunca da Mesa nem minha', () => {
  const beep = vi.fn()
  const store = createTableStore('T', { createSocket: (u) => new FakeSocket(u), onDmReceived: beep })
  store.getState().actions.connect('Eu'); FakeSocket.all[0].onopen?.({}); FakeSocket.all[0].receive(welcome)
  const entry = (authorId: string) => ({ id: authorId + Math.random(), at: 0, authorId, kind: 'message' as const, text: 'x' })
  FakeSocket.all[0].receive({ t: 'chat', channel: 'table', entry: entry('bia') })
  FakeSocket.all[0].receive({ t: 'chat', channel: { dm: 'bia' }, entry: entry('me') })
  expect(beep).not.toHaveBeenCalled()
  FakeSocket.all[0].receive({ t: 'chat', channel: { dm: 'bia' }, entry: entry('bia') })
  expect(beep).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: Rodar e ver falhar** — `corepack pnpm --filter @mesa/web test -- chat-actions` → FAIL (beep não chamado).
- [ ] **Step 3: Implementar** `dmSound.ts` e a chamada em `onMessage`, antes do `set`, quando `msg.t === 'chat' && msg.channel !== 'table' && msg.entry.authorId !== get().self?.clientId`.
- [ ] **Step 4: Rodar** — PASS.
- [ ] **Step 5: Commit** `feat(chat): aviso sonoro de mensagem privada`

### Task 3: Interface do chat com Mesa | Privado

**Files:**
- Modify: `apps/web/src/ui/chat/ChatPanel.tsx`, `apps/web/src/styles.css:93-101`
- Test: `e2e/table.spec.ts:480-561`

**Interfaces:**
- Consumes: ações e seletores da Task 1.
- Produces: `ChatPanel` sem o cabeçalho/botão de recolher próprio (o recolher vem da Task 5); exporta `ChatPanel` e `ChatTitle` (texto "Chat" + badge de não lidas totais quando `!chatOpen`).

- [ ] **Step 1: Atualizar o e2e de conversas privadas** para o novo fluxo:
  - "Conversa privada" no menu → `tab 'Privado'` com `aria-selected="true"` e `combobox 'Para'` com valor "Ana"/"Bia".
  - Mensagem recebida em outra aba → badge na aba Privado (`/^Privado\s*1/`).
  - `button 'Apagar conversa com Ana'` apaga as mensagens e mantém Ana escolhida.
  - Sempre `getByRole('tab')` com contagem 2 (Mesa, Privado).
- [ ] **Step 2: Implementar a UI**
  - Abas `Mesa` e `Privado` (`role="tab"`), badge com `chatUnread.table` e `privateUnread`.
  - Em Privado: `<select aria-label="Para">` com opção vazia "Escolha…" e os membros menos eu (ordem: online primeiro, depois nome), texto `Nome (N)` quando há não lidas; botão lixeira `Apagar conversa com {nome}` (só com peer e histórico).
  - Sem peer: lista vazia com o texto "Escolha para quem enviar" e campo desabilitado.
- [ ] **Step 3: Rodar** `corepack pnpm --filter @mesa/web test && corepack pnpm typecheck && corepack pnpm e2e -g "privad"` → PASS.
- [ ] **Step 4: Commit** `feat(chat): aba Privado com seletor de destinatário`

### Task 4: Preferências da coluna lateral

**Files:**
- Create: `apps/web/src/ui/sidebar/sidebarPrefs.ts`
- Test: `apps/web/test/sidebar-prefs.test.ts`

**Interfaces:**
- Produces:
  - `type PanelId = 'members' | 'chat' | 'layers'`
  - `interface SidebarPrefs { width: number; weights: Record<PanelId, number>; minimized: Record<Exclude<PanelId,'chat'>, boolean> }` (o minimizado do chat é `chatOpen` no store)
  - `SIDEBAR_MIN_WIDTH = 240`, `SIDEBAR_DEFAULT_WIDTH = 300`, `PANEL_MIN_HEIGHT = 80`
  - `defaultSidebarPrefs(): SidebarPrefs` — weights `{ members: 1, chat: 3, layers: 1.5 }`, nada minimizado
  - `readSidebarPrefs(tableId): SidebarPrefs`, `writeSidebarPrefs(tableId, prefs): void` — chave `mesa:sidebar:${tableId}`
  - `clampWidth(width, viewportWidth): number`
  - `resizePair(weights, a, b, deltaPx, pxPerWeight, minPx): Record<PanelId, number>` — move peso de b para a (delta>0 aumenta a), sem deixar nenhum dos dois abaixo de `minPx`

- [ ] **Step 1: Testes**

```ts
it('clampWidth: entre 240 e 50% da janela; janela estreita fica em 240', () => {
  expect(clampWidth(100, 1600)).toBe(240)
  expect(clampWidth(1000, 1600)).toBe(800)
  expect(clampWidth(500, 400)).toBe(240)
})
it('read: sem nada, JSON quebrado ou pesos inválidos (0, negativo, NaN) = padrão', () => { /* localStorage stub; cada caso → toEqual(defaultSidebarPrefs()) no campo afetado */ })
it('write + read devolve o mesmo', () => { /* round-trip */ })
it('resizePair move peso entre vizinhos e respeita o mínimo', () => {
  const w = { members: 1, chat: 3, layers: 1 }
  expect(resizePair(w, 'members', 'chat', 100, 100, 80)).toEqual({ members: 2, chat: 2, layers: 1 })
  expect(resizePair(w, 'members', 'chat', 1000, 100, 80).chat).toBeCloseTo(0.8)
})
```

- [ ] **Step 2: Rodar e ver falhar** — `corepack pnpm --filter @mesa/web test -- sidebar-prefs` → FAIL.
- [ ] **Step 3: Implementar** seguindo o padrão de `ui/turns/windowPrefs.ts`.
- [ ] **Step 4: Rodar** — PASS.
- [ ] **Step 5: Commit** `feat(painéis): preferências da coluna lateral`

### Task 5: Coluna lateral redimensionável

**Files:**
- Create: `apps/web/src/ui/sidebar/RightColumn.tsx`
- Modify: `apps/web/src/ui/TablePage.tsx:117-121`, `apps/web/src/ui/MembersPanel.tsx`, `apps/web/src/ui/LayersPanel.tsx`, `apps/web/src/ui/chat/ChatPanel.tsx`, `apps/web/src/styles.css:7-12,65-67,86-92`
- Test: `e2e/table.spec.ts` (novo teste "painéis")

**Interfaces:**
- Consumes: Task 4 inteira; `chatOpen`/`setChatOpen` do store; `ChatTitle` da Task 3.
- Produces: `RightColumn({ tableId })`. Cada painel vira só o corpo (sem `.panel` próprio nem título); o `RightColumn` desenha, para cada painel, um cabeçalho com título e botão `Minimizar {Título}` / `Restaurar {Título}` (`aria-expanded`). Títulos: "Na mesa", "Chat", "Camadas". O botão "Nova camada" vai para o cabeçalho de Camadas (prop `actions` do cabeçalho).

- [ ] **Step 1: Teste e2e "painéis"**
  - Minimizar "Na mesa" → a lista de membros some e o cabeçalho continua visível.
  - Arrastar a borda esquerda (`separator 'Largura dos painéis'`) 100px para a esquerda → a coluna fica ~100px mais larga.
  - Arrastar o divisor entre Chat e Camadas (`separator 'Altura de Chat e Camadas'`) → a altura das Camadas muda.
  - Recarregar → largura e minimizado continuam.
  - As caixas dos três painéis não se cruzam (comparar `boundingBox()`).
- [ ] **Step 2: Implementar**
  - Coluna: `position:absolute; top/right/bottom:12px; width: prefs.width`; flex em coluna.
  - Painel aberto: `flex: ${weight} 1 0; min-height: 80px; overflow: hidden`, corpo com scroll próprio. Minimizado: `flex: none`, só cabeçalho.
  - Divisor (`role="separator"`) só entre dois painéis abertos vizinhos; com pointer capture, chama `resizePair` usando px por peso = soma das alturas abertas / soma dos pesos abertos.
  - Borda esquerda: arrastar chama `clampWidth`; também reaplicar `clampWidth` no `resize` da janela.
  - Salvar com `writeSidebarPrefs` ao soltar o arraste e ao minimizar.
  - Remover o CSS antigo de `.right-column`/`.members`/`.layers` que fixava posição e altura.
- [ ] **Step 3: Rodar tudo** — `corepack pnpm typecheck && corepack pnpm test && corepack pnpm e2e` → PASS.
- [ ] **Step 4: Conferir no navegador** em `http://localhost:8787` (reiniciar `pnpm local`): minimizar, redimensionar e mandar mensagem privada entre duas abas (uma de mestre, outra de jogador) e ouvir o bipe.
- [ ] **Step 5: Commit** `feat(painéis): coluna lateral com minimizar e redimensionar`
