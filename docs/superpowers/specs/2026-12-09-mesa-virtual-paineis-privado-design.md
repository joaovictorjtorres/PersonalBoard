# Painéis ajustáveis, aba Privado e som (entrega 1 de 4)

## Por quê
Os painéis da direita ("Na mesa", Chat, Camadas) têm tamanho fixo e só o Chat recolhe. As conversas
privadas viram uma aba por pessoa e enchem a barra do chat. Mensagem privada chega sem aviso.

## Objetivos
- Os três painéis podem ser minimizados e ter o tamanho ajustado, sem nunca sobrepor um ao outro.
- Conversas privadas ficam numa aba só, "Privado", ao lado de "Mesa", com seletor de destinatário.
- Mensagem privada recebida de outra pessoa toca um som.

## Fora do escopo
- Janelas soltas pela tela.
- Guardar conversas privadas no servidor (continua só no navegador, fechar a aba apaga).
- Entregas 2 a 4 (dados, rascunho e tokens).

## Abordagens
- **A (escolhida): coluna lateral com divisórias.** Os painéis dividem a coluna; borda esquerda
  ajusta a largura, divisórias entre painéis ajustam a altura. Não sobrepõe por construção.
- B: janelas flutuantes livres. Rejeitada: evitar sobreposição é complexo e cobre o mapa.

## Desenho
1. **Coluna**: largura entre 240px e 50% da janela, arrastando a borda esquerda. Padrão 300px.
2. **Minimizar**: botão no cabeçalho de cada painel; minimizado mostra só o cabeçalho. Os painéis
   abertos dividem a altura restante.
3. **Altura**: divisória arrastável entre painéis abertos vizinhos, com altura mínima por painel.
4. **Persistência**: largura, alturas e minimizados no localStorage, por mesa
   (como `ui/turns/windowPrefs.ts`). Armazenamento bloqueado ou corrompido = padrão.
5. **Aba Privado**: chat com duas abas, `Mesa | Privado`.
   - Dentro: seletor "Para:" com os membros (menos eu), com contagem de não lidas por pessoa,
     e botão "apagar conversa" para a conversa escolhida.
   - A aba Privado mostra o total de não lidas das conversas privadas.
   - "Conversa privada" no menu do membro e dois cliques no nome abrem Privado com a pessoa escolhida.
6. **Som**: bipe curto gerado com Web Audio quando chega entrada privada de outra pessoa, mesmo com
   a conversa aberta. Falha silenciosa se o navegador bloquear áudio.

## Deixado para quem constrói
Implementação das divisórias (sem dependência nova, se viável), valores mínimos exatos, timbre do bipe.
