# Tokens com moldura e variações (entrega 4 de 4)

## Por quê
Montar um token hoje exige editar a imagem fora da mesa. O jogador quer gerar o token ali mesmo, guardar numa
lista de fácil acesso e trocar a aparência dele no mapa (variações: ferido, transformado etc.).

## Objetivos
- Rascunho → sub-aba Tokens: biblioteca pessoal (servidor, por mesa, só do dono; mesmo risco de identidade
  aceito no Rascunho).
- Editor: imagem enviada, arrastar = posição, roda/barra = zoom, moldura circular com cor e grossura.
  Gera PNG 256×256 no navegador.
- Arrastar da lista para o mapa coloca o token (camada ativa, 1 quadrado da grade, encaixe se ligado).
- Botão direito na lista: Adicionar variação (editor com a moldura do token), Apagar variação, Apagar token.
- Botão direito no token do mapa → Variação → troca a imagem para todos (quem pode editar o token).
- Variação adicionada/apagada depois atualiza os tokens desse tipo que o dono já colocou.
- Limites: 100 tokens por pessoa, 10 variações por token.

## Fora do escopo
Biblioteca compartilhada entre jogadores ou mesas; editar um token já gerado; formas além do círculo.

## Abordagens
- **Escolhida:** biblioteca como o Rascunho (mensagens no WebSocket + tabela no SQLite, só para o dono);
  no mapa, o token é uma imagem comum com o campo opcional `token { ref, variants }`. Trocar variação é um
  `update` de `assetKey`, que o servidor só aceita se a chave estiver em `variants`. Mudanças na biblioteca
  o servidor reflete nos tokens do dono e envia como lote.
- Rejeitada: o objeto do mapa consultar a biblioteca do dono na hora de trocar — a lista de variações
  seria privada e os outros não conseguiriam trocar um token que controlam.
- Rejeitada: o navegador do dono corrigir os tokens colocados — encheria o desfazer e falharia offline.

## Desenho
1. Recorte no navegador: canvas 256×256, círculo com a imagem (cover × zoom, deslocada), anel da moldura
   (grossura 0–24 px, cor `#rrggbb`), PNG enviado como os outros arquivos.
2. Biblioteca: `TokenEntry { id, at, frame { color, width }, variants: { id, assetKey }[] }`; a primeira
   variação é a base. Apagar a última variação não é permitido (apaga-se o token).
3. Mapa: `image.token = { ref: id da biblioteca, variants: assetKey[] }`. Apagar o token da biblioteca não
   mexe nos que já estão no mapa. Apagar uma variação tira a chave dos tokens do dono; se era a atual, volta
   para a base.
4. Arquivos: imagens da biblioteca entram na limpeza ao apagar a mesa; remover membro apaga a biblioteca.

## Deixado para quem constrói
Nomes das mensagens, ícones, aparência do editor.
