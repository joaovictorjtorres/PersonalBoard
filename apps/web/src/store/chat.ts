import { CHAT_HISTORY_LIMIT, type ChatChannel, type ChatEntry, type ChatRejectReason, type Member } from '@mesa/shared'
import type { TableState } from './state'

/** 'table' ou o clientId da outra pessoa da conversa privada. */
export type ChatTab = string

export type ChatView = 'table' | 'private' | 'draft'

export function tabOf(channel: ChatChannel): ChatTab {
  return channel === 'table' ? 'table' : channel.dm
}

export function channelOf(tab: ChatTab): ChatChannel {
  return tab === 'table' ? 'table' : { dm: tab }
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record
  const { [key]: _removed, ...rest } = record
  return rest
}

/** Conversa à vista: 'table', o clientId escolhido em Privado, ou null (Privado sem ninguém escolhido, ou Rascunho). */
export function activeTab(s: Pick<TableState, 'chatView' | 'chatPeer'>): ChatTab | null {
  if (s.chatView === 'draft') return null
  return s.chatView === 'table' ? 'table' : s.chatPeer
}

/** Soma das não lidas das conversas privadas com quem ainda está na mesa (quem saiu não aparece em "Para"). */
export function privateUnread(s: Pick<TableState, 'chatUnread' | 'members'>): number {
  return Object.entries(s.chatUnread).reduce((sum, [tab, n]) => (tab !== 'table' && s.members[tab] ? sum + n : sum), 0)
}

function markSeen<S extends TableState>(s: S): S {
  const tab = activeTab(s)
  return s.chatOpen && tab ? { ...s, chatUnread: without(s.chatUnread, tab) } : s
}

/** Entrada nova: mesa (até 200) ou conversa privada (guarda sem tirar o foco). */
export function reduceChatEntry<S extends TableState>(s: S, channel: ChatChannel, entry: ChatEntry): S {
  const tab = tabOf(channel)
  const unseen = entry.authorId !== s.self?.clientId && (!s.chatOpen || activeTab(s) !== tab)
  const chatUnread = unseen ? { ...s.chatUnread, [tab]: (s.chatUnread[tab] ?? 0) + 1 } : s.chatUnread
  if (tab === 'table') return { ...s, chatTable: [...s.chatTable, entry].slice(-CHAT_HISTORY_LIMIT), chatUnread }
  return { ...s, chatDms: { ...s.chatDms, [tab]: [...(s.chatDms[tab] ?? []), entry] }, chatUnread }
}

/** Abre o painel na aba Privado com a pessoa escolhida. */
export function openDmTab<S extends TableState>(s: S, clientId: string): S {
  return markSeen({ ...s, chatOpen: true, chatView: 'private', chatPeer: clientId })
}

export function selectChatView<S extends TableState>(s: S, view: ChatView): S {
  return markSeen({ ...s, chatView: view })
}

export function selectDmPeer<S extends TableState>(s: S, clientId: string | null): S {
  return markSeen({ ...s, chatPeer: clientId })
}

/** Apaga a conversa com a pessoa (não há cópia no servidor); continua escolhida. */
export function clearDm<S extends TableState>(s: S, clientId: string): S {
  return { ...s, chatDms: without(s.chatDms, clientId), chatUnread: without(s.chatUnread, clientId) }
}

export function setChatOpen<S extends TableState>(s: S, open: boolean): S {
  return markSeen({ ...s, chatOpen: open })
}

export function chatRejectText(reason: ChatRejectReason, channel: ChatChannel | undefined, members: Record<string, Member>): string {
  if (reason === 'rate_limited') return 'Devagar…'
  if (reason === 'not_found') {
    const id = channel && channel !== 'table' ? channel.dm : null
    return `${(id && members[id]?.nickname) || 'A pessoa'} está offline`
  }
  return 'Mensagem inválida'
}
