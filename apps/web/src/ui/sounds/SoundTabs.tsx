import { useState } from 'react'
import { SOUND_FOLDER_LIMIT, SOUND_FOLDER_NAME_MAX, type SoundFolder } from '@mesa/shared'

export const ALL_TAB = 'all'

interface Props {
  folders: SoundFolder[]
  selected: string
  isGm: boolean
  renamingId: string | null
  onSelect: (id: string) => void
  onFolderMenu: (id: string, x: number, y: number) => void
  onAdd: (name: string) => void
  onRename: (id: string, name: string | null) => void
}

/** Abas: Todos (só o mestre), pastas e "+ pasta" (só o mestre). */
export function SoundTabs({ folders, selected, isGm, renamingId, onSelect, onFolderMenu, onAdd, onRename }: Props) {
  const [adding, setAdding] = useState(false)
  return (
    <div className="sound-tabs" role="tablist" aria-label="Pastas de sons">
      {isGm && (
        <button role="tab" aria-selected={selected === ALL_TAB} onClick={() => onSelect(ALL_TAB)}>
          Todos
        </button>
      )}
      {folders.map((f) =>
        renamingId === f.id ? (
          <input
            key={f.id}
            autoFocus
            className="sound-tab-input"
            aria-label="Nome da pasta"
            maxLength={SOUND_FOLDER_NAME_MAX}
            defaultValue={f.name}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onRename(f.id, e.currentTarget.value)
              else if (e.key === 'Escape') {
                e.stopPropagation()
                onRename(f.id, null)
              }
            }}
            onBlur={() => onRename(f.id, null)}
          />
        ) : (
          <button
            key={f.id}
            role="tab"
            title={f.name}
            aria-selected={selected === f.id}
            onClick={() => onSelect(f.id)}
            onContextMenu={(e) => {
              if (!isGm) return
              e.preventDefault()
              onFolderMenu(f.id, e.clientX, e.clientY)
            }}
          >
            {f.name}
          </button>
        ),
      )}
      {isGm &&
        (adding ? (
          <input
            autoFocus
            className="sound-tab-input"
            aria-label="Nome da pasta"
            placeholder="Nome"
            maxLength={SOUND_FOLDER_NAME_MAX}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const name = e.currentTarget.value.trim()
                if (name) onAdd(name)
                setAdding(false)
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setAdding(false)
              }
            }}
            onBlur={() => setAdding(false)}
          />
        ) : (
          <button type="button" disabled={folders.length >= SOUND_FOLDER_LIMIT} onClick={() => setAdding(true)}>
            + pasta
          </button>
        ))}
    </div>
  )
}
