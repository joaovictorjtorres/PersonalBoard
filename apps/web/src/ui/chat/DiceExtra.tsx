import type { RollPreset } from '@mesa/shared'

/** Campos opcionais da rolagem: um por dado; vazio = aleatório. */
export default function DiceExtra({ die, n, value, onChange }: { die: number; n: number; value: RollPreset; onChange: (v: (number | null)[]) => void }) {
  const at = (i: number) => value[i] ?? null
  return (
    <div className="field">
      <span>Valores (vazio = aleatório)</span>
      <div className="row">
        {Array.from({ length: n }, (_, i) => (
          <input
            key={i}
            type="number"
            aria-label={`Valor ${i + 1}`}
            min={1}
            max={die}
            step={1}
            style={{ width: 56 }}
            value={at(i) ?? ''}
            onChange={(e) => {
              const raw = e.currentTarget.valueAsNumber
              const v = Number.isInteger(raw) ? Math.min(die, Math.max(1, raw)) : null
              onChange(Array.from({ length: n }, (_, j) => (j === i ? v : at(j))))
            }}
          />
        ))}
      </div>
    </div>
  )
}
