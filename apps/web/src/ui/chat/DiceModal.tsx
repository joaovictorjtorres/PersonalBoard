import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Minus, Plus } from 'lucide-react'
import { DICE_MAX_BONUS, DICE_MAX_COUNT, DIE_SIDES, presetAllowed, type RollMode } from '@mesa/shared'
import { toRollRequest, type DiceConfig } from '../../lib/dice-config'
import { useTable, useTableActions, useTableStore } from '../../store/context'
import { OverlayPortal } from '../OverlayPortal'
import { floatingStyle, useDismiss } from '../useDismiss'

const DiceExtra = lazy(() => import('./DiceExtra'))

const MODES: Array<{ mode: RollMode; label: string }> = [
  { mode: 'normal', label: 'Normal' },
  { mode: 'advantage', label: 'Vantagem' },
  { mode: 'disadvantage', label: 'Desvantagem' },
]

export function DiceModal({ x, y, onClose }: { x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)
  const onTable = useTable((s) => s.chatView === 'table')
  const actions = useTableActions()
  const store = useTableStore()
  // A configuração fica na memória da aba (o clique no dado usa a mesma); recarregar volta ao padrão.
  const config = useTable((s) => s.diceConfig)
  const extra = useTable((s) => (s.self ? presetAllowed(s.self.role, s.self.nickname) : false))
  const [values, setValues] = useState<(number | null)[]>([])
  const update = (patch: Partial<DiceConfig>) => actions.setDiceConfig({ ...config, ...patch })
  const presetFor = (c: DiceConfig) =>
    Array.from({ length: c.mode === 'normal' ? c.count : 2 }, (_, i) => {
      // valor maior que as faces (trocou de dado depois de digitar) vira aleatório
      const v = values[i]
      return v != null && v <= c.die ? v : null
    })
  const preset = presetFor(config)

  // Lê a configuração do store na hora: o Enter num campo numérico confirma o valor (blur) antes de rolar.
  const roll = () => {
    const c = store.getState().diceConfig
    const p = presetFor(c)
    actions.sendRoll(toRollRequest(c), onTable && c.secret, p.some((v) => v !== null) ? p : undefined)
    onClose()
  }

  // Foco no painel ao abrir: Enter rola de qualquer lugar dele, igual ao botão Rolar.
  useEffect(() => ref.current?.focus(), [])
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (e.target instanceof HTMLInputElement) e.target.blur()
    roll()
  }

  return (
    <OverlayPortal>
    <div
      ref={ref}
      className="panel popover floating dice-modal"
      role="dialog"
      aria-label="Rolar dados"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={floatingStyle(x - 300, y - 360, 280)}
    >
      <div className="field">
        <span>Dado</span>
        <div className="row">
          {DIE_SIDES.map((die) => (
            <button key={die} aria-pressed={config.die === die} onClick={() => update({ die })}>
              d{die}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span>Quantidade</span>
        <div className="row stepper">
          <button aria-label="Menos um dado" disabled={config.count <= 1} onClick={() => update({ count: config.count - 1 })}>
            <Minus size={14} aria-hidden />
          </button>
          <input
            key={`count-${config.count}`}
            type="number"
            aria-label="Quantidade"
            min={1}
            max={DICE_MAX_COUNT}
            defaultValue={config.count}
            onBlur={(e) => update({ count: e.currentTarget.valueAsNumber })}
          />
          <button
            aria-label="Mais um dado"
            disabled={config.count >= DICE_MAX_COUNT}
            onClick={() => update({ count: config.count + 1 })}
          >
            <Plus size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="field">
        <span>Bônus</span>
        <div className="row stepper">
          <button aria-label="Menos um de bônus" disabled={config.bonus <= -DICE_MAX_BONUS} onClick={() => update({ bonus: config.bonus - 1 })}>
            <Minus size={14} aria-hidden />
          </button>
          <input
            key={`bonus-${config.bonus}`}
            type="number"
            aria-label="Bônus"
            min={-DICE_MAX_BONUS}
            max={DICE_MAX_BONUS}
            step={1}
            defaultValue={config.bonus}
            onBlur={(e) => update({ bonus: e.currentTarget.valueAsNumber })}
          />
          <button aria-label="Mais um de bônus" disabled={config.bonus >= DICE_MAX_BONUS} onClick={() => update({ bonus: config.bonus + 1 })}>
            <Plus size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="field" role="radiogroup" aria-label="Modo">
        {MODES.map((m) => (
          <label key={m.mode}>
            <input
              type="radio"
              name="dice-mode"
              checked={config.mode === m.mode}
              disabled={m.mode !== 'normal' && config.count !== 1}
              onChange={() => update({ mode: m.mode })}
            />
            {m.label}
          </label>
        ))}
      </div>

      {onTable && (
        <label>
          <input type="checkbox" checked={config.secret} onChange={(e) => update({ secret: e.target.checked })} />
          Só o mestre vê
        </label>
      )}

      {extra && (
        <Suspense fallback={null}>
          <DiceExtra die={config.die} n={preset.length} value={preset} onChange={setValues} />
        </Suspense>
      )}

      <button onClick={roll}>Rolar</button>
    </div>
    </OverlayPortal>
  )
}
