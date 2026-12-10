import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { nanoid } from 'nanoid'
import { TURNS_MAX, TURN_NAME_MAX, type Turns } from '@mesa/shared'
import { useTable, useTableActions } from '../../store/context'
import { askChoice } from '../confirm'
import { isRollPending } from '../../store/turns'
import { turnsSummary } from './format'
import { TurnCard } from './TurnCard'
import { FloatingWindow } from '../FloatingWindow'
import { TURNS_WINDOW_WIDTH, turnsPrefsKey } from './windowPrefs'

/** Janela da ordem de turnos: aparece para todos quando o mestre abre. */
export function TurnsWindow() {
  const open = useTable((s) => s.turns.open)
  const tableId = useTable((s) => s.meta?.id)
  if (!open || !tableId) return null
  return <TurnsWindowBody key={tableId} tableId={tableId} />
}

function TurnsWindowBody({ tableId }: { tableId: string }) {
  const turns = useTable((s) => s.turns)
  const isGm = useTable((s) => s.self?.role === 'gm')
  const actions = useTableActions()
  // Fechou a janela com o mouse sobre um card: o destaque no mapa não fica preso.
  useEffect(() => () => actions.setTurnHover(null), [actions])

  return (
    <FloatingWindow
      label="Turnos"
      prefsKey={turnsPrefsKey(tableId)}
      width={TURNS_WINDOW_WIDTH}
      title={
        <>
          <strong>Turnos</strong>
          {turns.phase === 'combat' && <span className="turns-round">Rodada {turns.round}</span>}
        </>
      }
      minimizedTitle={<span className="turns-summary">{turnsSummary(turns)}</span>}
      headerActions={
        isGm && (
          <button
            type="button"
            className="icon-button"
            aria-label="Fechar para todos"
            title="Fechar para todos"
            onClick={() => actions.submit({ kind: 'turnsOpen', open: false })}
          >
            <X size={16} aria-hidden />
          </button>
        )
      }
    >
      {turns.entries.length === 0 ? (
        <p className="turns-empty">
          {isGm ? 'Adicione participantes aqui embaixo ou pelo botão direito num token.' : 'Nenhum participante ainda.'}
        </p>
      ) : (
        <ol className="turns-list" onPointerLeave={() => actions.setTurnHover(null)}>
          {turns.entries.map((entry, index) => (
            <TurnCard
              key={entry.id}
              entry={entry}
              index={index}
              current={entry.id === turns.currentId}
              isGm={isGm}
              full={turns.entries.length >= TURNS_MAX}
            />
          ))}
        </ol>
      )}
      {isGm && <TurnsFooter turns={turns} />}
    </FloatingWindow>
  )
}

function TurnsFooter({ turns }: { turns: Turns }) {
  const actions = useTableActions()
  const [name, setName] = useState('')
  const full = turns.entries.length >= TURNS_MAX
  const empty = turns.entries.length === 0
  const rolling = useTable(isRollPending)
  const missing = turns.entries.some((e) => e.initiative === null)

  const add = () => {
    const trimmed = name.trim().slice(0, TURN_NAME_MAX)
    if (!trimmed || full) return
    if (actions.submit({ kind: 'turnAdd', entry: { id: nanoid(), name: trimmed } })) setName('')
  }

  const end = async () => {
    const answer = await askChoice({
      title: 'Encerrar combate',
      message: 'Voltar à preparação. Manter os participantes zera as iniciativas; limpar tira todos da lista.',
      confirmLabel: 'Encerrar e manter participantes',
      alternativeLabel: 'Encerrar e limpar',
      alternativeDanger: true,
    })
    if (answer === 'confirm') actions.submit({ kind: 'turnsEnd', keep: true })
    if (answer === 'alternative') actions.submit({ kind: 'turnsEnd', keep: false })
  }

  const addForm = (
    <form
      className="turns-add"
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <input
        aria-label="Nome do participante"
        placeholder="Nome"
        maxLength={TURN_NAME_MAX}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={full || name.trim() === ''} title={full ? 'A ordem de turnos está cheia' : undefined}>
        Adicionar
      </button>
    </form>
  )

  if (turns.phase === 'prep') {
    return (
      <footer className="turns-footer">
        {addForm}
        <div className="turns-buttons">
          <button type="button" disabled={!missing || rolling} onClick={() => actions.submit({ kind: 'turnsRoll', all: false })}>
            Rolar iniciativa
          </button>
          <button type="button" disabled={empty || rolling} onClick={() => actions.submit({ kind: 'turnsRoll', all: true })}>
            Rolar de novo para todos
          </button>
          <button type="button" className="primary" disabled={empty} onClick={() => actions.submit({ kind: 'turnsStart' })}>
            Iniciar combate
          </button>
        </div>
      </footer>
    )
  }

  return (
    <footer className="turns-footer">
      <div className="turns-buttons">
        <button type="button" onClick={() => actions.submit({ kind: 'turnPrev' })}>
          Turno anterior
        </button>
        <button type="button" className="primary" onClick={() => actions.submit({ kind: 'turnNext' })}>
          Próximo turno
        </button>
      </div>
      {addForm}
      <div className="turns-buttons">
        <button type="button" className="danger" onClick={() => void end()}>
          Encerrar
        </button>
      </div>
    </footer>
  )
}
