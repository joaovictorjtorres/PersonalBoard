# Soundboard: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Painel flutuante "Sons" com pastas, pads paginados, toque para todos (sobreposto), volume por som e volume geral pessoal, permissões por pasta e Ctrl+Q do mestre.

**Architecture:** Sons e pastas ficam no SQLite do Durable Object da mesa, como os tokens, e os arquivos no R2 pelo upload que já existe, agora aceitando áudio. Toda mudança reenvia a cada conexão a sua visão filtrada (`soundboard`), mais a lista de chaves para baixar antes. Tocar é `soundPlay`: o servidor confere e manda `soundPlayed` a todos. No navegador, um `SoundPlayer` (Web Audio) decodifica com antecedência e toca uma fonte nova por toque. O painel usa uma `FloatingWindow` extraída da janela de Turnos.

**Tech Stack:** TypeScript, zod, React, zustand, Web Audio, Cloudflare Workers + Durable Objects (SQLite), R2, Vitest (workers pool no worker), Playwright (Edge).

**Spec:** `docs/superpowers/specs/2026-12-09-soundboard-design.md`

## Global Constraints

- Limites: `SOUND_LIMIT = 300`, `SOUND_FOLDER_LIMIT = 30`, `SOUND_NAME_MAX = 40`, `SOUNDS_PER_PAGE = 20`, `SOUND_MAX_SECONDS = 30`, `SOUND_BLOCK_MS = 5000`, `SOUND_PLAY_RATE_PER_SEC = 10`. Volume é inteiro de 0 a 100: padrão do som 100, padrão do volume geral 80.
- Tipos de áudio aceitos no upload: `audio/mpeg`, `audio/ogg`, `audio/wav`, `audio/x-wav`, `audio/mp4`. Tamanho máximo continua `MAX_UPLOAD_BYTES` (10 MB).
- Textos fixos:
  - aviso de som longo: `Som longo demais (máx. 30 s)`;
  - aviso de áudio bloqueado: `Clique para ativar o som`;
  - confirmação na Todos: `Apagar o som de vez?`;
  - escolha numa pasta: botões `Só desta pasta` e `Apagar de vez`;
  - jogador: `Tirar da pasta`;
  - excluir pasta: `Excluir a pasta '<nome>'? Os sons continuam em Todos.`.
- Sigilo:
  - O jogador só recebe metadados das pastas liberadas para ele e dos sons dessas pastas, e as pastas dele chegam com `access: []`.
  - A lista `players` só vai para o mestre.
  - `soundKeys` (todas as chaves) vai para todos.
  - `soundPlayed` não diz quem tocou.
- Respostas das ações do soundboard (exceto tocar e parar): `draftAck`/`draftReject` com reqId `s_` (via `sendDraft(..., 's')`), no mesmo limite de 5 por segundo da biblioteca. `soundPlay` e `soundStopAll` não têm reqId nem resposta.
- Repositório público: nada sobre recursos secretos no código, nos testes ou nos commits. Push só quando o usuário pedir. Ambiente: memória "PersonalBoard: ambiente".
- Depois de mudar o site: `corepack pnpm build`, porque o servidor local da porta 8787 serve `apps/web/dist`.

## Review Focus

- Jogador cujo acesso foi tirado enquanto o painel está aberto: a pasta e os sons dela somem na hora, e um `soundPlay` de um som dela é recusado. Teste na Task 4.
- Mestre excluindo de vez um som que está em várias pastas: o som some de todas e nenhum `soundIds` fica com id órfão. Teste na Task 3.
- Navegador com o áudio ainda bloqueado recebendo vários toques: nenhum erro, o aviso aparece uma vez só e, depois do clique, os próximos toques soam. Teste na Task 5 (`SoundPlayer` com contexto falso suspenso).
- Toque recebido de um arquivo que ainda está baixando: toca quando terminar (sem perder o toque), mas não se o Ctrl+Q chegou antes. Teste na Task 5.
- Mestre removendo um jogador da mesa: o id dele sai do `access` de todas as pastas. Teste na Task 3.

