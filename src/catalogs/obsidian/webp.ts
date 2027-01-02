import { wholeFrame } from '../model/atlasTokens'
import { TOKEN_SIZE } from '../model/tokenArt'

/** Larger art is scaled down to this on its longest side; a token is drawn at 256. */
const MAX_SIDE = 1024

/**
 * An image as webp, through a canvas. The source goes in as a blob URL, which
 * is same-origin, so the canvas is never tainted the way a vault resource URL
 * could leave it. `whole` puts it in the margin Atlas's API cuts away
 * (`wholeFrame`).
 */
export async function toWebp(blob: Blob, { whole = false } = {}): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const natural = Math.max(image.naturalWidth, image.naturalHeight) || TOKEN_SIZE
    const scale = Math.min(1, MAX_SIDE / natural)
    const canvas = activeDocument.createElement('canvas')
    const width = Math.round((image.naturalWidth || TOKEN_SIZE) * scale)
    const height = Math.round((image.naturalHeight || TOKEN_SIZE) * scale)
    const frame = whole ? wholeFrame(width, height) : null
    canvas.width = frame?.side ?? width
    canvas.height = frame?.side ?? height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This device cannot draw images.')
    context.drawImage(image, frame?.x ?? 0, frame?.y ?? 0, width, height)
    const webp = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
    if (!webp) throw new Error('The image could not be converted to webp.')
    // Safari answers a PNG when it cannot encode webp; saved under `.webp` it
    // would be a file that says one thing and holds another.
    if (webp.type !== 'image/webp') throw new Error('This device cannot save webp images. Do this on desktop.')
    return await webp.arrayBuffer()
  } finally {
    URL.revokeObjectURL(url)
  }
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

export const mimeOf = (extension: string): string => MIME[extension.toLowerCase()] ?? 'application/octet-stream'
