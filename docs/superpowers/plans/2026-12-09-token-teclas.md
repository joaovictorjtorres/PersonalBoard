# Troca de variação do token pelas teclas 1 a 9: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Com um token selecionado no mapa, as teclas 1 a 9 trocam a imagem. O limite passa a ser de 9 imagens por token.

**Architecture:** Uma função pura decide qual imagem cada tecla escolhe. `useKeyboard` chama essa função e depois a ação `setTokenVariant`, que já existe. O limite para adicionar cai para 9, mas o esquema dos objetos do mapa continua aceitando 10 por compatibilidade.

**Tech Stack:** TypeScript, React, zod, Vitest, Playwright (Edge), Cloudflare Workers (Durable Objects).

**Spec:** `docs/superpowers/specs/2026-12-09-token-teclas-design.md`

## Global Constraints

- `TOKEN_VARIANT_LIMIT` = 9 (para adicionar). O esquema de objetos do mapa aceita até 10 (`TOKEN_VARIANT_STORED_MAX` = 10).
- Tecla `1` = original (`token.variants[0]`), `2`–`9` = `variants[1..8]`.
- Só com um token selecionado (`selectedId` definido e `selection` vazio). Ignorar quando o foco estiver em campo de texto (`isTypingTarget`) ou com Ctrl/Alt/Meta pressionados.
- Texto do aviso: `Limite de 9 variações`.
- Ambiente: ver a memória "PersonalBoard: ambiente" (PATH do node, `corepack pnpm`, e2e com `playwright.edge.config.ts`).
- Nunca fazer push sem pedido do usuário.

## Review Focus

- Token já guardado com 10 imagens: precisa continuar carregando (snapshot e update) sem erro de esquema. O teste fica na Task 1.
- Tecla apertada com o foco no chat ou nas notas: não pode trocar o token. Vem de graça porque a checagem `isTypingTarget` acontece antes de tudo. Quem revisar deve conferir que a nova verificação foi colocada depois dela.
- Seleção em área contendo um token: a tecla não faz nada. O teste fica na Task 2 (função pura com `selection` presente).
- Objeto selecionado que não é token (forma, traço, imagem comum): a tecla não faz nada. O teste fica na Task 2.
- Tecla da imagem que já está ativa: não deve gerar operação nem entrada de desfazer. `setTokenVariant` já retorna cedo nesse caso; a Task 2 testa que a função devolve a chave e quem revisar confere essa parte.

---

### Task 1: Limite de 9 imagens, sem quebrar tokens antigos

**Files:**
- Modify: `packages/shared/src/constants.ts:72`
- Modify: `packages/shared/src/model.ts:2,79`
- Test: `packages/shared/test/protocol.test.ts:358`
- Test: `apps/worker/test/table-do.test.ts:1331-1343`
- Test: `apps/web/test/tokens.test.ts:82`

**Interfaces:**
- Produces: `TOKEN_VARIANT_LIMIT = 9` e `TOKEN_VARIANT_STORED_MAX = 10`, exportados de `@mesa/shared`.

- [ ] **Step 1: Ajustar os testes para os valores novos**

Em `protocol.test.ts`:
```ts
expect([TOKEN_LIMIT, TOKEN_VARIANT_LIMIT, TOKEN_VARIANT_STORED_MAX]).toEqual([100, 9, 10])
```
Novo teste no mesmo arquivo, `'objeto do mapa: token antigo com 10 imagens ainda é válido, 11 não'`: monta um objeto `image` válido com `token: { ref: 'tk1', variants: Array(10).fill(k1) }` e espera `TableObjectSchema.safeParse(...).success === true`; com 11, `false`.

Em `table-do.test.ts`, no teste `'variações: adicionar, limite de 10, ...'`: renomear para `limite de 9`, trocar `length: 8` por `length: 7` (total 9) e manter a expectativa `variants_full` no `v11`.