---

### Task 1: Tipos, constantes, protocolo e upload de áudio

**Files:**
- Create: `packages/shared/src/sound.ts`
- Modify: `packages/shared/src/constants.ts`, `packages/shared/src/index.ts` (exportar), `packages/shared/src/draft.ts:19` (motivos), `packages/shared/src/protocol.ts` (mensagens, `Snapshot`, `DRAFT_MESSAGE_TYPES`)
- Test: `packages/shared/test/protocol.test.ts`, `apps/worker/test/files.test.ts`

**Interfaces:**
- Produces, em `sound.ts`:
  ```ts
  export interface SoundEntry { id: string; name: string; assetKey: string; volume: number; at: number; by: string }
  export interface SoundFolder { id: string; name: string; soundIds: string[]; access: string[] }
  export interface SoundPlayerInfo { clientId: string; nickname: string; color: string }
  export interface SoundboardView { sounds: SoundEntry[]; folders: SoundFolder[]; players?: SoundPlayerInfo[] }
  export const EMPTY_SOUNDBOARD: SoundboardView
  ```
- Constantes da seção Global Constraints e `ALLOWED_AUDIO_TYPES` (lista acima). `ALLOWED_UPLOAD_TYPES` passa a ser imagens + áudio.
- `DraftRejectReason` ganha `'forbidden' | 'sounds_full' | 'folders_full'`.
- `ClientMessage` ganha (nomes de campos exatos):
  - `soundAdd { reqId, assetKey, name, folderId?: string }`
  - `soundUpdate { reqId, soundId, name?: string, volume?: number }`
  - `soundDelete { reqId, soundId }`
  - `folderAdd { reqId, name }`
  - `folderUpdate { reqId, folderId, name?: string, access?: string[] }`
  - `folderDelete { reqId, folderId }`
  - `folderSound { reqId, folderId, soundId, inFolder: boolean }`
  - `soundPlay { soundId }`
  - `soundStopAll {}`

  Os nomes são `z.string().trim().min(1).max(40)`. O volume é `z.number().int().min(0).max(100)`. `access` tem no máximo 100 ids. Tipo `SoundMessage` = união das sete primeiras.
- `ServerMessage` ganha:
  - `{ t: 'soundboard'; view: SoundboardView; soundKeys: string[] }`
  - `{ t: 'soundPlayed'; soundId: string; assetKey: string; volume: number }`
  - `{ t: 'soundStopped'; blockMs: number }`
- `Snapshot` ganha `soundboard?: SoundboardView`, `soundKeys?: string[]` e `soundBlockMs?: number`. Os dois primeiros ausentes valem vazio. `soundBlockMs` é o que falta do bloqueio; 0 ou ausente = sem bloqueio.

- [ ] **Step 1: Testes**

Em `protocol.test.ts`, describe `'soundboard'`:
- cada uma das 9 mensagens válidas → `true`;
- nome `''` → false, `' '.repeat(3)` → false, `'x'.repeat(41)` → false;
- volume `101`, `-1` e `50.5` → false;
- `access` com 101 ids → false;
- `readDraftReqId({ t: 'folderSound', reqId: 's_1' })` → `'s_1'`;
- `readDraftReqId({ t: 'soundPlay', soundId: 'x' })` → `null`.

