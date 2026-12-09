import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

/** Cabeçalho comum dos painéis da direita: título, ações extras e minimizar/restaurar. */
export function PanelHeader({
  title,
  minimized,
  onToggle,
  badge = 0,
  children,
}: {
  title: string
  minimized: boolean
  onToggle: () => void
  badge?: number
  children?: ReactNode
}) {
  return (
    <header className="panel-header">
      <strong>
        {title}
        {minimized && badge > 0 && (
          <span className="badge" aria-label={`${badge} não lidas`}>
            {badge}
          </span>
        )}
      </strong>
      <span className="panel-header-actions">
        {!minimized && children}
        <button
          className="icon-button"
          aria-label={`${minimized ? 'Restaurar' : 'Minimizar'} ${title}`}
          aria-expanded={!minimized}
          title={minimized ? 'Restaurar' : 'Minimizar'}
          onClick={onToggle}
        >
          {minimized ? <ChevronDown size={14} aria-hidden /> : <ChevronUp size={14} aria-hidden />}
        </button>
      </span>
    </header>
  )
}
