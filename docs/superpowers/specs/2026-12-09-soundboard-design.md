# Soundboard

Data: 2026-12-09. Tamanho: projeto.

## Intenção

Efeitos sonoros curtos tocados para toda a mesa durante a sessão (espadada, porta, explosão). O mestre organiza os sons em pastas e libera pastas para jogadores tocarem e enviarem sons. Tudo num painel flutuante que fica aberto ao lado do mapa, para tocar sons e mexer em tokens ao mesmo tempo.

## Objetivos

1. **Botão 🔊 no menu lateral esquerdo (`Toolbar.tsx`), visível para todos.** Ele abre e fecha o painel "Sons".
2. **Painel flutuante:** arrastar pela faixa do título, minimizar e fechar. A posição e o estado (aberto, minimizado ou fechado) ficam guardados no navegador de cada pessoa, por mesa.
3. **Volume geral pessoal** no topo do painel, de 0 a 100%. Fica guardado no navegador (vale para todas as mesas; padrão 80%). Quem não tem nenhuma pasta vê só esse controle.
4. **Pastas em abas:** `[Todos] [Combate] [Taverna] [+ pasta]`.
   - "Todos" e "+ pasta" só aparecem para o mestre.
   - O jogador vê só as pastas liberadas para ele.
5. **Sons em grade de botões (pads), com 20 por página.** Paginação `‹ 1/3 ›`; trocar de pasta volta para a página 1. A ordem é a de envio, com o mais novo no fim.
6. **Clique esquerdo num pad toca o som para todos na mesa.**
   - Sons se sobrepõem e ninguém corta ninguém: o mesmo pad clicado várias vezes toca várias vezes, um por cima do outro.
   - O pad pisca rapidamente na tela de todos que estão vendo esse som. Não aparece quem tocou.
7. **Enviar som:** botão "+ enviar som" na pasta aberta, aceitando vários arquivos de uma vez.
   - O mestre na "Todos" envia o som só para a Todos. Numa pasta, o som vai para a Todos e para a pasta.
   - O jogador envia só dentro das pastas dele, e o som também entra na Todos.
   - Formatos: mp3, ogg, wav e m4a, até 10 MB cada (`MAX_UPLOAD_BYTES`) e **até 30 segundos**. O que passar disso é recusado com o aviso "Som longo demais (máx. 30 s)".
   - O nome do som é o nome do arquivo sem a extensão, com a primeira letra maiúscula ("espadada.mp3" vira "Espadada"), até 40 caracteres.
8. **"Mover para pasta" não move: põe uma cópia.** A "cópia" é uma referência ao mesmo som, então renomear ou mudar o volume vale em todas as pastas.
9. **Botão direito num pad, para o mestre:**
   - Renomear (até 40 caracteres).
   - Volume do som: controle de 0 a 100%, padrão 100%. Vale para todos.
   - Colocar em pasta: lista de pastas com ✔ nas que já têm o som. Clicar adiciona ou remove.
   - Excluir.
     - Na Todos: confirmação "Apagar o som de vez?". O som sai de todas as pastas.
     - Numa pasta: escolha entre "Só desta pasta" e "Apagar de vez" (`askChoice`).
10. **Botão direito num pad, para o jogador:** só "Tirar da pasta", com confirmação, e **só nos sons que ele mesmo enviou** (o servidor confere). O som continua na Todos. Nos outros sons, o botão direito não abre menu para o jogador.
11. **Botão direito no nome de uma pasta (só o mestre):** Renomear (até 40), Quem tem acesso e Excluir pasta (confirmação; os sons continuam na Todos). "Quem tem acesso" é uma lista com caixas de marcar de **todos os jogadores que já entraram na mesa**, não só os online ou os vistos há pouco. Essa lista vai só para o mestre.
12. **Ctrl+Q, só o mestre:** para todos os sons que estão tocando em todos os navegadores e bloqueia os sons dos jogadores por 5 segundos.
    - Durante o bloqueio, os pads dos jogadores ficam apagados com um contador de 5 a 0.
    - O mestre não fica bloqueado.
    - Funciona mesmo com o foco num campo de texto e chama `preventDefault`.
13. **Volume final de cada toque:** volume do som × volume geral da pessoa.
14. **Sem atraso no primeiro toque:** ao entrar, o navegador baixa e decodifica em segundo plano todos os sons da mesa, inclusive os de pastas que a pessoa não vê.
15. **Som bloqueado pelo navegador:** se o navegador ainda não deixou tocar som (ninguém clicou na página), chega um toque e aparece o aviso "Clique para ativar o som". No próximo clique, o áudio é liberado. Os toques perdidos não são repetidos.

