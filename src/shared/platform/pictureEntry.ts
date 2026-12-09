/**
 * 聊天/训练场共用的图片输入：把粘贴或选择的图片转成有界 PNG 数据 URL。
 * 服务端与 vendor 多模态校验只接受 ≤1400×1400、≤8 MiB 的规范 PNG，
 * 且单次请求 JSON 正文不超过 16 MiB，因此这里统一缩放和压缩后再交给业务层。
 */
export interface ComposerPicture {
  id: string
  name: string
  /** data:image/png;base64,… 规范 PNG，仅保存在本次界面内存。 */
  url: string
  bytes: number
}

export const ceilingComposerPicture = 4
export const ceilingPictureDimension = 1400
const ceilingEncodedBytes = 12 * 1024 * 1024
const ceilingDecodedBytes = 8 * 1024 * 1024
/** 4 张图片合计需低于模型请求 16 MiB 正文上限，预留 JSON 结构空间。 */
const ceilingSumEncodedBytes = 15 * 1024 * 1024
const pngPrefix = 'data:image/png;base64,'

let sequence = 0
const nextIdent = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `image-${Date.now()}-${++sequence}`

function encodedBytes(url: string): number {
  const encoded = url.startsWith(pngPrefix) ? url.slice(pngPrefix.length) : ''
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  return (encoded.length * 3) / 4 - padding
}

/** 只从剪贴板取图片文件，纯文字粘贴保持输入框默认行为。 */
export function clipboardPicture(data: DataTransfer | null): File[] {
  if (!data) return []
  const files = Array.from(data.files).filter((file) => file.type.startsWith('image/'))
  if (files.length) return files
  return Array.from(data.items)
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
}

async function encode(bitmap: ImageBitmap): Promise<ComposerPicture | undefined> {
  let scale = Math.min(1, ceilingPictureDimension / Math.max(bitmap.width, bitmap.height))
  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/png')
    if (!url.startsWith(pngPrefix)) return undefined
    const bytes = encodedBytes(url)
    if (url.length <= ceilingEncodedBytes && bytes <= ceilingDecodedBytes && bytes >= 33)
      return { id: nextIdent(), name: '截图', url, bytes }
    scale *= 0.8
  }
  return undefined
}

/**
 * 图片先按原尺寸绘制到画布再导出 PNG：统一格式，去掉 EXIF/元数据，
 * 超限时逐级缩小，避免把任意大图直接送进模型请求。
 */
export async function toComposerPicture(blob: Blob, name?: string): Promise<ComposerPicture> {
  if (blob.type && !blob.type.startsWith('image/'))
    throw new Error('只能添加图片，请重新截图或选择图片文件')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch {
    throw new Error('图片无法读取，请重新截图或换一张图片')
  }
  try {
    const image = await encode(bitmap)
    if (!image) throw new Error('图片压缩后仍超过单次上限，请裁剪后再试')
    return { ...image, name: name?.trim() || image.name }
  } finally {
    bitmap.close()
  }
}

/** 业务层在发送前复核数量与总大小，避免把超限请求交给模型或托管服务。 */
export function composerPictureFault(images: ComposerPicture[], urls: string[]): string {
  if (images.length + urls.length > ceilingComposerPicture)
    return `最多 ${ceilingComposerPicture} 张图片，请先移除多余的图片`
  if (urls.some((url) => !url.startsWith('https://')))
    return '图片地址必须是以 https:// 开头的公网地址'
  const total =
    images.reduce((sum, image) => sum + image.url.length, 0) +
    urls.reduce((sum, url) => sum + url.length, 0)
  return total > ceilingSumEncodedBytes ? '图片合计超出单次上限，请减少图片或使用更小的截图' : ''
}
