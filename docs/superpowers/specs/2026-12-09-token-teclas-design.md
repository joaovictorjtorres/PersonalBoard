# Troca de variação do token pelas teclas 1 a 9

Data: 2026-12-09. Tamanho: mudança pequena.

## Intenção

Trocar a imagem de um token no mapa sem abrir o menu do botão direito: com o token selecionado, as teclas 1 a 9 escolhem a versão.

## Objetivos

- Com **um** token selecionado (`selectedId`), as teclas `1`–`9` (fileira de números e teclado numérico) trocam a imagem: `1` = original, `2`–`9` = variações, na ordem de `token.variants`.
- Tecla sem variação correspondente não faz nada.
- Limite de **9 imagens por token** no total (`TOKEN_VARIANT_LIMIT` = 9). O servidor recusa a 10ª e o aviso diz "Limite de 9 variações".
- Os botões de "Variação" no menu do botão direito mostram o número da tecla.

## Fora do escopo

- Seleção em área com vários tokens: as teclas não fazem nada.
- Atalhos com Ctrl/Alt/Meta.

## Restrições

- Mesma permissão do menu atual: a tecla chama `actions.setTokenVariant`, então quem não pode alterar o token pelo menu também não pode pela tecla.
- Foco em campo de texto (`isTypingTarget`): a tecla é ignorada.
- **Tokens que já têm 10 imagens** continuam válidos e nada é apagado. O esquema de objetos do mapa (`model.ts`) e o carregamento dos dados guardados precisam continuar aceitando 10 variações. Só a 10ª fica sem tecla, e não dá para adicionar mais nenhuma, porque `tokenVariantAdd` recusa quando já há 9 ou mais.

## Abordagens

- **Escolhida:** a tecla, em `useKeyboard`, chama a ação que já existe (`setTokenVariant`). Reaproveita a permissão, o desfazer e a sincronização.
- Descartada: uma mensagem nova no protocolo para "trocar para o índice N". Repetiria o que `update` já faz.

## Para quem for implementar

- Distinguir o limite para adicionar (9) do limite que o esquema aceita (10, por compatibilidade). Pode ser uma constante separada para o esquema.
- Testes: as teclas (com token, sem token, tecla sem variação, foco em campo de texto, seleção em área) e o limite novo no motor do servidor.
