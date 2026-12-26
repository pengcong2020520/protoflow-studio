// Textareas and API payloads count UTF-16 code units. The body allowance
// includes base64 expansion for every accepted file plus prompt overhead.
export const inputLimits = {
  request: 3000,
  note: 1200,
  brief: 1600,
  imageBytes: 8 * 1024 * 1024,
  images: 2,
  pixels: 16 * 1024 * 1024,
  side: 8192,
}
export const requestBytes = 4 * Math.ceil(inputLimits.imageBytes / 3) * inputLimits.images + 2 * 1024 * 1024
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp'] as const
export type ImageType = (typeof imageTypes)[number]
export function imageMime(path: string): ImageType {
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg'
  if (/\.webp$/i.test(path)) return 'image/webp'
  return 'image/png'
}
export const imageLimitText = `请选择 ${inputLimits.imageBytes / 1024 / 1024} MiB 以内的 PNG、JPEG 或 WebP 图片，最长边 ${inputLimits.side} 像素，总计不超过 ${inputLimits.pixels} 像素。`
export const invalidImage = '无法读取参考图。请确认图片内容完整且格式与文件类型一致。'

// Check the dimensions before any decoder allocates a bitmap. Recognition
// alone cannot validate an image. The server also decodes and re-encodes it.
export function imageSize(data: Uint8Array, type: string) {
  if (!data.length || data.byteLength > inputLimits.imageBytes) return
  const buf = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const tag = (p: number, n = 4) => String.fromCharCode(...data.subarray(p, p + n))
  const read24 = (at: number) => buf.getUint16(at, true) + data[at + 2] * 65536
  if (
    type === 'image/png' &&
    data.length >= 33 &&
    tag(0, 8) === '\x89PNG\r\n\x1a\n' &&
    buf.getUint32(8) === 13 &&
    tag(12) === 'IHDR' &&
    tag(data.length - 8) === 'IEND'
  ) {
    return [buf.getUint32(16), buf.getUint32(20)] as const
  }
  if (
    type === 'image/jpeg' &&
    data.length >= 12 &&
    buf.getUint16(0) === 0xffd8 &&
    buf.getUint16(data.length - 2) === 0xffd9
  ) {
    let offset = 2
    while (offset + 4 < data.length && data[offset] === 255) {
      while (data[offset] === 255) offset++
      if (offset + 3 >= data.length) return
      const marker = data[offset]
      const length = buf.getUint16(offset + 1)
      if (length < 2 || offset + 1 + length > data.length || marker === 0xda) return
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8)
        return [buf.getUint16(offset + 6), buf.getUint16(offset + 4)] as const
      offset += length + 1
    }
  }
  if (
    type === 'image/webp' &&
    data.length >= 25 &&
    tag(0) === 'RIFF' &&
    tag(8) === 'WEBP' &&
    buf.getUint32(4, true) + 8 === data.length
  ) {
    if (data.length >= 30 && tag(12) === 'VP8 ' && tag(23, 3) === '\x9d\x01\x2a')
      return [buf.getUint16(26, true) & 0x3fff, buf.getUint16(28, true) & 0x3fff] as const
    if (tag(12) === 'VP8L' && data[20] === 47) {
      const size = buf.getUint32(21, true)
      return [(size & 0x3fff) + 1, ((size >>> 14) & 0x3fff) + 1] as const
    }
    if (data.length >= 30 && tag(12) === 'VP8X' && !(data[20] & 2))
      return [read24(24) + 1, read24(27) + 1] as const
  }
}
export function imageProblem(bytes: Uint8Array, type: string) {
  if (bytes.length > inputLimits.imageBytes) return imageLimitText
  const size = imageSize(bytes, type)
  if (!size || !size[0] || !size[1]) return invalidImage
  if (size[0] * size[1] > inputLimits.pixels || Math.max(...size) > inputLimits.side) return imageLimitText
  return ''
}
