import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Pencil, SendHorizontal, Trash2 } from 'lucide-react'
import { CHAT_TEXT_MAX, type DraftEntry } from '@mesa/shared'
import { useTable, useTableActions } from '../../store/context'
import { formatTime, pickImageFile, thumbSize } from './format'
import { TokensPanel } from './TokensPanel'

/** Rascunho: sub-abas Notas (texto e imagem, só minhas) e Tokens (biblioteca pessoal). */
export function DraftPanel({ onOpenImage }: { onOpenImage: (assetKey: string) => void }) {
  const [sub, setSub] = useState<'notes' | 'tokens'>('notes')
  return (
    <>
      <div className="chat-subtabs" role="tablist" aria-label="Rascunho">
        <button role="tab" aria-selected={sub === 'notes'} onClick={() => setSub('notes')}>
          Notas
        </button>
        <button role="tab" aria-selected={sub === 'tokens'} onClick={() => setSub('tokens')}>
          Tokens
        </button>
      </div>
      {sub === 'notes' ? <DraftNotes onOpenImage={onOpenImage} /> : <TokensPanel />}
    </>
  )
}

function DraftNotes({ onOpenImage }: { onOpenImage: (assetKey: string) => void }) {
  const drafts = useTable((s) => s.drafts)
  const actions = useTableActions()
  const [text, setText] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const count = drafts.length

  // nota nova (minha) aparece embaixo: rola até o fim
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [count])

  return (
    <>
      <ol ref={listRef} className="chat-list draft-list" aria-label="Notas">
        {drafts.map((d) => (
          <DraftItem key={d.id} entry={d} onOpenImage={onOpenImage} />
        ))}
      </ol>
      {count === 0 && <p className="chat-empty">Anote o que quiser. Só você vê.</p>}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault()
          if (actions.addDraftText(text)) setText('')
        }}
      >
        <input aria-label="Nova nota" value={text} maxLength={CHAT_TEXT_MAX} placeholder="Escreva uma nota…" onChange={(e) => setText(e.target.value)} />
        <button type="button" className="icon-button" aria-label="Adicionar imagem ao rascunho" title="Adicionar imagem" onClick={() => fileInput.current?.click()}>
          <ImagePlus size={16} aria-hidden />
        </button>
        <button type="submit" className="icon-button" aria-label="Salvar nota" title="Salvar nota">
          <SendHorizontal size={16} aria-hidden />
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          data-testid="draft-image-input"
          onChange={(e) => {
            const file = pickImageFile(e.target.files)
            if (file) void actions.addDraftImage(file)
            e.target.value = ''
          }}
        />
      </form>
    </>
  )
}

function DraftItem({ entry, onOpenImage }: { entry: DraftEntry; onOpenImage: (assetKey: string) => void }) {
  const actions = useTableActions()
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <li className="chat-entry draft-entry">
      <div className="draft-head">
        <span className="chat-time">{formatTime(entry.at)}</span>
        {entry.editedAt !== undefined && <span className="chat-time">(editada)</span>}
        <span className="draft-actions">
          {entry.kind === 'text' && editing === null && (
            <button className="icon-button" aria-label="Editar nota" title="Editar" onClick={() => setEditing(entry.text)}>
              <Pencil size={12} aria-hidden />
            </button>
          )}
          <button className="icon-button" aria-label="Apagar nota" title="Apagar" onClick={() => actions.deleteDraft(entry.id)}>
            <Trash2 size={12} aria-hidden />
          </button>
        </span>
      </div>
      {entry.kind === 'image' ? (
        <button type="button" className="chat-thumb" aria-label="Abrir imagem do rascunho" onClick={() => onOpenImage(entry.assetKey)}>
          <img src={`/files/${entry.assetKey}`} alt="Imagem do rascunho" {...thumbSize(entry.width, entry.height)} />
        </button>
      ) : editing !== null ? (
        <input
          aria-label="Editar nota"
          autoFocus
          value={editing}
          maxLength={CHAT_TEXT_MAX}
          onChange={(e) => setEditing(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setEditing(null)
            } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (editing.trim() === entry.text || actions.editDraft(entry.id, editing)) setEditing(null)
            }
          }}
          onBlur={() => setEditing(null)}
        />
      ) : (
        <p className="chat-text">{entry.text}</p>
      )}
    </li>
  )
}
