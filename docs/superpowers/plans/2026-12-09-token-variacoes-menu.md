# Variações no menu do token: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No menu do botão direito de um token na aba Tokens: todas as variações, reordenar arrastando, ⋮ com Renomear e Excluir, e confirmação para excluir e apagar.

**Architecture:** Duas mensagens novas da biblioteca (`tokenVariantsReorder` e `tokenVariantRename`) seguem o padrão de `tokenVariantDelete`, passando por engine e table-do. A reordenação também sincroniza os tokens no mapa via `syncPlacedTokens`. No cliente, funções puras (rótulo, mover, textos de confirmação) ficam em `tokenMenu.ts` e o `TokenMenu` em `TokensPanel.tsx` é refeito.

**Tech Stack:** TypeScript, React, zod, lucide-react, Vitest (workers pool no worker), Playwright (Edge).

**Spec:** `docs/superpowers/specs/2026-12-09-token-variacoes-menu-design.md`

## Global Constraints

- `TOKEN_VARIANT_NAME_MAX = 32`. O nome é guardado sem espaços nas pontas; nome vazio remove o campo `name`.
- Rótulo sem nome: `Variação N` (N = posição, começando em 1).
- Textos: `Excluir a variação '<rótulo>'?` e `Apagar o token? Os que já estão no mapa continuam lá.`. Botões: `Excluir` e `Apagar`, ambos com `danger: true`.
- Menu do mapa: title da miniatura `N · <rótulo>` quando o token é da minha biblioteca; senão só `Variação N` (como hoje).
- Ícones: `GripVertical` (alça ⠿) e `EllipsisVertical` (⋮) do lucide-react.
- Mensagens novas usam o reqId `k_` (`sendDraft(..., 'k')`), contam no limite de taxa da biblioteca e respondem `draftAck`/`draftReject`.
- Ambiente: memória "PersonalBoard: ambiente". Push só quando o usuário pedir.

## Review Focus

- Reordenar com a lista de ids errada (faltando, sobrando ou repetida) precisa ser recusado com `invalid`, sem mexer nada. Teste na Task 1.
- Reordenar não pode trocar a imagem que um token no mapa está mostrando. Teste na Task 1 (`assetKey` igual, `token.variants` na ordem nova).
- Cancelar a confirmação não pode apagar nada. Teste no e2e da Task 2.
- Soltar uma linha arrastada fora da lista, ou na mesma posição, não envia nada. Teste na Task 2 (`moveVariant` com o mesmo índice devolve `null`).
- Renomear para só espaços equivale a vazio e volta a "Variação N". Teste na Task 1.

---

### Task 1: Servidor e protocolo: reordenar e renomear

**Files:**
- Modify: `packages/shared/src/constants.ts` (constante), `packages/shared/src/token.ts` (`name?: string` em `TokenVariant`), `packages/shared/src/protocol.ts:228-236,326`
- Modify: `apps/worker/src/engine/engine.ts` (após `tokenVariantDelete`, ~linha 612), `apps/worker/src/table-do.ts:199-202,484-488`
- Test: `packages/shared/test/protocol.test.ts` (describe `tokens`), `apps/worker/test/table-do.test.ts` (describe `TableDO — tokens`)

**Interfaces:**
- Produces: `TOKEN_VARIANT_NAME_MAX = 32`; `TokenVariant { id; assetKey; name?: string }`; mensagens `{ t: 'tokenVariantsReorder', reqId, tokenId, order: string[] }` (1..`TOKEN_VARIANT_STORED_MAX` ids) e `{ t: 'tokenVariantRename', reqId, tokenId, variantId, name: string }` (máx. 32); `engine.tokenVariantsReorder(clientId, tokenId, order): TokenResult`, `engine.tokenVariantRename(clientId, tokenId, variantId, name): TokenResult`.

- [ ] **Step 1: Testes do protocolo**

No describe `tokens` de `protocol.test.ts`, teste `'reordenar e renomear variações'`:
- `ok({ t: 'tokenVariantsReorder', reqId: 'r', tokenId: 'tk1', order: ['v1', 'v2'] })` → true; `order: []` → false; 11 ids → false.
- `ok({ t: 'tokenVariantRename', reqId: 'r', tokenId: 'tk1', variantId: 'v1', name: 'Ferido' })` → true; `name: ''` → true; `name: 'x'.repeat(33)` → false.
- `readDraftReqId({ t: 'tokenVariantRename', reqId: 'r7' })` → `'r7'`.

- [ ] **Step 2: Testes do servidor**

