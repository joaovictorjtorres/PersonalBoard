import { useMemo, useRef, type MouseEvent } from 'react'
import { Eraser, Grid3x3, Hand, ImagePlus, MousePointer2, Pencil, Ruler, Shapes, Swords, Undo2, Volume2 } from 'lucide-react'
import { useTable, useTableActions } from '../store/context'
import { GridPopover } from './GridPopover'
import { PenPopover } from './PenPopover'
import { SelectPopover } from './SelectPopover'
import { ShapePopover } from './ShapePopover'
import { useHoverMenus, type HoverMenuBinding } from './useHoverMenu'
import { useSoundsOpen } from './sounds/soundsPrefs'

const ICON = 18

export function Toolbar() {
  const tool = useTable((s) => s.tool)
  const penMode = useTable((s) => s.penMode)
  const isGm = useTable((s) => s.self?.role === 'gm')
  const turnsOpen = useTable((s) => s.turns.open)
  const tableId = useTable((s) => s.meta?.id) ?? ''
  const [soundsOpen, setSoundsOpen] = useSoundsOpen(tableId)
  const actions = useTableActions()
  const fileInput = useRef<HTMLInputElement>(null)
  // Menus abrem ao passar o mouse (e pelo botão direito / toque longo); um aberto por vez.
  const menus = useHoverMenus<'select' | 'pen' | 'shape' | 'grid'>()
  const selectAnchor = useRef<HTMLDivElement>(null)
  const penAnchor = useRef<HTMLDivElement>(null)
  const shapeAnchor = useRef<HTMLDivElement>(null)
  const gridAnchor = useRef<HTMLDivElement>(null)
  const selectHover = useMemo<HoverMenuBinding>(() => ({ anchor: selectAnchor }), [])
  const penHover = useMemo<HoverMenuBinding>(() => ({ anchor: penAnchor }), [])
  const shapeHover = useMemo<HoverMenuBinding>(() => ({ anchor: shapeAnchor }), [])
  const gridHover = useMemo<HoverMenuBinding>(() => ({ anchor: gridAnchor }), [])
  const openOnContextMenu = (id: 'select' | 'pen' | 'shape' | 'grid') => (e: MouseEvent) => {
    e.preventDefault()
    menus.show(id)
  }
  const penLabel = penMode === 'erase' ? 'Borracha (E)' : 'Lápis (P)'

  return (
    <div className="panel toolbar">
      <div className="pen-anchor" ref={selectAnchor} {...menus.trigger('select')}>
        <button
          aria-label="Selecionar (V)"
          title="Selecionar (V): passe o mouse para a forma da seleção e o alcance"
          aria-pressed={tool === 'select'}
          aria-haspopup="dialog"
          aria-expanded={menus.open === 'select'}
          onClick={() => actions.setTool('select')}
          onContextMenu={openOnContextMenu('select')}
        >
          <MousePointer2 size={ICON} aria-hidden />
        </button>
        {menus.open === 'select' && (
          <div className="popover-bridge">
            <SelectPopover onClose={menus.close} hover={selectHover} />
          </div>
        )}
      </div>
      <button aria-label="Mão (H)" title="Mão (H)" aria-pressed={tool === 'hand'} onClick={() => actions.setTool('hand')}>
        <Hand size={ICON} aria-hidden />
      </button>
      <div className="pen-anchor" ref={penAnchor} {...menus.trigger('pen')}>
        <button
          aria-label={penLabel}
          title={`${penLabel} (passe o mouse: opções)`}
          aria-pressed={tool === 'pencil'}
          aria-haspopup="dialog"
          aria-expanded={menus.open === 'pen'}
          onClick={() => actions.setPen(penMode)}
          onContextMenu={openOnContextMenu('pen')}
        >
          {penMode === 'erase' ? <Eraser size={ICON} aria-hidden /> : <Pencil size={ICON} aria-hidden />}
        </button>
        {menus.open === 'pen' && (
          <div className="popover-bridge">
            <PenPopover onClose={menus.close} hover={penHover} />
          </div>
        )}
      </div>
      <div className="pen-anchor" ref={shapeAnchor} {...menus.trigger('shape')}>
        <button
          aria-label="Formas (S)"
          title="Formas (S): passe o mouse para tipo e preenchimento"
          aria-pressed={tool === 'shape'}
          aria-haspopup="dialog"
          aria-expanded={menus.open === 'shape'}
          onClick={() => actions.setTool('shape')}
          onContextMenu={openOnContextMenu('shape')}
        >
          <Shapes size={ICON} aria-hidden />
        </button>
        {menus.open === 'shape' && (
          <div className="popover-bridge">
            <ShapePopover onClose={menus.close} hover={shapeHover} />
          </div>
        )}
      </div>
      <button
        aria-label="Régua (R)"
        title="Régua (R): clique fixa o início; botão direito dobra; novo clique ou Esc remove"
        aria-pressed={tool === 'ruler'}
        onClick={() => actions.setTool('ruler')}
      >
        <Ruler size={ICON} aria-hidden />
      </button>
      <button aria-label="Adicionar imagem" title="Adicionar imagem na camada ativa" onClick={() => fileInput.current?.click()}>
        <ImagePlus size={ICON} aria-hidden />
      </button>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        data-testid="image-input"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void actions.addImageFile(file)
          e.target.value = ''
        }}
      />
      {isGm && (
        <div className="pen-anchor" ref={gridAnchor} {...menus.trigger('grid')}>
          <button
            aria-label="Grade"
            title="Grade (só o mestre)"
            aria-haspopup="dialog"
            aria-expanded={menus.open === 'grid'}
            onClick={() => menus.show('grid')}
            onContextMenu={openOnContextMenu('grid')}
          >
            <Grid3x3 size={ICON} aria-hidden />
          </button>
          {menus.open === 'grid' && (
          <div className="popover-bridge">
            <GridPopover onClose={menus.close} hover={gridHover} />
          </div>
        )}
        </div>
      )}
      {isGm && (
        <button
          aria-label="Turnos"
          title="Turnos: abre ou fecha a ordem de turnos para todos"
          aria-pressed={turnsOpen}
          onClick={() => actions.submit({ kind: 'turnsOpen', open: !turnsOpen })}
        >
          <Swords size={ICON} aria-hidden />
        </button>
      )}
      <button
        aria-label="Sons"
        title="Sons: abre ou fecha o painel de sons (só para você)"
        aria-pressed={soundsOpen}
        disabled={!tableId}
        onClick={() => setSoundsOpen(!soundsOpen)}
      >
        <Volume2 size={ICON} aria-hidden />
      </button>
      <button aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)" onClick={() => actions.undo()}>
        <Undo2 size={ICON} aria-hidden />
      </button>
    </div>
  )
}