Em `tokens.test.ts:82`: `expect(text('variants_full')).toBe('Limite de 9 variações')`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run test/protocol.test.ts` (em packages/shared), `npx vitest run test/tokens.test.ts` (em apps/web) e `npx vitest run test/table-do.test.ts -t "variações"` (em apps/worker)
Expected: FAIL (`TOKEN_VARIANT_STORED_MAX` não existe; limite ainda 10; texto ainda "10").

- [ ] **Step 3: Implementar**

Em `constants.ts`: `TOKEN_VARIANT_LIMIT = 9` e `TOKEN_VARIANT_STORED_MAX = 10`, com o comentário "tokens antigos podem ter 10". Em `model.ts:79`: `.max(TOKEN_VARIANT_STORED_MAX)`. O motor (`engine.ts:598`) e o reducer (`reducers.ts:811`) já usam `TOKEN_VARIANT_LIMIT` e não mudam.

- [ ] **Step 4: Rodar e ver passar**

Run: os mesmos três comandos do Step 2 e `corepack pnpm typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/worker/test/table-do.test.ts apps/web/test/tokens.test.ts
git commit -m "feat(tokens): limite de 9 imagens por token; tokens antigos com 10 continuam válidos"
```

### Task 2: Teclas 1 a 9 e número no menu

**Files:**
- Create: `apps/web/src/lib/tokenKeys.ts`
- Modify: `apps/web/src/ui/useKeyboard.ts`
- Modify: `apps/web/src/ui/ObjectContextMenu.tsx:70-78`
- Modify: `apps/web/src/styles.css` (estilo do número)
- Test: `apps/web/test/token-keys.test.ts`
- Test: `e2e/table.spec.ts` (teste `tokens: cria com moldura...`)

**Interfaces:**
- Consumes: `actions.setTokenVariant(objectId: string, assetKey: string): void` (já existe).
- Produces: `variantForKey(object: TableObject | undefined, key: string): string | null`, que devolve a chave da imagem para a tecla, ou `null`.

- [ ] **Step 1: Teste da função pura**

`apps/web/test/token-keys.test.ts`, com um token `t` de 3 variações `[a, b, c]`:
- `variantForKey(t, '1') === a`, `'3' === c`, `'4' === null` (sem imagem).
- `'0'`, `'a'` e `'Enter'` → `null`.
- Token com 10 variações: `'9'` → `variants[8]`. A 10ª nunca é devolvida.
- `undefined`, imagem sem `token` e forma → `null`.
- Tecla da imagem atual (`t.assetKey === a`, tecla `'1'`) → `a`. Não gera operação porque `setTokenVariant` já ignora esse caso.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run test/token-keys.test.ts` (em apps/web)
Expected: FAIL (o módulo não existe)

- [ ] **Step 3: Implementar `variantForKey` e ligar no teclado**

`tokenKeys.ts`: aceitar só `/^[1-9]$/`, mapear para `object.token.variants[n - 1]` e devolver `null` em qualquer outro caso. Em `useKeyboard.ts`, depois do `return` de Ctrl/Alt/Meta e antes do `switch`: se `!selection && selectedId`, calcular `variantForKey(store.getState().objects[selectedId], e.key)`. Se não for `null`, chamar `actions.setTokenVariant(selectedId, key)` e `return`. No teclado numérico com NumLock, `e.key` também é `'1'`…`'9'`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run test/token-keys.test.ts`
Expected: PASS

- [ ] **Step 5: Número no menu**

Em `ObjectContextMenu.tsx`, dentro de cada botão de variação com `i < 9`, colocar `<span className="token-variant-key" aria-hidden>{i + 1}</span>` sobre a miniatura (canto, fonte pequena, em `styles.css`). O `aria-label` `Variação N` não muda, porque o e2e depende dele.

- [ ] **Step 6: e2e**

No teste `tokens: cria com moldura...`, logo depois de `expect.poll(... gm ...).toBe(second)`, antes do bloco "Apagar a variação atual":
```ts
// Teclas: com o token selecionado, 1 volta para a base, 9 (sem imagem) não muda, 2 vai para a segunda.
await ana.keyboard.press('Escape')
await ana.mouse.click(obj.x + obj.width / 2, obj.y + obj.height / 2)
await ana.keyboard.press('1')
await expect.poll(async () => ((await objects(gm)) as any[])[0].assetKey).toBe(placed.assetKey)
await ana.keyboard.press('9')
await ana.keyboard.press('2')
await expect.poll(async () => ((await objects(gm)) as any[])[0].assetKey).toBe(second)
```

- [ ] **Step 7: Rodar tudo**

Run: `npx vitest run` (em apps/web), `corepack pnpm typecheck` e `corepack pnpm exec playwright test -c playwright.edge.config.ts -g "tokens: cria"`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add apps/web e2e/table.spec.ts
git commit -m "feat(tokens): teclas 1 a 9 trocam a variação do token selecionado"
```