No describe `TableDO — tokens`, usando `setup`/`addToken`. Duas variações adicionadas no total já passam do limite de 5/s: esperar 1100 ms entre blocos, como o teste existente.
- `'reordenar: nova ordem para o dono; token no mapa mantém a imagem e troca a ordem'`: token com `[k1, k2, k3]`, colocado no mapa pelo `a` (op `create` com `token: { ref, variants: [k1,k2,k3] }`, `assetKey: k2`, como o teste existente de colocação). Enviar `order: [v3, v1, v2]` (ids). Esperar: `a2` recebe `token` com `variants.map(assetKey) = [k3, k1, k2]`; `gm` recebe `batch` em que o objeto tem `assetKey: k2` e `token.variants: [k3, k1, k2]`.
- `'reordenar: ids faltando, sobrando ou repetidos → invalid; token inexistente → not_found'`: `[v1]`, `[v1, v2, v3, 'vx']`, `[v1, v1, v2]` → `draftReject` `invalid`; a biblioteca não muda (reconectar e conferir o snapshot).
- `'renomear: guarda sem espaços nas pontas; vazio ou só espaços tira o nome; outro dono não acha'`: `'  Ferido '` → `name: 'Ferido'`; `'   '` → a variação sem a chave `name`; `b` renomeando o token de `a` → `not_found`. Nenhum `batch` é enviado ao mestre.

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run test/protocol.test.ts` (packages/shared) e `npx vitest run test/table-do.test.ts -t "tokens"` (apps/worker)
Expected: FAIL (mensagens desconhecidas → recusadas pelo esquema)

- [ ] **Step 4: Implementar**

- Protocolo: as duas mensagens no `ClientMessageSchema`, no tipo `TokenMessage` e em `DRAFT_MESSAGE_TYPES`.
- `tokenVariantsReorder`: `not_found` se o token não existe; `invalid` se `order` não tem exatamente o mesmo conjunto de ids (mesmo tamanho, sem repetir). Monta as variações na ordem nova, `putToken` e devolve `changes: this.syncPlacedTokens(...)`.
- `tokenVariantRename`: `not_found` se não existe o token ou a variação; `name.trim()`; vazio remove a chave `name`. `putToken` e `changes: []`.
- table-do: novos `case` na lista da linha 199 e ramos no ternário de `onToken` (trocar o ternário por um `switch`).

- [ ] **Step 5: Rodar e ver passar**

Run: os dois comandos do Step 3, depois `npx vitest run` em apps/worker e `corepack pnpm typecheck`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add packages/shared apps/worker
git commit -m "feat(tokens): servidor reordena e renomeia variações"
```

### Task 2: Menu do token: lista, arrastar, ⋮, confirmação

**Files:**
- Create: `apps/web/src/ui/chat/tokenMenu.ts`
- Modify: `apps/web/src/store/tableStore.ts` (interface ~linha 107 e ações perto da 525), `apps/web/src/ui/chat/TokensPanel.tsx` (`TokenMenu` e o "Apagar token"), `apps/web/src/ui/ObjectContextMenu.tsx:70-78`, `apps/web/src/styles.css`
- Test: `apps/web/test/token-menu.test.ts`, `apps/web/test/tokens.test.ts`, `e2e/table.spec.ts`

**Interfaces:**
- Consumes: as mensagens da Task 1.
- Produces:
  - `actions.reorderTokenVariants(tokenId: string, order: string[]): void`
  - `actions.renameTokenVariant(tokenId: string, variantId: string, name: string): void`
  - Em `tokenMenu.ts`:
    - `variantLabel(v: TokenVariant, index: number): string`, que devolve o nome ou `Variação ${index + 1}`;
    - `moveVariant(ids: string[], from: number, to: number): string[] | null`, que devolve `null` quando `from === to` ou um índice está fora;
    - `variantDeleteConfirm(label: string): ConfirmOptions`;
    - `TOKEN_DELETE_CONFIRM: ConfirmOptions`.

- [ ] **Step 1: Testes das funções puras e das ações**

`token-menu.test.ts`:
- `variantLabel({ id, assetKey, name: 'Ferido' }, 1) === 'Ferido'` e `variantLabel({ id, assetKey }, 2) === 'Variação 3'`.
- `moveVariant(['a','b','c'], 2, 0)` → `['c','a','b']`; `(…, 0, 2)` → `['b','c','a']`; `(…, 1, 1)` → `null`; `(…, 0, 5)` → `null`.
- `variantDeleteConfirm('Ferido')` → `{ title: "Excluir a variação 'Ferido'?", confirmLabel: 'Excluir', danger: true }` (com `message` não vazio).
- `TOKEN_DELETE_CONFIRM` tem `title: 'Apagar o token? Os que já estão no mapa continuam lá.'`, `confirmLabel: 'Apagar'` e `danger: true`.