Em `files.test.ts`: o upload de `audio/mpeg` responde 201 com `assetKey`, `audio/flac` responde 415, e as imagens continuam passando. Seguir o formato dos testes de upload que já existem.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run test/protocol.test.ts` (packages/shared) e `npx vitest run test/files.test.ts` (apps/worker)
Expected: FAIL

- [ ] **Step 3: Implementar** (tipos, constantes e mensagens como acima)

- [ ] **Step 4: Rodar e ver passar** (mesmos comandos e `corepack pnpm typecheck`)
Expected: PASS

- [ ] **Step 5: Commit** `feat(sons): tipos, protocolo e upload de áudio`

### Task 2: Armazenamento de sons e pastas

**Files:**
- Modify: `apps/worker/src/engine/store.ts`, `sql-store.ts` (tabelas `sounds` e `sound_folders`, no padrão de `tokens`, com `seq` para manter a ordem de criação), `memory-store.ts`
- Test: `apps/worker/test/store-contract.ts` (vale para os dois stores), `apps/worker/test/sql-store.test.ts`

**Interfaces:**
- Produces, na interface `Store`:
  ```ts
  listSounds(): SoundEntry[]            // ordem de criação
  getSound(id: string): SoundEntry | null
  putSound(s: SoundEntry): void         // insere no fim ou substitui mantendo a posição
  deleteSound(id: string): void
  listSoundFolders(): SoundFolder[]     // ordem de criação
  getSoundFolder(id: string): SoundFolder | null
  putSoundFolder(f: SoundFolder): void
  deleteSoundFolder(id: string): void
  listSoundKeys(): string[]             // assetKey de todos os sons, sem repetir
  ```

- [ ] **Step 1: Teste de contrato** `'sons e pastas: ordem de criação, substituir mantém a posição, apagar, chaves sem repetir'`. São 3 sons, dois deles com o mesmo `assetKey`. Esperado:
  - `listSounds` em ordem;
  - `putSound` alterado mantém a posição;
  - `deleteSound` remove;
  - `listSoundKeys` tem 2 chaves;
  - o mesmo para as pastas.

- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run test/sql-store.test.ts test/engine.test.ts` (apps/worker). Expected: FAIL

- [ ] **Step 3: Implementar nos dois stores**

- [ ] **Step 4: Rodar e ver passar.** Expected: PASS

- [ ] **Step 5: Commit** `feat(sons): armazenamento de sons e pastas`

### Task 3: Regras no motor

**Files:**
- Modify: `apps/worker/src/engine/engine.ts` (métodos novos, `snapshot`, `memberRemove`)
- Test: `apps/worker/test/engine.test.ts`

**Interfaces:**
- Consumes: Store da Task 2.
- Produces:
  ```ts
  type SoundResult = { ok: true } | { ok: false; reason: DraftRejectReason }
  soundAdd(clientId: string, role: Role, assetKey: string, name: string, folderId?: string): SoundResult
  soundUpdate(role: Role, soundId: string, patch: { name?: string; volume?: number }): SoundResult
  soundDelete(role: Role, soundId: string): SoundResult
  folderAdd(role: Role, name: string): SoundResult
  folderUpdate(role: Role, folderId: string, patch: { name?: string; access?: string[] }): SoundResult
  folderDelete(role: Role, folderId: string): SoundResult
  folderSound(clientId: string, role: Role, folderId: string, soundId: string, inFolder: boolean): SoundResult
  soundPlay(clientId: string, role: Role, soundId: string): SoundEntry | null   // null = recusado
  soundStopAll(role: Role): boolean                                            // false = não é mestre
  soundBlockRemaining(): number                                               // ms, 0 = livre
  soundboardView(viewerId: string, role: Role): SoundboardView
  ```