## Fora do escopo

- Música, loop e botão de parar um som específico.
- Reordenar sons ou pastas.
- Mostrar quem tocou.
- Quem entra no meio não ouve os sons que já estavam tocando.
- Atalhos de teclado para tocar sons.

## Anti-objetivos

- Um clique cortar o som de outra pessoa, ou um clique repetido cortar o anterior.
- Um jogador descobrir os nomes de sons ou de pastas que não foram liberados para ele.
- O painel tampar o mapa ou obrigar a abrir e fechar a cada som.

## Restrições

- **Sigilo:** o jogador só recebe metadados (nome, volume, pastas) das pastas a que tem acesso. Todos recebem a lista de chaves de arquivo (`soundKeys`, hashes opacos) para baixar antes. O aviso de toque leva `soundId`, `assetKey` e `volume`, sem nome.
- **Permissão de tocar:** o mestre toca qualquer som. O jogador só toca sons que estão numa pasta liberada para ele, e o servidor confere isso. Durante o bloqueio, o servidor recusa toques de jogadores.
- **Taxa:** toques com limite próprio de 10 por segundo por pessoa (clicar várias vezes tem que funcionar). As outras ações do soundboard usam o limite das ações da biblioteca (5 por segundo).
- **Limites:** até 300 sons e 30 pastas por mesa. Nomes com até 40 caracteres.
- **Arquivos:** usar o mesmo armazenamento e o mesmo endpoint de upload das imagens, aceitando também `audio/mpeg`, `audio/ogg`, `audio/wav`, `audio/x-wav` e `audio/mp4`. A limpeza de arquivos sem uso (`listAssetKeys`) e o apagar mesa passam a contar os sons.
- **Membro removido da mesa:** o id dele sai das listas de acesso das pastas. Os sons que ele enviou ficam.
- **Acesso tirado:** a pasta some na hora do painel daquele jogador.
- O repositório é público: nada no código, nos testes ou nos commits sobre recursos secretos.

## Abordagens

- **Escolhida:**
  - Sons e pastas guardados na mesa (Durable Object, como os tokens), com os arquivos no R2.
  - Tocar é uma mensagem pelo WebSocket: o servidor confere e avisa todos.
  - Cada navegador toca com o Web Audio, a partir de buffers decodificados e guardados em memória: um `AudioBufferSourceNode` por toque, ligado a um ganho com o volume do som × o volume geral.
  - O painel reaproveita o arrastar e minimizar da janela de Turnos, extraído para um componente comum.
- Descartada: tocar com elementos `<audio>`. Controla pior a sobreposição, a latência e o volume.
- Descartada: transmitir o áudio ao vivo de quem clicou. É complexo e depende da conexão de quem toca.
- Descartada: baixar o som só no primeiro toque. Dá atraso justamente no primeiro efeito.

## Decisões de quem desenhou (podem ser revistas pelo usuário)

- Volume geral padrão de 80%, guardado para todas as mesas. A posição do painel é guardada por mesa.
- Limites de 300 sons e 30 pastas, e de 10 toques por segundo.
- "Tirar da pasta" do jogador pede confirmação.
- Ctrl+Q funciona mesmo com o foco em campo de texto.

## Para quem for implementar

- O formato das mensagens e dos dados no protocolo. Uma sugestão:
  - `SoundEntry { id, name, assetKey, volume, at, by }` (`by` = quem enviou, para o "Tirar da pasta" do jogador)
  - `SoundFolder { id, name, soundIds, access: clientId[] }`
  - Mensagens: `soundAdd`, `soundUpdate`, `soundDelete`, `folderAdd`, `folderUpdate`, `folderDelete`, `folderSounds`, `soundPlay`, `soundStopAll`.
  - Avisos do servidor filtrados por pessoa.
- A divisão do arrastar e minimizar da janela de Turnos num componente reaproveitável, sem mudar o comportamento dela.
- Testes: permissões (tocar, enviar, excluir, acesso), filtragem do que cada um recebe, bloqueio do Ctrl+Q, limites, limpeza de arquivos e e2e com mestre e dois jogadores.

## Respostas do usuário depois da leitura do revisor

- Limite de 30 segundos por som. A duração é medida no navegador antes do envio (decodificando o arquivo); o servidor não decodifica áudio. *Decisão de quem desenhou:* também no navegador, no download prévio, um arquivo com mais de 30 s (enviado por um cliente modificado) não é decodificado nem tocado.
- O jogador só tira da pasta os sons que ele enviou.
- *Decisão de quem desenhou:* "Quem tem acesso" lista todos os jogadores já guardados na mesa (enviado só ao mestre).
