import { ImageFactory } from 'nitro-ui-renderer/hybrids'

const BASE64 =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const clean = base64.replace(/=+$/, '')
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let buffer = 0
  let bits = 0
  let index = 0
  for (const char of clean) {
    buffer = (buffer << 6) | BASE64.indexOf(char)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes[index++] = (buffer >> bits) & 0xff
    }
  }
  return bytes.buffer
}

export interface Pixel {
  r: number
  g: number
  b: number
  a: number
}

/** Reads one pixel of an image file, whatever byte order the platform decodes to. */
export async function readPixel(
  path: string,
  x: number,
  y: number
): Promise<Pixel> {
  const image = await ImageFactory.loadFromFileAsync(path)
  const data = image.toRawPixelData()
  const format = data.pixelFormat
  const channels = format.length
  const bytesPerRow = data.buffer.byteLength / data.height
  const bytes = new Uint8Array(data.buffer)
  const offset = y * bytesPerRow + x * channels
  const channel = (name: string) => {
    const position = format.indexOf(name)
    return position === -1 ? 255 : bytes[offset + position]!
  }
  return {
    r: channel('R'),
    g: channel('G'),
    b: channel('B'),
    a: format.includes('A') ? channel('A') : 255,
  }
}

export function blankJpeg(width: number, height: number): ArrayBuffer {
  const image = ImageFactory.createBlankImage(width, height, false, {
    r: 0.2,
    g: 0.4,
    b: 0.8,
  })
  return image.toEncodedImageData('jpg', 0.9).buffer
}