Em `tokens.test.ts`, teste `'reordenar e renomear mandam o pedido com reqId de token'`, no mesmo formato do teste de apagar: `reorderTokenVariants('tk1', ['v2','v1'])` e `renameTokenVariant('tk1', 'v1', 'Ferido')` → `[{ t: 'tokenVariantsReorder', tokenId: 'tk1', order: ['v2','v1'] }, { t: 'tokenVariantRename', tokenId: 'tk1', variantId: 'v1', name: 'Ferido' }]`, com reqIds `k_`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run test/token-menu.test.ts test/tokens.test.ts` (apps/web)
Expected: FAIL (o módulo e as ações não existem)

- [ ] **Step 3: Implementar `tokenMenu.ts` e as duas ações**

As ações seguem `deleteTokenVariant` (`sendDraft(..., 'k')`). `renameTokenVariant` corta em `TOKEN_VARIANT_NAME_MAX`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run test/token-menu.test.ts test/tokens.test.ts`
Expected: PASS

- [ ] **Step 5: Refazer o `TokenMenu`**

Ordem: "Adicionar variação"; uma linha por variação (`role="menuitem"`, `aria-label` = rótulo); "Apagar token".
- Cada linha tem: `GripVertical` como alça (`draggable`), a miniatura, o número (`i < 9`) e o rótulo. Também tem um botão `EllipsisVertical` com `aria-label="Opções de <rótulo>"`.
- **Arrastar:** HTML5 drag com tipo próprio (`application/x-mesa-variant`, valor = índice de origem); não usar `TOKEN_DRAG_TYPE`, para não soltar no mapa. Soltar sobre outra linha chama `moveVariant` e, se não for `null`, `reorderTokenVariants`. O menu continua aberto. O `useDismiss` não pode fechar o menu durante o arraste; se fechar, ajustar para ignorar eventos que começam dentro do menu.
- **⋮ abre um submenu** com:
  - "Renomear": troca o rótulo por um `<input maxLength={32}>` com foco. Enter chama `renameTokenVariant` e Esc cancela. Esc não deve fechar o menu inteiro: chamar `stopPropagation` no input.
  - "Excluir variação": só aparece quando há mais de uma. Chama `askConfirm(variantDeleteConfirm(label))` e, se confirmar, `deleteTokenVariant`.
- **"Apagar token":** chama `askConfirm(TOKEN_DELETE_CONFIRM)` e, se confirmar, `deleteToken`. O menu fecha ao abrir a confirmação.

No `ObjectContextMenu`, ler `s.tokens` e achar a entrada `object.token.ref`. Se for minha, o title de cada miniatura vira `${i + 1} · ${variantLabel(...)}`; senão, `Variação ${i + 1}`.

- [ ] **Step 6: e2e**

Novo teste `'tokens: menu da lista mostra todas as variações, reordena arrastando, renomeia e exclui com confirmação'`. A preparação é a mesma do teste `tokens: cria…`: um token e 2 variações adicionadas pelo menu, com moldura 8, 14 e 20 para as imagens serem diferentes. O token vai para o mapa.
1. Menu da lista: três linhas, `Variação 1`, `Variação 2` e `Variação 3`.
2. Arrastar a alça da linha 3 para a linha 1. Conferir `objects(ana)[0].token.variants` na ordem `[v3, v1, v2]` e que `assetKey` não mudou.
3. ⋮ da linha 1 → Renomear → digitar `Ferido` + Enter. A linha mostra `Ferido`.
4. ⋮ de `Ferido` → Excluir variação → **Cancelar**: continuam 3 linhas. De novo → **Excluir**: 2 linhas.
5. "Apagar token" → Cancelar: a lista continua com 1 token. → Apagar: a lista fica vazia e o objeto continua no mapa.

No teste existente `tokens: cria…`, trocar o clique em `menuitem 'Apagar variação 2'` pelo fluxo novo: ⋮ de `Variação 2` → Excluir variação → Excluir.

- [ ] **Step 7: Rodar tudo**

Run: `npx vitest run` (apps/web), `corepack pnpm typecheck`, `corepack pnpm build` e `corepack pnpm exec playwright test -c playwright.edge.config.ts -g "tokens"`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add apps/web e2e/table.spec.ts
git commit -m "feat(tokens): menu da lista com todas as variações, arrastar, renomear e confirmar exclusão"
```
