import { useEffect, useRef, useState } from 'react'
import { SOUND_NAME_MAX, type SoundEntry } from '@mesa/shared'

const PULSE_MS = 300

interface Props {
  sound: SoundEntry
  pulse: number
  disabled: boolean
  renaming: boolean
  onPlay: () => void
  onMenu: (x: number, y: number) => void
  onRename: (name: string | null) => void
}

/** Um som na grade: clique toca, botão direito abre o menu, pisca quando toca para alguém. */
export function SoundPad({ sound, pulse, disabled, renaming, onPlay, onMenu, onRename }: Props) {
  const last = useRef(pulse)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (last.current === pulse) return
    last.current = pulse
    setFlash(true)
    const id = setTimeout(() => setFlash(false), PULSE_MS)
    return () => clearTimeout(id)
  }, [pulse])

  if (renaming) {
    return (
      <input
        autoFocus
        className="sound-pad"
        aria-label="Nome do som"
        maxLength={SOUND_NAME_MAX}
        defaultValue={sound.name}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onRename(e.currentTarget.value)
          else if (e.key === 'Escape') {
            e.stopPropagation()
            onRename(null)
          }
        }}
        onBlur={() => onRename(null)}
      />
    )
  }

  return (
    <button
      type="button"
      className={`sound-pad${flash ? ' pulse' : ''}`}
      disabled={disabled}
      title={sound.name}
      onClick={onPlay}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
    >
      <span className="sound-pad-name">{sound.name}</span>
    </button>
  )
}
