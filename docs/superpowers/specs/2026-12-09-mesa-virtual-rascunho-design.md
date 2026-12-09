# Rascunho: notas pessoais (entrega 3 de 4)

## Por quê
Cada pessoa precisa de um lugar só seu para anotar texto e guardar imagens durante a sessão, sem poluir o chat.

## Objetivos
- Aba "Rascunho" ao lado de "Mesa" e "Privado", com sub-aba "Notas" (Tokens vem na entrega 4).
- Notas de texto e imagem; texto editável; qualquer nota pode ser apagada.
- Só o dono vê (nem o mestre). Salvo no servidor, por mesa, ligado à identidade do membro.

## Fora do escopo
- Tokens (entrega 4). Rascunho compartilhado entre mesas. Editar imagem.

## Abordagens
- **Escolhida: mensagens pelo WebSocket existente + tabela própria no SQLite da mesa**, como o chat. Mesmo
  caminho de identidade, ack/reject e limite de taxa; várias abas da mesma pessoa ficam em sincronia.
- Rejeitada: API HTTP separada. Exigiria autenticação nova por membro e não sincroniza abas abertas.

## Desenho
1. Abas do chat: `Mesa | Privado | Rascunho`. Dentro do Rascunho, barra de sub-abas com `Notas`.
2. Notas: lista em ordem de criação (hora + conteúdo), campo embaixo. Enter envia; imagem pelo botão, colando
   ou arrastando (mesmas regras de imagem do chat). ✎ edita texto na linha (Enter salva, Esc cancela);
   🗑 apaga (texto e imagem). Nota editada mostra "(editada)".
3. Privacidade: o servidor só envia as notas para as sessões do próprio dono (welcome e atualizações).
4. Limites: 300 notas por pessoa; texto até `CHAT_TEXT_MAX`; mesmo limite de taxa do chat.
5. Apagar a mesa apaga as notas e conta as imagens delas na limpeza de arquivos. Remover um membro apaga
   as notas dele.

## Deixado para quem constrói
Nomes das mensagens, ícones, textos de aviso.

## Risco aceito (decisão de 2026-12-09)
Quem entra pelo link de jogador com o apelido de alguém que está offline assume essa identidade (modelo atual
de identidade, necessário porque o endereço do túnel muda a cada sessão) e passa a ver as notas dela. Mesma
fraqueza que já existia para tokens. Decisão: aceitar e manter o texto "Só você vê".
