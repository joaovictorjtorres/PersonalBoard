import { useEffect, useRef, useState } from 'react'
import { useTable, useTableActions } from '../../store/context'
import { OverlayPortal } from '../OverlayPortal'
import { floatingStyle, useDismiss } from '../useDismiss'
import { askConfirm } from '../confirm'

interface Props {
  folderId: string
  x: number
  y: number
  onClose: () => void
  onRename: () => void
}

/** Botão direito numa aba de pasta (só o mestre). */
export function FolderMenu({ folderId, x, y, onClose, onRename }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)
  const actions = useTableActions()
  const folder = useTable((s) => s.soundboard.folders.find((f) => f.id === folderId))
  const players = useTable((s) => s.soundboard.players)
  const members = useTable((s) => s.members)
  // Lista local: dois cliques seguidos antes da resposta do servidor não se sobrescrevem.
  const serverAccess = folder?.access
  const [access, setAccess] = useState<string[]>(serverAccess ?? [])
  useEffect(() => {
    if (serverAccess) setAccess(serverAccess)
  }, [serverAccess])
  if (!folder) return null

  // Jogadores conhecidos pelo servidor mais os que estão na mesa, sem repetir.
  const byId = new Map<string, string>()
  for (const p of players ?? []) byId.set(p.clientId, p.nickname)
  for (const m of Object.values(members)) if (m.role === 'player') byId.set(m.clientId, m.nickname)

  const toggle = (clientId: string) => {
    const next = access.includes(clientId) ? access.filter((id) => id !== clientId) : [...access, clientId]
    setAccess(next)
    actions.updateFolder(folder.id, { access: next })
  }

  return (
    <OverlayPortal>
      <div ref={ref} className="panel popover floating context-menu" role="menu" aria-label="Menu da pasta" style={floatingStyle(x, y, 220)}>
        <button role="menuitem" onClick={() => { onClose(); onRename() }}>
          Renomear
        </button>
        <small>Quem tem acesso</small>
        {byId.size === 0 && <small>Ninguém entrou ainda.</small>}
        {[...byId].map(([clientId, nickname]) => (
          <button key={clientId} role="menuitemcheckbox" aria-checked={access.includes(clientId)} onClick={() => toggle(clientId)}>
            <span aria-hidden>{access.includes(clientId) ? '✔ ' : '\u2003'}</span>
            {nickname}
          </button>
        ))}
        <button
          role="menuitem"
          className="danger"
          onClick={() => {
            onClose()
            void askConfirm({
              title: 'Excluir pasta',
              message: `Excluir a pasta '${folder.name}'? Os sons continuam em Todos.`,
              confirmLabel: 'Excluir',
              danger: true,
            }).then((ok) => ok && actions.deleteFolder(folder.id))
          }}
        >
          Excluir pasta
        </button>
      </div>
    </OverlayPortal>
  )
}
