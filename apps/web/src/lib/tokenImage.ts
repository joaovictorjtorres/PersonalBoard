import type { TokenFrame } from '@mesa/shared'

/** Lado do PNG gerado. */
export const TOKEN_SIZE = 256

export interface Point {
  x: number
  y: number
}

/** Enquadramento da imagem no círculo: zoom ≥ 1 sobre o "cobrir" e deslocamento em pixels do token. */
export interface TokenCrop {
  zoom: number
  offset: Point
}

/** Retângulo onde desenhar a imagem para cobrir o quadrado `size` (lado menor = size × zoom), centrada e deslocada. */
export function coverRect(imgW: number, imgH: number, size: number, zoom: number, offset: Point) {
  const scale = (size / Math.min(imgW, imgH)) * zoom
  const width = imgW * scale
  const height = imgH * scale
  return { x: (size - width) / 2 + offset.x, y: (size - height) / 2 + offset.y, width, height }
}

/** Desenha o token (imagem recortada em círculo + anel da moldura) num canvas do tamanho pedido. */
export function drawToken(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, crop: TokenCrop, frame: TokenFrame, size = TOKEN_SIZE): void {
  const k = size / TOKEN_SIZE
  const r = size / 2
  ctx.clearRect(0, 0, size, size)
  ctx.save()
  ctx.beginPath()
  ctx.arc(r, r, r, 0, Math.PI * 2)
  ctx.clip()
  const box = coverRect(img.width, img.height, size, crop.zoom, { x: crop.offset.x * k, y: crop.offset.y * k })
  ctx.drawImage(img, box.x, box.y, box.width, box.height)
  ctx.restore()
  if (frame.width > 0) {
    const w = frame.width * k
    ctx.beginPath()
    ctx.arc(r, r, r - w / 2, 0, Math.PI * 2)
    ctx.lineWidth = w
    ctx.strokeStyle = frame.color
    ctx.stroke()
  }
}

/** PNG TOKEN_SIZE × TOKEN_SIZE do token. */
export async function renderToken(img: CanvasImageSource & { width: number; height: number }, crop: TokenCrop, frame: TokenFrame): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TOKEN_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas indisponível')
  drawToken(ctx, img, crop, frame)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('falha ao gerar PNG'))), 'image/png'))
}
