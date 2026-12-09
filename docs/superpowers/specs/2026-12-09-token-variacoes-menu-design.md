# Variações no menu do token: ordem, nome e confirmação

Data: 2026-12-09. Tamanho: mudança pequena. Continua `2026-12-09-token-teclas-design.md`.

## Intenção

No menu do botão direito de um token na aba Tokens, mostrar todas as variações (inclusive a 1), poder reordenar arrastando, renomear e excluir com confirmação. A posição na lista é a tecla (1 a 9), e a posição 1 é a original.

## Objetivos

- Menu do token (aba Tokens):
  ```
  Adicionar variação
  ⠿ [img] 1  Normal     ⋮
  ⠿ [img] 2  Ferido     ⋮
  ⠿ [img] 3  Variação 3 ⋮
  Apagar token
  ```
  - Todas as variações, na ordem. O número é a posição, que é também a tecla. Uma 10ª variação (token antigo) aparece sem número.
  - Nome vazio aparece como "Variação N".
  - **⠿ arrastar** muda a ordem. Ao soltar, a nova ordem é enviada ao servidor. A variação na posição 1 vira a original, e a miniatura da aba passa a ser ela.
  - **⋮ (três pontos verticais)** abre "Renomear" e "Excluir variação".
    - Renomear: o nome vira um campo de texto na própria linha. Enter salva, Esc cancela. Máximo de 32 caracteres. Vazio volta a "Variação N".
    - Excluir variação: confirmação "Excluir a variação '<nome>'?". Excluir a 1 faz a 2 virar a original. Não aparece quando só resta uma imagem.
- "Apagar token" pede confirmação: "Apagar o token? Os que já estão no mapa continuam lá."
- Menu do token no mapa (`ObjectContextMenu`): o title da miniatura de cada variação mostra "N · <nome>".

## Fora do escopo

- Renomear ou reordenar pelo menu do token no mapa.
- Reordenar os tokens da lista.

## Restrições

- Tokens já colocados no mapa mantêm a imagem que estão mostrando (`syncPlacedTokens` já faz isso). Só a ordem de `token.variants` muda, e com ela as teclas.
- Excluir a imagem que um token no mapa está mostrando faz esse token passar para a nova variação 1 (comportamento atual).
- O servidor só aceita reordenar com exatamente os mesmos ids de variação, sem faltar nem repetir.
- Tokens guardados sem nome continuam válidos: o nome é opcional.
- Mesma taxa de mensagens das outras ações da biblioteca (rascunho).

## Abordagens

- **Escolhida: dentro do menu do botão direito.** É onde o usuário já procura, com um clique.
- Descartada: janela "Variações" separada. Mostraria imagens maiores, mas custa um clique a mais e uma tela nova.

## Para quem for implementar

- O nome entra em `TokenVariant` como `name?: string` (máx. 32). Os objetos do mapa só guardam as chaves das imagens. O nome chega ao `ObjectContextMenu` pela biblioteca do dono (`tokens` no estado), e jogadores que não são donos veem só o número.
- Mensagens novas, no mesmo padrão de `tokenVariantDelete`: `tokenVariantsReorder { reqId, tokenId, order: string[] }` e `tokenVariantRename { reqId, tokenId, variantId, name }`.
- Confirmação com `askConfirm` (`ui/confirm.ts`).
- Arrastar com HTML5 drag and drop dentro do menu. Arrastar não pode fechar o menu.
- Testes: reordenar (válido, ids diferentes, repetidos), renomear (limite, vazio), sincronização dos tokens no mapa, confirmação (cancelar não apaga) e um e2e que arrasta, renomeia e exclui.