- Regras:
  - **Mestre:** tudo.
  - **Jogador:**
    - `soundAdd` só com `folderId` de uma pasta liberada para ele; sem pasta ou sem acesso → `forbidden`.
    - `folderSound` só com `inFolder: false`, num som com `by === clientId` e numa pasta liberada; senão → `forbidden`.
    - Os demais → `forbidden`.
  - **Toque:** o jogador só toca um som que está numa pasta dele e só quando `soundBlockRemaining() === 0`. O mestre ignora o bloqueio.
  - **`soundStopAll`:** bloqueio = `now + SOUND_BLOCK_MS`, usando `this.now()`.
  - **Erros:**
    - id inexistente → `not_found`;
    - 300 sons → `sounds_full`;
    - 30 pastas → `folders_full`;
    - `soundAdd` com o mesmo `assetKey` já existente → cria outro som (o mesmo arquivo pode ter dois nomes).
  - **Apagar e acesso:**
    - `soundDelete` tira o id de todas as pastas.
    - `folderUpdate.access` guarda só ids de jogadores que existem, sem repetir.
    - `memberRemove` tira o id do `access` de todas as pastas.
  - **`soundboardView`:**
    - Mestre: tudo, mais `players` com todos os membros `role === 'player'` guardados.
    - Jogador: só as pastas com o id dele em `access` (devolvidas com `access: []`) e só os sons dessas pastas, sem `players`.
  - `snapshot` passa a incluir `soundboard`, `soundKeys` e `soundBlockMs`.
  - Novo som: `volume: 100`, `at: this.now()`, `by: clientId`, `id: 'snd_' + uuid`. Nova pasta: `id: 'sf_' + uuid`, `soundIds: []`, `access: []`.

- [ ] **Step 1: Testes no `engine.test.ts`** (describe `'soundboard'`, com `MemoryStore` e relógio controlável, como os testes do motor que já existem):
  - `'mestre cria pasta e som; som na pasta aparece na Todos e na pasta'`
  - `'jogador: envia só em pasta liberada; sem pasta ou pasta alheia → forbidden'`
  - `'jogador tira da pasta só o som que ele enviou; som do mestre → forbidden; nunca adiciona'`
  - `'jogador não renomeia, não muda volume, não apaga, não mexe em pastas → forbidden'`
  - `'apagar de vez tira o som de todas as pastas'`
  - `'visão do jogador: só pastas liberadas (access vazio), só sons delas, sem players'`
  - `'visão do mestre: players com todos os jogadores guardados, mesmo os não vistos há mais de 7 dias'`
  - `'tocar: jogador só som das pastas dele; acesso tirado → recusado'`
  - `'parar tudo: bloqueia jogador por 5000 ms, mestre continua; depois de 5000 ms libera'`
  - `'limites: 300 sons → sounds_full; 30 pastas → folders_full'`
  - `'remover jogador tira o id dele de todas as pastas'`
  - `'access ignora ids desconhecidos e repetidos'`

- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run test/engine.test.ts -t soundboard`. Expected: FAIL

- [ ] **Step 3: Implementar**

- [ ] **Step 4: Rodar e ver passar** (e `npx vitest run test/engine.test.ts` completo). Expected: PASS

- [ ] **Step 5: Commit** `feat(sons): regras do soundboard no motor`

### Task 4: Servidor da mesa: rotas, envios filtrados, toque e parar

**Files:**
- Modify: `apps/worker/src/table-do.ts` (rotas novas, `onSound`, limitador de toques, `listAssetKeys`)
- Test: `apps/worker/test/table-do.test.ts` (describe novo `'TableDO — soundboard'`)

**Interfaces:**
- Consumes: os métodos da Task 3.
- Produces o comportamento:
  - Ação com sucesso: `draftAck` para quem pediu e, para cada conexão, `{ t: 'soundboard', view: engine.soundboardView(att.clientId, att.role), soundKeys }`.
  - Falha: `draftReject` com o motivo.
  - `soundPlay`: passa pelo `soundLimiter = new RateLimiter(SOUND_PLAY_RATE_PER_SEC, 1000)`. Se aceito, `soundPlayed` vai para todos, inclusive quem tocou. Recusado: nada.
  - `soundStopAll` do mestre: `{ t: 'soundStopped', blockMs: SOUND_BLOCK_MS }` para todos.
  - `listAssetKeys` inclui `store.listSoundKeys()`.
  - Remover um membro (`memberRemove`) também reenvia `soundboard` a todos.

- [ ] **Step 1: Testes** (mestre `gm`, jogadores `a` e `b`, com `setup` no padrão do describe de tokens):
  - `'mestre cria pasta, libera para Ana e envia som nela: Ana recebe a pasta; Bia não recebe nome nenhum, só soundKeys'`. Conferir `b.messages` filtradas por `t === 'soundboard'`: `view.folders` vazio, `view.sounds` vazio, `soundKeys` com a chave.
  - `'tocar: todos recebem soundPlayed sem quem tocou; Bia (sem pasta) não consegue tocar'`. `Object.keys` de `soundPlayed` = `['t','soundId','assetKey','volume']`.
  - `'cinco cliques seguidos tocam cinco vezes'`: 5 `soundPlay` → 5 `soundPlayed` em `gm`.
  - `'Ctrl+Q: soundStopped para todos; toque de jogador recusado; do mestre passa'`.
  - `'acesso tirado: Ana recebe soundboard sem a pasta e não toca mais'`.
  - `'listAssetKeys inclui os sons'`, via `runInDurableObject`, como no teste que já existe para tokens ou rascunho.
  - `'welcome traz soundboard filtrado, soundKeys e soundBlockMs'`.

- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run test/table-do.test.ts -t soundboard`. Expected: FAIL

