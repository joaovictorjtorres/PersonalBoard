import { useRef, useState, type CSSProperties } from 'react'
import { EllipsisVertical, GripVertical, Plus } from 'lucide-react'
import { TOKEN_VARIANT_NAME_MAX, type TokenEntry, type TokenFrame } from '@mesa/shared'
import { useTable, useTableActions } from '../../store/context'
import { OverlayPortal } from '../OverlayPortal'
import { floatingStyle, useDismiss } from '../useDismiss'
import { pickImageFile } from './format'
import { TokenEditor } from './TokenEditor'
import { askConfirm } from '../confirm'
import { TOKEN_DELETE_CONFIRM, dropSide, moveVariant, variantDeleteConfirm, variantLabel } from './tokenMenu'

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

/** Tipo do arraste de uma variação dentro do menu (valor = posição de origem); não serve para soltar no mapa. */
const VARIANT_DRAG_TYPE = 'application/x-mesa-variant'

function TokenMenu({ token: opened, x, y, onClose, onAddVariant }: { token: TokenEntry; x: number; y: number; onClose: () => void; onAddVariant: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)
  const actions = useTableActions()
  // Sempre a versão atual da biblioteca: reordenar e renomear aparecem na hora.
  const token = useTable((s) => s.tokens.find((t) => t.id === opened.id)) ?? opened
  // Lista suspensa do ⋮: posição fixa presa ao botão, por cima das linhas (não empurra nem é cortada pela rolagem).
  const [options, setOptions] = useState<{ id: string; style: CSSProperties } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const ids = token.variants.map((v) => v.id)

  const confirmThen = (options: Parameters<typeof askConfirm>[0], fn: () => void) => {
    onClose()
    void askConfirm(options).then((ok) => ok && fn())
  }

  return (
    <OverlayPortal>
      <div ref={ref} className="panel popover floating context-menu" role="menu" aria-label="Menu do token" style={floatingStyle(x, y, 240)} onScroll={() => setOptions(null)}>
        <button role="menuitem" onClick={() => { onAddVariant(); onClose() }}>
          Adicionar variação
        </button>
        <div className="token-variant-rows">
          {token.variants.map((v, i) => {
            const label = variantLabel(v, i)
            return (
              <div
                key={v.id}
                className={`token-variant-row${dropAt === i && dropSide(dragFrom, i) ? ` drop-${dropSide(dragFrom, i)}` : ''}`}
                role="group"
                aria-label={label}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(VARIANT_DRAG_TYPE)) return
                  e.preventDefault()
                  setDropAt(i)
                }}
                onDragLeave={() => setDropAt((at) => (at === i ? null : at))}
                onDrop={(e) => {
                  setDropAt(null)
                  const raw = e.dataTransfer.getData(VARIANT_DRAG_TYPE)
                  if (!raw) return
                  e.preventDefault()
                  const order = moveVariant(ids, Number(raw), i)
                  if (order) actions.reorderTokenVariants(token.id, order)
                }}
              >
                <span
                  className="token-variant-grip"
                  draggable
                  aria-label={`Arrastar ${label}`}
                  title="Arraste para mudar a ordem (a posição é a tecla)"
                  onDragStart={(e) => {
                    e.dataTransfer.setData(VARIANT_DRAG_TYPE, String(i))
                    e.dataTransfer.effectAllowed = 'move'
                    setDragFrom(i)
                    setOptions(null)
                  }}
                  onDragEnd={() => {
                    setDropAt(null)
                    setDragFrom(null)
                  }}
                >
                  <GripVertical size={14} aria-hidden />
                </span>
                <img src={`/files/${v.assetKey}`} alt="" className="token-mini" draggable={false} />
                <span className="token-variant-num">{i < 9 ? i + 1 : ''}</span>
                {renaming === v.id ? (
                  <input
                    autoFocus
                    aria-label="Nome da variação"
                    maxLength={TOKEN_VARIANT_NAME_MAX}
                    defaultValue={v.name ?? ''}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        actions.renameTokenVariant(token.id, v.id, e.currentTarget.value)
                        setRenaming(null)
                      } else if (e.key === 'Escape') {
                        e.stopPropagation() // Esc cancela só a edição, não fecha o menu
                        setRenaming(null)
                      }
                    }}
                    onBlur={() => setRenaming(null)}
                  />
                ) : (
                  <span className="token-variant-name">{label}</span>
                )}
                <button
                  className="token-variant-more"
                  aria-label={`Opções de ${label}`}
                  aria-expanded={options?.id === v.id}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setOptions((o) => (o?.id === v.id ? null : { id: v.id, style: optionsStyle(r) }))
                  }}
                >
                  <EllipsisVertical size={14} aria-hidden />
                </button>
                {options?.id === v.id && (
                  <div className="token-variant-options" role="menu" aria-label={`Opções de ${label}`} style={options.style}>
                    <button role="menuitem" onClick={() => { setOptions(null); setRenaming(v.id) }}>
                      Renomear
                    </button>
                    {token.variants.length > 1 && (
                      <button role="menuitem" className="danger" onClick={() => confirmThen(variantDeleteConfirm(label), () => actions.deleteTokenVariant(token.id, v.id))}>
                        Excluir variação
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <button role="menuitem" className="danger" onClick={() => confirmThen(TOKEN_DELETE_CONFIRM, () => actions.deleteToken(token.id))}>
          Apagar token
        </button>
      </div>
    </OverlayPortal>
  )
}

const OPTIONS_WIDTH = 160
const OPTIONS_HEIGHT = 80

/** Abaixo do ⋮, alinhada à direita dele; sem espaço embaixo, abre para cima. Sempre dentro da janela. */
function optionsStyle(r: DOMRect): CSSProperties {
  const below = r.bottom + 2 + OPTIONS_HEIGHT <= window.innerHeight
  return {
    left: Math.max(8, Math.min(r.right - OPTIONS_WIDTH, window.innerWidth - OPTIONS_WIDTH - 8)),
    top: below ? r.bottom + 2 : Math.max(8, r.top - 2 - OPTIONS_HEIGHT),
    width: OPTIONS_WIDTH,
  }
}
