import { useRef, useState } from 'react'
import type { SoundEntry } from '@mesa/shared'
import { useTable, useTableActions } from '../../store/context'
import { OverlayPortal } from '../OverlayPortal'
import { floatingStyle, useDismiss } from '../useDismiss'
import { askChoice, askConfirm } from '../confirm'

/** Jogador só abre o menu dos sons que ele mesmo enviou. */
export const canOpenSoundMenu = (sound: SoundEntry, isGm: boolean, selfId: string | undefined): boolean =>
  isGm || (selfId !== undefined && sound.by === selfId)

interface Props {
  sound: SoundEntry
  /** Pasta aberta; null = Todos. */
  folderId: string | null
  x: number
  y: number
  onClose: () => void
  onRename: () => void
}

/** Botão direito num pad. */
export function SoundMenu({ sound: opened, folderId, x, y, onClose, onRename }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)
  const actions = useTableActions()
  const isGm = useTable((s) => s.self?.role === 'gm')
  const folders = useTable((s) => s.soundboard.folders)
  const sound = useTable((s) => s.soundboard.sounds.find((v) => v.id === opened.id)) ?? opened
  const [volume, setVolume] = useState(sound.volume)

  if (!isGm) {
    return (
      <OverlayPortal>
        <div ref={ref} className="panel popover floating context-menu" role="menu" aria-label="Menu do som" style={floatingStyle(x, y, 200)}>
          <button
            role="menuitem"
            onClick={() => {
              onClose()
              if (!folderId) return
              void askConfirm({ title: 'Tirar da pasta', message: `Tirar '${sound.name}' desta pasta?`, confirmLabel: 'Tirar da pasta' }).then(
                (ok) => ok && actions.setSoundInFolder(folderId, sound.id, false),
              )
            }}
          >
            Tirar da pasta
          </button>
        </div>
      </OverlayPortal>
    )
  }

  const remove = () => {
    onClose()
    if (folderId === null) {
      void askConfirm({ title: 'Excluir som', message: 'Apagar o som de vez?', confirmLabel: 'Apagar', danger: true }).then(
        (ok) => ok && actions.deleteSound(sound.id),
      )
      return
    }
    void askChoice({
      title: 'Excluir som',
      message: `Tirar '${sound.name}' só desta pasta ou apagar de vez?`,
      confirmLabel: 'Apagar de vez',
      danger: true,
      alternativeLabel: 'Só desta pasta',
    }).then((answer) => {
      if (answer === 'alternative') actions.setSoundInFolder(folderId, sound.id, false)
      if (answer === 'confirm') actions.deleteSound(sound.id)
    })
  }

  return (
    <OverlayPortal>
      <div ref={ref} className="panel popover floating context-menu" role="menu" aria-label="Menu do som" style={floatingStyle(x, y, 220)}>
        <button role="menuitem" onClick={() => { onClose(); onRename() }}>
          Renomear
        </button>
        <label className="sound-menu-volume">
          <span>Volume {volume}%</span>
          <input
            type="range"
            min={0}
            max={100}
            value={volume}
            aria-label="Volume do som"
            onChange={(e) => setVolume(Number(e.target.value))}
            onPointerUp={() => actions.updateSound(sound.id, { volume })}
            onKeyUp={() => actions.updateSound(sound.id, { volume })}
          />
        </label>
        <small>Colocar em pasta</small>
        {folders.length === 0 && <small>Crie uma pasta primeiro.</small>}
        {folders.map((f) => {
          const inFolder = f.soundIds.includes(sound.id)
          return (
            <button key={f.id} role="menuitemcheckbox" aria-checked={inFolder} onClick={() => actions.setSoundInFolder(f.id, sound.id, !inFolder)}>
              <span aria-hidden>{inFolder ? '✔ ' : '\u2003'}</span>
              {f.name}
            </button>
          )
        })}
        <button role="menuitem" className="danger" onClick={remove}>
          Excluir
        </button>
      </div>
    </OverlayPortal>
  )
}
