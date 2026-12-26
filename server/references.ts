import { inputLimits, invalidImage, imageLimitText, imageProblem, type ImageType } from '../shared/inputs'
import { check } from './config/loader'
import { PublicFailure } from './errors'
import { launchRenderer } from './harness/renderer'
import { sessionSignal } from './harness/session'
import type { ReferenceImage } from './workflow/explore'

function validateInput(item: unknown) {
  check(typeof item === 'string', '参考图格式无效')
  const match = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(item)
  check(match, '仅支持 PNG、JPEG 或 WebP 格式的参考图')
  const type = match[1] as ImageType
  const encoded = item.slice(match[0].length)
  check(encoded.length <= 4 * Math.ceil(inputLimits.imageBytes / 3), imageLimitText)
  const data = Buffer.from(encoded, 'base64')
  check(data.toString('base64') === encoded, invalidImage)
  const issue = imageProblem(data, type)
  check(!issue, issue)
  return { type, encoded }
}

// Files used by external engines are generated from decoded pixels only.
// Run this in the dedicated offline renderer, independently of the session UI.
export async function parseReferenceImages(raw: unknown): Promise<ReferenceImage[]> {
  if (raw == null) return []
  check(Array.isArray(raw) && raw.length <= inputLimits.images, '参考图最多支持 2 张')
  const items = raw.map(validateInput)
  if (!items.length) return []
  const signal = sessionSignal()
  signal?.throwIfAborted()
  const browser = await launchRenderer()
  const cancel = () => void browser.close().catch(() => {})
  const timeout = setTimeout(cancel, 30000)
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    signal?.throwIfAborted()
    const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
    const refs: ReferenceImage[] = []
    for (const { type, encoded } of items) {
      const result = await page.evaluate(
        async ({ source, type, limit }) => {
          const binary = atob(source)
          const input = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i++) input[i] = binary.charCodeAt(i)
          const bitmap = await createImageBitmap(new Blob([input], { type }))
          try {
            const { width, height } = bitmap
            if (!width || !height || width * height > limit.pixels || Math.max(width, height) > limit.side)
              return null
            const canvas = document.createElement('canvas')
            // Re-encoding an indexed PNG as RGBA can expand a valid input.
            // Fit the upload budget without dropping the attachment.
            let blob: Blob | null = null
            for (let scale = 1; scale >= 0.125; scale /= 2) {
              canvas.width = Math.max(1, Math.floor(width * scale))
              canvas.height = Math.max(1, Math.floor(height * scale))
              canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
              blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.93))
              if (!blob || blob.type !== type) return null
              if (blob.size <= limit.imageBytes) break
            }
            if (!blob || blob.size > limit.imageBytes) return ''
            const output = blob
            return await new Promise<string>((resolve, reject) => {
              const reader = new FileReader()
              reader.onload = () => resolve(String(reader.result).split(',')[1])
              reader.onerror = () => reject(new Error())
              reader.readAsDataURL(output)
            })
          } finally {
            bitmap.close()
          }
        },
        { source: encoded, type, limit: inputLimits },
      )
      check(result !== null, invalidImage)
      check(result, imageLimitText)
      const data = Buffer.from(result, 'base64')
      check(!imageProblem(data, type), invalidImage)
      refs.push({ ext: type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp', data })
    }
    return refs
  } catch (err) {
    if (signal?.aborted) throw new PublicFailure('INTERRUPTED', '连接已变更，请确认引擎后重试')
    if (err instanceof PublicFailure) throw err
    throw new PublicFailure('INPUT', invalidImage)
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', cancel)
    await browser.close().catch(() => {})
  }
}
