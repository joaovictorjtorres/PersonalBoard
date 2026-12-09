import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import type { TokenEntry, TokenFrame } from '@mesa/shared'
import { useTable, useTableActions } from '../../store/context'
import { OverlayPortal } from '../OverlayPortal'
import { floatingStyle, useDismiss } from '../useDismiss'
import { pickImageFile } from './format'
import { TokenEditor } from './TokenEditor'

/** Tipo do arraste da lista para o mapa (o valor é o id do token). */
export const TOKEN_DRAG_TYPE = 'application/x-mesa-token'
const DEFAULT_FRAME: TokenFrame = { color: '#d4af37', width: 6 }

type Editing = { kind: 'new' } | { kind: 'variant'; token: TokenEntry }

/** Biblioteca pessoal de tokens: criar, arrastar para o mapa, variações pelo botão direito. */
export function TokensPanel() {
  const tokens = useTable((s) => s.tokens)
  const actions = useTableActions()
  const fileInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Editing | null>(null)
  const [editing, setEditing] = useState<{ what: Editing; file: Blob } | null>(null)
  const [menu, setMenu] = useState<{ token: TokenEntry; x: number; y: number } | null>(null)

  const pickFile = (what: Editing) => {
    setPending(what)
    fileInput.current?.click()
  }

  return (
    <>
      <ul className="token-list" aria-label="Tokens">
        {tokens.map((t, i) => (
          <li
            key={t.id}
            draggable
            title="Arraste para o mapa · botão direito: variações"
            onDragStart={(e) => {
              e.dataTransfer.setData(TOKEN_DRAG_TYPE, t.id)
              e.dataTransfer.effectAllowed = 'copy'
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ token: t, x: e.clientX, y: e.clientY })
            }}
          >
            <img src={`/files/${t.variants[0]!.assetKey}`} alt={`Token ${i + 1}`} draggable={false} />
            {t.variants.length > 1 && <span className="token-count">{t.variants.length}</span>}
          </li>
        ))}
      </ul>
      {tokens.length === 0 && <p className="chat-empty">Crie tokens a partir de imagens. Só você vê a lista.</p>}
      <div className="chat-input">
        <button onClick={() => pickFile({ kind: 'new' })}>
          <Plus size={16} aria-hidden /> Novo token
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          data-testid="token-image-input"
          onChange={(e) => {
            const file = pickImageFile(e.target.files)
            e.target.value = ''
            if (file) setEditing({ what: pending ?? { kind: 'new' }, file })
          }}
        />
      </div>
      {menu && (
        <TokenMenu
          token={menu.token}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onAddVariant={() => pickFile({ kind: 'variant', token: menu.token })}
        />
      )}
      {editing && (
        <TokenEditor
          file={editing.file}
          initialFrame={editing.what.kind === 'variant' ? editing.what.token.frame : DEFAULT_FRAME}
          submitLabel={editing.what.kind === 'variant' ? 'Adicionar variação' : 'Criar token'}
          onCancel={() => setEditing(null)}
          onSubmit={(png, frame) =>
            editing.what.kind === 'variant' ? actions.addTokenVariant(editing.what.token.id, png) : actions.createToken(png, frame)
          }
        />
      )}
    </>
  )
}

function TokenMenu({ token, x, y, onClose, onAddVariant }: { token: TokenEntry; x: number; y: number; onClose: () => void; onAddVariant: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)
  const actions = useTableActions()
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <OverlayPortal>
      <div ref={ref} className="panel popover floating context-menu" role="menu" aria-label="Menu do token" style={floatingStyle(x, y, 220)}>
        <button role="menuitem" onClick={run(onAddVariant)}>
          Adicionar variação
        </button>
        {token.variants.slice(1).map((v, i) => (
          <button key={v.id} role="menuitem" onClick={run(() => actions.deleteTokenVariant(token.id, v.id))}>
            <img src={`/files/${v.assetKey}`} alt="" className="token-mini" /> Apagar variação {i + 2}
          </button>
        ))}
        <button role="menuitem" className="danger" onClick={run(() => actions.deleteToken(token.id))}>
          Apagar token
        </button>
      </div>
    </OverlayPortal>
  )
}