- [ ] **Step 3: Implementar**

- [ ] **Step 4: Rodar e ver passar** (e `npx vitest run` completo em apps/worker). Expected: PASS

- [ ] **Step 5: Commit** `feat(sons): servidor da mesa envia visões filtradas, toca e para`

### Task 5: Navegador: player de áudio, preferências e estado

**Files:**
- Create: `apps/web/src/lib/soundPlayer.ts`, `apps/web/src/lib/soundFile.ts`, `apps/web/src/lib/soundPrefs.ts`
- Modify: `apps/web/src/store/state.ts`, `apps/web/src/store/reducers.ts` (`welcome`, `soundboard`, `soundPlayed`, `soundStopped`), `apps/web/src/store/tableStore.ts` (ações), `apps/web/src/ui/DebugPanel.tsx` (contador)
- Test: `apps/web/test/sound-player.test.ts`, `apps/web/test/sound-file.test.ts`, `apps/web/test/sounds-store.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // soundPlayer.ts — ctx e fetch injetáveis para teste
  export interface AudioLike { state: string; currentTime: number; resume(): Promise<void>; decodeAudioData(b: ArrayBuffer): Promise<{ duration: number }>; createBufferSource(): any; createGain(): any; destination: unknown }
  export class SoundPlayer {
    constructor(makeCtx: () => AudioLike, fetchBytes: (assetKey: string) => Promise<ArrayBuffer>, onNeedsUnlock: () => void)
    preload(keys: string[]): void
    play(assetKey: string, volume: number): void   // volume do som (0..100) × geral
    stopAll(): void
    setMasterVolume(v: number): void               // 0..100
    unlock(): void
  }
  // soundFile.ts
  export function soundNameFromFile(fileName: string): string          // "espadada.mp3" → "Espadada", até 40
  export function isAllowedAudio(type: string): boolean
  export function pageSlice<T>(items: T[], page: number): { items: T[]; page: number; pages: number } // 20 por página, page corrigida para o intervalo
  // soundPrefs.ts
  export function readSoundVolume(): number   // localStorage 'mesa:soundVolume', padrão 80, inválido → 80
  export function writeSoundVolume(v: number): void
  ```
- Regras do `SoundPlayer`:
  - Cada `play` cria uma fonte e um ganho novos, `gain = (volume/100) × (geral/100)`.
  - Buffers decodificados ficam guardados por `assetKey`.
  - Buffer com `duration > 30` nunca toca.
  - `play` de uma chave ainda carregando espera o carregamento e toca, exceto se houve `stopAll` no meio (controlar com um contador de "geração").
  - Contexto `suspended`: chama `onNeedsUnlock` uma vez até o próximo `unlock()`. O toque recebido assim não toca.
  - `stopAll` para todas as fontes ativas.
