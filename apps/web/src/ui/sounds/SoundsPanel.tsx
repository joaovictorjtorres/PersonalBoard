import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { SoundEntry } from '@mesa/shared'
import { useTable, useTableActions } from '../../store/context'
import { pageSlice, soundsInFolder } from '../../lib/soundFile'
import { FloatingWindow } from '../FloatingWindow'
import { anchoredWindowPosition } from '../windowPrefs'
import { FolderMenu } from './FolderMenu'
import { SoundMenu, canOpenSoundMenu } from './SoundMenu'
import { SoundPad } from './SoundPad'
import { ALL_TAB, SoundTabs } from './SoundTabs'
import { SOUNDS_WINDOW_WIDTH, soundsWindowKey, useSoundsOpen } from './soundsPrefs'

/** Primeira abertura: colada à direita do botão Sons da barra (sem botão, abre no centro). */
function soundsButtonPosition(): { x: number; y: number } | null {
  const button = document.querySelector('button[aria-label="Sons"]')
  if (!button) return null
  return anchoredWindowPosition(button.getBoundingClientRect(), SOUNDS_WINDOW_WIDTH, { width: window.innerWidth, height: window.innerHeight })
}

/** Painel Sons (se aberto) e o aviso de áudio bloqueado. */
export function SoundsLayer() {
  const tableId = useTable((s) => s.meta?.id)
  return (
    <>
      <SoundUnlockNotice />
      {tableId && <SoundsWindow key={tableId} tableId={tableId} />}
    </>
  )
}

function SoundsWindow({ tableId }: { tableId: string }) {
  const [open] = useSoundsOpen(tableId)
  return open ? <SoundsPanel tableId={tableId} /> : null
}

/** O navegador bloqueou o áudio: o próximo toque na página libera. */
function SoundUnlockNotice() {
  const needed = useTable((s) => s.soundUnlockNeeded)
  const actions = useTableActions()
  useEffect(() => {
    if (!needed) return
    const unlock = () => actions.unlockSound()
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [needed, actions])
  if (!needed) return null
  return (
    <div className="panel sound-unlock" role="status">
      Clique para ativar o som
    </div>
  )
}

/** Segundos que faltam para a vigília acabar; atualiza a cada 250 ms enquanto bloqueado. */
function useBlockedSeconds(until: number): number {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    setNow(performance.now())
    if (until <= performance.now()) return
    const id = setInterval(() => {
      const t = performance.now()
      setNow(t)
      if (t >= until) clearInterval(id)
    }, 250)
    return () => clearInterval(id)
  }, [until])
  return Math.max(0, Math.ceil((until - now) / 1000))
}

