import { useCallback, useEffect, useRef, useState } from 'react'
import { Dices, ImagePlus, Trash2 } from 'lucide-react'
import { CHAT_TEXT_MAX, type ChatEntry } from '@mesa/shared'
import { diceButtonLabel } from '../../lib/dice-config'
import { activeTab, privateUnread, type ChatTab } from '../../store/chat'
import { useTable, useTableActions } from '../../store/context'
import { MemberMenu } from '../MemberMenu'
import { memberMenuOptions } from '../memberMenuOptions'
import { PanelHeader } from '../sidebar/PanelHeader'
import type { PanelProps } from '../sidebar/panelProps'
import { ChatEntryView } from './ChatEntryView'
import { DraftPanel } from './DraftPanel'
import { DiceModal } from './DiceModal'
import { ImageLightbox } from './ImageLightbox'
import { pickImageFile, isNearBottom, shouldAutoScroll } from './format'

const EMPTY: ChatEntry[] = []

export function ChatPanel({ title, minimized, onToggle }: PanelProps) {
  const open = useTable((s) => s.chatOpen)
  const view = useTable((s) => s.chatView)
  const peer = useTable((s) => s.chatPeer)
  const unread = useTable((s) => s.chatUnread)
  const members = useTable((s) => s.members)
  const entries = useTable((s) => {
    const tab = activeTab(s)
    return tab === 'table' ? s.chatTable : tab ? (s.chatDms[tab] ?? EMPTY) : EMPTY
  })
  const actions = useTableActions()
  const [text, setText] = useState('')
  const [dice, setDice] = useState<{ x: number; y: number } | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const closeDice = useCallback(() => setDice(null), [])
  const closeLightbox = useCallback(() => setLightbox(null), [])
  const [memberMenu, setMemberMenu] = useState<{ clientId: string; x: number; y: number } | null>(null)
  const closeMemberMenu = useCallback(() => setMemberMenu(null), [])
  const isGm = useTable((s) => s.self?.role === 'gm')
  const totalUnread = (unread.table ?? 0) + privateUnread({ chatUnread: unread, members })
  const tabName = (tab: ChatTab) => (tab === 'table' ? 'Mesa' : tab ? (members[tab]?.nickname ?? 'Conversa') : 'Privado')
  const selfId = useTable((s) => s.self?.clientId)
  const active: ChatTab = useTable((s) => activeTab(s) ?? '')
  const tableUnread = unread.table ?? 0
  const dmUnread = privateUnread({ chatUnread: unread, members })
  // Online primeiro, depois por nome; sem eu mesmo.
  const peers = Object.values(members)
    .filter((m) => m.clientId !== selfId)
    .sort((a, b) => Number(b.online) - Number(a.online) || a.nickname.localeCompare(b.nickname))
  const peerName = peer ? (members[peer]?.nickname ?? 'Conversa') : ''
  const needsPeer = view === 'private' && (!peer || !members[peer])
  const diceLabel = useTable((s) => diceButtonLabel(s.diceConfig))

  // Mostra o fim da conversa ao abrir/trocar de aba; em novas mensagens, só se já estava perto do fim
  // (ou se a nova mensagem é minha), para não tirar quem está lendo o histórico.
  const lastSeen = useRef<{ tab: ChatTab; open: boolean; count: number }>({ tab: active, open, count: 0 })
  const wasNearBottom = useRef(true)
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const prev = lastSeen.current
    const lastEntry = entries[entries.length - 1]
    const fresh = prev.tab !== active || prev.open !== open
    const mine = !fresh && entries.length > prev.count && lastEntry?.authorId === selfId
    lastSeen.current = { tab: active, open, count: entries.length }
    if (fresh || shouldAutoScroll(wasNearBottom.current, mine)) list.scrollTop = list.scrollHeight
  }, [entries, active, open, selfId])

  const sendImage = (file: Blob | null) => {
    if (file) void (view === 'draft' ? actions.addDraftImage(file) : actions.sendChatImage(file))
  }

  return (
    <section
      className={open ? 'panel chat open' : 'panel chat'}
      aria-label="Chat"
      onPaste={(e) => {
        const file = pickImageFile(e.clipboardData.files)
        if (!file) return // texto colado segue para o campo normalmente
        e.preventDefault()
        sendImage(file)
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        sendImage(pickImageFile(e.dataTransfer.files))
      }}
    >
      <PanelHeader title={title} minimized={minimized} onToggle={onToggle} badge={totalUnread} />

      {open && (
        <>
          <div className="chat-tabs" role="tablist" aria-label="Conversas">
            <button role="tab" aria-selected={view === 'table'} onClick={() => actions.selectChatView('table')}>
              Mesa
              {tableUnread > 0 && (
                <span className="badge" aria-label={`${tableUnread} não lidas`}>
                  {tableUnread}
                </span>
              )}
            </button>
            <button role="tab" aria-selected={view === 'private'} onClick={() => actions.selectChatView('private')}>
              Privado
              {dmUnread > 0 && (
                <span className="badge" aria-label={`${dmUnread} não lidas`}>
                  {dmUnread}
                </span>
              )}
            </button>
            <button role="tab" aria-selected={view === 'draft'} onClick={() => actions.selectChatView('draft')}>
              Rascunho
            </button>
          </div>

          {view === 'draft' ? (
            <DraftPanel onOpenImage={setLightbox} />
          ) : (
          <>

          {view === 'private' && (
            <div className="chat-peer">
              <label>
                Para:{' '}
                <select
                  aria-label="Para"
                  value={peer ?? ''}
                  onChange={(e) => actions.selectDmPeer(e.target.value || null)}
                >
                  <option value="">Escolha…</option>
                  {peers.map((m) => {
                    const count = unread[m.clientId] ?? 0
                    return (
                      <option key={m.clientId} value={m.clientId}>
                        {count > 0 ? `${m.nickname} (${count})` : m.nickname}
                      </option>
                    )
                  })}
                </select>
              </label>
              {peer && entries.length > 0 && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Apagar conversa com ${peerName}`}
                  title="Apagar conversa (não há cópia no servidor)"
                  onClick={() => actions.clearDm(peer)}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              )}
            </div>
          )}

          {needsPeer && <p className="chat-empty">Escolha para quem enviar</p>}
          <ol
            ref={listRef}
            onScroll={(e) => {
              const el = e.currentTarget
              wasNearBottom.current = isNearBottom(el.scrollHeight, el.scrollTop, el.clientHeight)
            }}
            className="chat-list" aria-label={`Mensagens: ${tabName(active)}`}>
            {entries.map((entry) => {
              const author = members[entry.authorId]
              const options = memberMenuOptions(entry.authorId, selfId, isGm, author?.role ?? 'gm')
              const hasMenu = author !== undefined && (options.dm || options.edit || options.clear)
              return (
                <ChatEntryView
                  key={entry.id}
                  entry={entry}
                  author={author ?? null}
                  onOpenImage={setLightbox}
                  onAuthorMenu={hasMenu ? (e) => setMemberMenu({ clientId: entry.authorId, x: e.clientX, y: e.clientY }) : undefined}
                  onAuthorOpenDm={author !== undefined && options.dm ? () => actions.openDm(entry.authorId) : undefined}
                />
              )
            })}
          </ol>

          <form
            className="chat-input"
            onSubmit={(e) => {
              e.preventDefault()
              if (actions.sendChatText(text)) setText('')
            }}
          >
            <input
              aria-label="Mensagem"
              disabled={needsPeer}
              value={text}
              maxLength={CHAT_TEXT_MAX}
              placeholder="Mensagem ou /r 1d20+3"
              onChange={(e) => setText(e.target.value)}
            />
            <button type="button" className="icon-button" aria-label="Enviar imagem" title="Enviar imagem ou GIF" onClick={() => fileInput.current?.click()}>
              <ImagePlus size={16} aria-hidden />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={diceLabel}
              title={diceLabel}
              onClick={() => actions.rollWithConfig()}
              onContextMenu={(e) => {
                e.preventDefault()
                setDice({ x: e.clientX, y: e.clientY })
              }}
            >
              <Dices size={16} aria-hidden />
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              data-testid="chat-image-input"
              onChange={(e) => {
                sendImage(pickImageFile(e.target.files))
                e.target.value = ''
              }}
            />
          </form>
          </>
          )}
        </>
      )}

      {dice && <DiceModal x={dice.x} y={dice.y} onClose={closeDice} />}
      {lightbox && <ImageLightbox assetKey={lightbox} onClose={closeLightbox} />}
      {memberMenu && members[memberMenu.clientId] && (
        <MemberMenu
          key={memberMenu.clientId}
          member={members[memberMenu.clientId]}
          x={memberMenu.x}
          y={memberMenu.y}
          onClose={closeMemberMenu}
        />
      )}
    </section>
  )
}
