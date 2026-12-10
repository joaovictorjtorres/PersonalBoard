# Tamanho fixo, janela Sons ao lado do botão e nova tentativa de download

Aprovado pelo usuário em 2026-12-09 (mudança pequena, sobre a branch `soundboard`).

## Por quê

- Abas e painéis mudam de largura conforme o texto (abas da conversa quando aparece o número de não lidas, abas de pasta do Sons, painéis com nomes longos). O usuário quer componentes de tamanho fixo.
- A janela Sons deve nascer perto de quem a abriu, como os menus do lápis e da seleção.
- Correção da revisão final: um download de som que falha uma vez não pode deixar o som mudo até recarregar.

## O que muda

1. **Janela Sons ao lado do botão, só na primeira vez.**
   - Sem posição gravada: abre colada à direita do botão Sons da barra de ferramentas.
     - O topo fica alinhado ao botão.
     - O espaço é o mesmo dos menus do lápis: 12 px.
     - A janela fica presa dentro da tela.
   - Depois que a pessoa arrasta, a posição gravada vale para sempre (é o comportamento atual de `FloatingWindow`).
   - Substitui o `defaultAlign: 'right'` da correção anterior. Turnos não muda.
2. **Tamanho fixo em todo o sistema.**
   - Abas de uma mesma fileira têm todas a mesma largura fixa.
     - Abas da conversa: Mesa / Privado / Rascunho.
     - Sub-abas do Rascunho: Notas / Tokens.
     - Abas de pasta do Sons.
     - O número de não lidas vira uma bolinha no canto da aba e não empurra nada.
   - Nome de pasta de som: no máximo 12 caracteres.
     - Nova constante `SOUND_FOLDER_NAME_MAX = 12`, validada no esquema e no campo.
     - Nomes antigos maiores continuam válidos e aparecem cortados.
   - Botão de som (pad):
     - tamanho fixo na grade;
     - nome em até 2 linhas, cortado com "…".
   - Painéis com largura fixa, com nomes cortados com "…" em vez de alargar:
     - membros;
     - camadas;
     - turnos;
     - cartões de mesa na tela inicial.
   - Todo texto cortado mostra o nome completo ao passar o mouse (`title`).
   - Exceção: o menu de variações de token continua sem nome ao passar o mouse (pedido anterior).
3. **Nova tentativa de download.**
   - Não fica marcado como falho, e o próximo toque ou carregamento tenta de novo:
     - falha de rede;
     - resposta HTTP de erro.
   - Continua marcado até a chave sair da lista:
     - falha ao decodificar;
     - arquivo acima de 30 s.

## Testes

- Unidade da posição inicial: a função pura que calcula a posição a partir do retângulo do botão.
  - Fica à direita do botão, com 12 px de espaço e o topo alinhado.
  - Não passa da borda direita nem da de baixo.
  - Com posição gravada, a gravada vence.
- Unidade de `SoundPlayer`: o primeiro fetch falha, o segundo funciona, e o toque seguinte cria uma fonte.
- Unidade de `SoundPlayer`: um áudio de 31 s não fica guardado.
  - A prova é que o buffer não está no cache, além de ser decodificado uma vez só.
- Esquema: nome de pasta com 13 caracteres é recusado, com 12 é aceito.
- e2e:
  - abrir Sons pela primeira vez coloca a janela à direita do botão Sons;
  - receber mensagens não muda a largura das abas da conversa;
  - uma pasta com nome de 12 caracteres não muda a largura da aba.

## Fica com o implementador

Larguras exatas em px de cada componente, escolhidas para caber o texto típico. O jeito de cortar é CSS `text-overflow: ellipsis` / `-webkit-line-clamp`.