function SoundsPanel({ tableId }: { tableId: string }) {
  const actions = useTableActions()
  const [, setOpen] = useSoundsOpen(tableId)
  const isGm = useTable((s) => s.self?.role === 'gm')
  const selfId = useTable((s) => s.self?.clientId)
  const { sounds, folders } = useTable((s) => s.soundboard)
  const volume = useTable((s) => s.soundVolume)
  const pulses = useTable((s) => s.soundPulse)
  const blockedUntil = useTable((s) => s.soundBlockedUntil)
  const [tab, setTab] = useState<string>(ALL_TAB)
  const [page, setPage] = useState(1)
  const [soundMenu, setSoundMenu] = useState<{ sound: SoundEntry; x: number; y: number } | null>(null)
  const [folderMenu, setFolderMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [renamingSound, setRenamingSound] = useState<string | null>(null)
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const blocked = useBlockedSeconds(blockedUntil)

  // Aba válida: o jogador não tem Todos; pasta apagada volta para a primeira disponível.
  const folder = folders.find((f) => f.id === tab)
  const selected = folder ? folder.id : isGm ? ALL_TAB : (folders[0]?.id ?? ALL_TAB)
  const current = folders.find((f) => f.id === selected)
  const inTab = current ? soundsInFolder(sounds, current.soundIds) : isGm ? sounds : []
  const view = pageSlice(inTab, page)
  const noFolders = !isGm && folders.length === 0
  const canUpload = isGm || !!current
  const disabled = !isGm && blocked > 0

  return (
    <FloatingWindow
      label="Sons"
      className="sounds-window"
      prefsKey={soundsWindowKey(tableId)}
      width={SOUNDS_WINDOW_WIDTH}
      minimizable={false}
      defaultPosition={soundsButtonPosition}
      title={<strong>Sons</strong>}
      headerActions={
        <button type="button" className="icon-button" aria-label="Fechar" title="Fechar" onClick={() => setOpen(false)}>
          <X size={16} aria-hidden />
        </button>
      }
    >
      <label className="sound-volume">
        <span>Volume</span>
        <input
          type="range"
          min={0}
          max={100}
          value={volume}
          aria-label="Volume dos sons"
          onChange={(e) => actions.setSoundVolume(Number(e.target.value))}
        />
        <span>{volume}%</span>
      </label>
      {noFolders ? (
        <p className="sound-empty">Nenhuma pasta liberada para você.</p>
      ) : (
        <>
          <SoundTabs
            folders={folders}
            selected={selected}
            isGm={isGm}
            renamingId={renamingFolder}
            onSelect={(id) => {
              setTab(id)
              setPage(1)
            }}
            onFolderMenu={(id, x, y) => setFolderMenu({ id, x, y })}
            onAdd={(name) => actions.addFolder(name)}
            onRename={(id, name) => {
              setRenamingFolder(null)
              if (name?.trim()) actions.updateFolder(id, { name: name.trim() })
            }}
          />
          {!isGm && blocked > 0 && <p className="sound-blocked">Sons bloqueados: {blocked}s</p>}
          <div className="sound-grid">
            {view.items.map((s) => (
              <SoundPad
                key={s.id}
                sound={s}
                pulse={pulses[s.id] ?? 0}
                disabled={disabled}
                renaming={renamingSound === s.id}
                onPlay={() => actions.playSound(s.id)}
                onMenu={(x, y) => canOpenSoundMenu(s, isGm, selfId) && setSoundMenu({ sound: s, x, y })}
                onRename={(name) => {
                  setRenamingSound(null)
                  if (name?.trim()) actions.updateSound(s.id, { name: name.trim() })
                }}
              />
            ))}
          </div>
          {inTab.length === 0 && <p className="sound-empty">Nenhum som aqui ainda.</p>}
          {view.pages > 1 && (
            <div className="sound-pager">
              <button type="button" aria-label="Página anterior" disabled={view.page <= 1} onClick={() => setPage(view.page - 1)}>
                ‹
              </button>
              <span>
                {view.page}/{view.pages}
              </span>
              <button type="button" aria-label="Próxima página" disabled={view.page >= view.pages} onClick={() => setPage(view.page + 1)}>
                ›
              </button>
            </div>
          )}
          {canUpload && (
            <div className="sound-upload">
              <button type="button" onClick={() => fileInput.current?.click()}>
                + enviar som
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept="audio/*"
                hidden
                data-testid="sound-input"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  if (files.length) void actions.uploadSounds(files, current?.id ?? null)
                }}
              />
            </div>
          )}
        </>
      )}
      {soundMenu && (
        <SoundMenu
          sound={soundMenu.sound}
          folderId={current?.id ?? null}
          x={soundMenu.x}
          y={soundMenu.y}
          onClose={() => setSoundMenu(null)}
          onRename={() => setRenamingSound(soundMenu.sound.id)}
        />
      )}
      {folderMenu && (
        <FolderMenu
          folderId={folderMenu.id}
          x={folderMenu.x}
          y={folderMenu.y}
          onClose={() => setFolderMenu(null)}
          onRename={() => setRenamingFolder(folderMenu.id)}
        />
      )}
    </FloatingWindow>
  )
}
