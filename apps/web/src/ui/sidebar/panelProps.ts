/** O que a coluna da direita passa a cada painel. */
export interface PanelProps {
  title: string
  minimized: boolean
  onToggle: () => void
}
