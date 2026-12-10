import { ALLOWED_AUDIO_TYPES, MAX_UPLOAD_BYTES, SOUNDS_PER_PAGE, SOUND_NAME_MAX } from '@mesa/shared'

/** "espadada.mp3" → "Espadada" (sem a extensão, primeira letra maiúscula, até 40). */
export function soundNameFromFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName).trim()
  const name = base.charAt(0).toUpperCase() + base.slice(1)
  return name.slice(0, SOUND_NAME_MAX)
}

export function isAllowedAudio(type: string): boolean {
  return ALLOWED_AUDIO_TYPES.includes(type)
}

/** Página (começa em 1) com SOUNDS_PER_PAGE itens; `page` é corrigida para o intervalo. */
export function pageSlice<T>(items: T[], page: number): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / SOUNDS_PER_PAGE))
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  return { items: items.slice((p - 1) * SOUNDS_PER_PAGE, p * SOUNDS_PER_PAGE), page: p, pages }
}

/** Aviso se o arquivo não pode nem ser lido (tipo ou tamanho); null = segue. */
export function soundFileProblem(file: { type: string; size: number }): string | null {
  if (!isAllowedAudio(file.type)) return 'Formato não suportado'
  if (file.size > MAX_UPLOAD_BYTES) return 'Som grande demais (máx. 10 MB)'
  return null
}