- Estado:
  - `soundboard: SoundboardView` e `soundKeys: string[]`.
  - `soundBlockedUntil: number` (`performance.now()` + ms).
  - `soundPulse: Record<string, number>` (contador por `soundId`, para piscar).
  - `soundsReceived: number` (debug).
  - `soundVolume: number`.
  - `soundUnlockNeeded: boolean`.
- Ações:
  - `uploadSounds(files: File[], folderId: string | null): Promise<void>`: para cada arquivo, tipo inválido → aviso `Formato não suportado`. A duração é medida decodificando com um `AudioContext` próprio; se passar de 30 s, aviso `Som longo demais (máx. 30 s)` e o arquivo é pulado. Depois, `uploadAsset` e `soundAdd`.
  - Envio pelo `sendDraft(..., 's')`: `playSound(soundId)`, `stopAllSounds()`, `updateSound(soundId, patch)`, `deleteSound(soundId)`, `setSoundInFolder(folderId, soundId, inFolder)`, `addFolder(name)`, `updateFolder(folderId, patch)`, `deleteFolder(folderId)`.
  - `setSoundVolume(v)` grava e chama `player.setMasterVolume`.
  - `unlockSound()`.
  - `soundPlay` e `soundStopAll` saem pelo socket sem reqId.
- Reducers:
  - `soundPlayed` chama `player.play`, incrementa `soundPulse[soundId]` e `soundsReceived`.
  - `soundStopped` chama `player.stopAll()` e define `soundBlockedUntil`.
  - `soundboard` e `welcome` atualizam o estado e chamam `player.preload(soundKeys)`.

  O player vive no `tableStore` (um por mesa), criado com `new AudioContext()` e `fetch('/files/' + key)`.

- [ ] **Step 1: Testes**
  - `sound-player.test.ts` (contexto falso que registra fontes criadas, ganhos e `stop`):
    - `'cada toque cria uma fonte nova: dois toques seguidos tocam os dois'`
    - `'ganho = volume do som × volume geral'` (som 60, geral 50 → 0.3)
    - `'som com mais de 30 s não toca'`
    - `'toque durante o carregamento toca quando termina; stopAll antes cancela'`
    - `'contexto suspenso: avisa uma vez só, não toca; depois de unlock toca'`
    - `'stopAll para todas as fontes ativas'`
  - `sound-file.test.ts`:
    - `soundNameFromFile('espadada.mp3') === 'Espadada'`
    - `soundNameFromFile('porta.rangendo.ogg') === 'Porta.rangendo'`
    - 50 caracteres → 40
    - `isAllowedAudio('audio/mpeg')` → true e `('audio/flac')` → false
    - `pageSlice` com 45 itens: a página 1 tem 20, a página 3 tem 5, a página 9 vira a 3, e `pages === 3`
  - `sounds-store.test.ts` (no formato de `tokens.test.ts`, com `FakeSocket` e um player falso injetado):
    - `'welcome e soundboard atualizam o estado e mandam baixar as chaves'`
    - `'soundPlayed toca e pisca o pad'`
    - `'soundStopped para tudo e bloqueia por blockMs'`
    - `'ações mandam as mensagens certas (reqId s_; tocar e parar sem reqId)'`
    - `'volume geral grava e vai para o player'`

- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run test/sound-player.test.ts test/sound-file.test.ts test/sounds-store.test.ts` (apps/web). Expected: FAIL

- [ ] **Step 3: Implementar** (injetar o player na criação do store, permitindo um falso nos testes, no mesmo estilo do `WebSocketLike`)

- [ ] **Step 4: Rodar e ver passar** (e `npx vitest run` completo em apps/web, mais `corepack pnpm typecheck`). Expected: PASS

- [ ] **Step 5: Commit** `feat(sons): player de áudio, preferências e estado no navegador`

### Task 6: Janela flutuante reaproveitável

**Files:**
- Create: `apps/web/src/ui/FloatingWindow.tsx`, `apps/web/src/ui/windowPrefs.ts` (versão genérica de `turns/windowPrefs.ts`)
- Modify: `apps/web/src/ui/turns/TurnsWindow.tsx`, `apps/web/src/ui/turns/windowPrefs.ts` (passa a usar o genérico, com a mesma chave `mesa:turns:<mesa>`)
- Test: `apps/web/test/window-prefs.test.ts` (novo) e os testes atuais de turnos (unidade e e2e) sem mudança

**Interfaces:**
- Produces:
  ```ts
  export interface WindowPrefs { x: number | null; y: number | null; minimized: boolean }
  export function readWindowPrefs(key: string): WindowPrefs
  export function writeWindowPrefs(key: string, prefs: WindowPrefs): void
  export function FloatingWindow(props: {
    label: string; title: ReactNode; prefsKey: string; width: number
    headerActions?: ReactNode   // botões extras na faixa (ex.: Fechar)
    className?: string; children: ReactNode
  }): JSX.Element
  ```

  Arrastar pela faixa (limiar e limites de tela como hoje), minimizar e clicar na faixa minimizada para reabrir. A posição padrão é centralizada no topo, como a de Turnos.

- [ ] **Step 1: Teste** `window-prefs.test.ts`:
  - chave inexistente → padrão;
  - JSON corrompido → padrão;
  - grava e lê de volta;
  - a chave antiga de turnos (`mesa:turns:abc`) continua sendo lida.

- [ ] **Step 2: Rodar e ver falhar.** Expected: FAIL

- [ ] **Step 3: Implementar e passar a TurnsWindow para a FloatingWindow** sem mudar textos, `aria-label` e o botão "Fechar para todos".

- [ ] **Step 4: Rodar** `npx vitest run` (apps/web) e `corepack pnpm exec playwright test -c playwright.edge.config.ts -g "turno"`. Expected: PASS (os testes de turnos sem nenhuma mudança)

- [ ] **Step 5: Commit** `refactor(ui): janela flutuante reaproveitável (Turnos usa)`

### Task 7: Painel "Sons", botão, menus e Ctrl+Q

**Files:**
- Create: `apps/web/src/ui/sounds/SoundsPanel.tsx`, `apps/web/src/ui/sounds/SoundMenu.tsx` (botão direito no pad), `apps/web/src/ui/sounds/FolderMenu.tsx` (botão direito na aba), `apps/web/src/ui/sounds/soundsPrefs.ts` (aberto ou fechado por mesa, `mesa:sounds:<mesa>:open`)
- Modify: `apps/web/src/ui/Toolbar.tsx` (botão `Volume2`, `aria-label="Sons"`, para todos), `apps/web/src/ui/TablePage.tsx` (renderiza o painel), `apps/web/src/ui/useKeyboard.ts` (Ctrl+Q antes do `isTypingTarget`, só o mestre, com `preventDefault`), `apps/web/src/styles.css`
- Test: `e2e/sounds.spec.ts` (novo; copiar `newTable` e `open` de `table.spec.ts` ou extrair para `e2e/helpers.ts` se for simples) e `apps/web/test/keyboard-sounds.test.ts` (se o Ctrl+Q ficar numa função pura `shouldStopAllSounds(e, isGm): boolean`)

**Interfaces:**
- Consumes: as ações e o estado da Task 5 e a `FloatingWindow` da Task 6.
- Comportamento (texto do spec):
  - **Painel** (`label="Sons"`, título "Sons", ação extra Fechar):
    - no topo, `input[type=range]` com `aria-label="Volume dos sons"` e o valor em %;
    - abas de pasta (`role="tab"`): "Todos" e "+ pasta" só para o mestre;
    - a grade de pads (`role="button"`, nome = nome do som) com `pageSlice` e `‹ 1/3 ›`;
    - "+ enviar som" (`input type=file multiple accept="audio/*"`, `data-testid="sound-input"`), escondido para o jogador na Todos e para quem não tem pasta.
  - **Jogador sem pasta** vê só o volume e o texto `Nenhuma pasta liberada para você.`.
  - **Pad:**
    - clique esquerdo chama `playSound`;
    - pisca (classe `pulse` por ~300 ms) quando `soundPulse[id]` muda;
    - bloqueado: pads apagados (`disabled`) e um contador `Sons bloqueados: Ns`, só para o jogador.
  - **`SoundMenu`, para o mestre:**
    - Renomear: campo na própria linha, Enter salva e Esc cancela;
    - Volume: `input[type=range]` 0–100 que envia ao soltar;
    - Colocar em pasta: lista com ✔ que alterna `setSoundInFolder`;
    - Excluir: na Todos, `askConfirm` "Apagar o som de vez?"; numa pasta, `askChoice` com `Só desta pasta` (alternativa) e `Apagar de vez` (confirmar, `danger`).
  - **`SoundMenu`, para o jogador:** só `Tirar da pasta`, e só se `sound.by === self.clientId`, com `askConfirm`. Nos outros sons, o menu não abre.
  - **`FolderMenu`, só para o mestre:**
    - Renomear;
    - Quem tem acesso: caixas de marcar com `players` ∪ jogadores de `members`, sem repetir por `clientId`, e cada clique chama `updateFolder` com a lista nova;
    - Excluir pasta: `askConfirm` com o texto dos Global Constraints.
  - **Aviso de áudio bloqueado:** com `soundUnlockNeeded`, mostra um aviso fixo `Clique para ativar o som`. O próximo `pointerdown` na página chama `unlockSound()`.
  - **"+ pasta":** pede o nome num campo na própria aba (Enter cria) e chama `addFolder`.

- [ ] **Step 1: e2e** `e2e/sounds.spec.ts`. A fixture `WAV` é um WAV PCM de 0,2 s gerado no próprio teste (cabeçalho de 44 bytes + zeros). Teste `'soundboard: mestre organiza, Ana toca e envia na pasta dela, Bia só ajusta o volume; Ctrl+Q bloqueia'`:
  1. O mestre abre "Sons", cria a pasta `Combate`, envia `espadada.wav` na Todos e põe o som em `Combate` pelo botão direito → Colocar em pasta.
  2. FolderMenu de `Combate` → Quem tem acesso → marca Ana.
  3. Ana vê a aba `Combate` e o pad `Espadada`, mas não vê `Todos`. Bia vê só `Volume dos sons` e `Nenhuma pasta liberada para você.`.
  4. Ana clica no pad duas vezes. O contador de debug "sons recebidos" do mestre e da Bia chega a 2.
  5. Ana envia `porta.wav` em `Combate`: aparece para ela e na Todos do mestre. Ana abre o menu de `Porta` (`Tirar da pasta` existe), mas não consegue abrir o menu de `Espadada`.
  6. O mestre aperta Ctrl+Q. O pad da Ana fica `disabled` e aparece `Sons bloqueados`. Depois de 5 s, ela volta a tocar (o contador sobe).
  7. O mestre exclui `Espadada` dentro de `Combate` com `Só desta pasta`: ela continua na Todos e some da Ana.

  Antes de cada bloco com muitas ações da biblioteca, `waitForTimeout(1100)` (limite de 5 por segundo).

- [ ] **Step 2: Rodar e ver falhar** — `corepack pnpm exec playwright test -c playwright.edge.config.ts e2e/sounds.spec.ts`. Expected: FAIL (não há botão "Sons")

- [ ] **Step 3: Implementar**

- [ ] **Step 4: Rodar tudo** — `npx vitest run` (apps/web), `corepack pnpm typecheck`, `corepack pnpm build`, `corepack pnpm exec playwright test -c playwright.edge.config.ts e2e/sounds.spec.ts` e `corepack pnpm exec playwright test -c playwright.edge.config.ts -g "turno|tokens"`. Expected: PASS

- [ ] **Step 5: Commit** `feat(sons): painel Sons com pastas, pads, menus e Ctrl+Q`
