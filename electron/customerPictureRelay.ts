import { customerPictureFollowUpCeilingAgeMs } from './customerPictureFollowUp'
import { unscrambleMerchandisePicture } from './merchandisePictureReplyBack'
import { expertiseRequire } from './knowledge/nodeHauler'
import { pddChatPictureLink } from '../src/shared/contracts/pddChatPicture'

const pdd = ['pddpic.com', 'img.yangkeduo.com', 'img.pinduoduo.com']
const alibaba = ['alicdn.com', 'tbcdn.cn', 'taobaocdn.com']
const jd = ['360buyimg.com', 'jdimg.com']
const douyin = ['douyincdn.com', 'douyinpic.com', 'byteimg.com', 'ecombdimg.com']
const platformPictureHosts: Readonly<Record<string, readonly string[]>> = {
  'pdd-web': pdd,
  'pdd-client': pdd,
  qianniu: alibaba,
  xianyu: alibaba,
  jd,
  jingmai: jd,
  'doudian-client': douyin,
  'doudian-web': douyin,
}

// Each photo must fit alongside three other photos inside the managed 16 MiB request.
const ceilingRelayPictureBytes = 2750 * 1024
const ceilingRelaySide = 1400
const ceilingOriginPixels = 36_000_000
const ceilingCachedPictureCharacters = 16 * 1024 * 1024
const ceilingCachedPicture = 128
export interface CustomerPictureAttachment {
  msgId?: string
  ts?: number
  url?: string
}
type PictureSession = Pick<Electron.Session, 'fetch'>

interface PictureOrigin {
  platform: string
  session: PictureSession
  credentials?: RequestCredentials
  cacheOwner?: object
  identity?: string
  canCache?(customerIdent: string): boolean
  isCurrent(): boolean
}

function platformPictureLink(raw: string, platform: string) {
  if ((platform === 'pdd-web' || platform === 'pdd-client') && pddChatPictureLink(raw))
    return new URL(raw).href
  const url = new URL(raw)
  const matches = platformPictureHosts[platform]?.some(
    (host) => url.hostname === host || url.hostname.endsWith('.' + host),
  )
  if (!matches || url.protocol !== 'https:' || url.username || url.password || url.port || url.hash)
    throw Error('图片来源不属于当前店铺平台')
  return url.href
}

/** Read raster headers before native decode so a tiny attachment cannot
 * allocate an unbounded bitmap. The decoded size is checked again below.
 */
function rasterExtent(bytes: Buffer, mimeType: string): [number, number] {
  if (mimeType === 'image/png' && bytes.length >= 33 && bytes.toString('ascii', 12, 16) === 'IHDR')
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  if (mimeType === 'image/gif' && bytes.length >= 13)
    return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)]
  if (mimeType === 'image/jpeg') {
    let offset = 2
    while (offset + 4 <= bytes.length && bytes[offset++] === 0xff) {
      while (offset < bytes.length && bytes[offset] === 0xff) offset++
      const marker = bytes[offset++]!
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break
      const length = bytes.readUInt16BE(offset)
      if (length < 2 || offset + length > bytes.length) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8)
        return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)]
      offset += length
    }
  }
  if (mimeType === 'image/webp' && bytes.length >= 30) {
    switch (bytes.toString('ascii', 12, 16)) {
      case 'VP8X':
        return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
      case 'VP8L': {
        const dimensions = bytes.readUInt32LE(21)
        if (bytes[20] === 0x2f)
          return [(dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1]
        break
      }
      case 'VP8 ':
        if (bytes.readUIntBE(23, 3) === 0x9d012a)
          return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]
    }
  }
  throw Error('图片尺寸头无效或类型不受支持')
}

function assertExtent(width: number, height: number) {
  if (!width || !height || width * height > ceilingOriginPixels) throw Error('图片尺寸超出接待范围')
}

export async function inlineAnswerPicture(bytes: Uint8Array, mimeType: string) {
  const input = Buffer.from(bytes)
  assertExtent(...rasterExtent(input, mimeType))
  const { createCanvas, loadImage } = expertiseRequire(
    '@napi-rs/canvas',
  ) as typeof import('@napi-rs/canvas')
  const image = await loadImage(input)
  assertExtent(image.width, image.height)
  let scale = Math.min(1, ceilingRelaySide / Math.max(image.width, image.height))
  for (;;) {
    const width = Math.max(1, Math.floor(image.width * scale))
    const height = Math.max(1, Math.floor(image.height * scale))
    const canvas = createCanvas(width, height)
    canvas.getContext('2d').drawImage(image, 0, 0, width, height)
    const png = canvas.toBuffer('image/png')
    if (png.byteLength <= ceilingRelayPictureBytes)
      return 'data:image/png;base64,' + png.toString('base64')
    scale *= 0.75
  }
}

/** Platform image URLs end in the desktop process. Use the same shop session
 * and cache when available. Hosted services and model providers receive only
 * image bytes. Never forward a source URL, cookies or authorization headers.
 */
export function buildCustomerPictureRelay(
  originOf: (storeId: string) => PictureOrigin | undefined,
  now = Date.now,
) {
  // Volatile and bounded. Message IDs alone are not unique across stores or
  // buyers, and closing/replacing the originating session invalidates the entry.
  const cache = new Map<string, { png: string; owner: object; expiresAt: number }>()
  let cacheExtent = 0
  function forget(key: string) {
    const item = cache.get(key)
    if (item) cacheExtent -= item.png.length
    cache.delete(key)
  }
  function remember(key: string, png: string, owner: object) {
    forget(key)
    while (
      cache.size >= ceilingCachedPicture ||
      cacheExtent + png.length > ceilingCachedPictureCharacters
    )
      forget(cache.keys().next().value!)
    cache.set(key, { png, owner, expiresAt: now() + customerPictureFollowUpCeilingAgeMs })
    cacheExtent += png.length
  }
  return async ({
    storeId,
    buyerId: customerIdent,
    images,
    isCurrent,
  }: {
    storeId: string
    buyerId?: string
    images: CustomerPictureAttachment[]
    isCurrent?: () => boolean
  }) => {
    const source = originOf(storeId)
    if (!source || !images.length || images.length > 4) throw Error('本机图片读取入口不可用')
    const beacon = AbortSignal.timeout(25_000)
    const assertCurrent = () => {
      beacon.throwIfAborted()
      if (!source.isCurrent() || isCurrent?.() === false) throw Error('图片读取会话已变化')
    }
    const convertedUp: string[] = []
    const owner = source.cacheOwner ?? source.session
    for (const [key, item] of cache) if (item.expiresAt <= now()) forget(key)
    assertCurrent()
    const targets = images.map((image) => ({
      image,
      target: image.url ? platformPictureLink(image.url, source.platform) : '',
    }))
    for (const { image, target } of targets) {
      assertCurrent()
      // A platform timestamp can be shared by several attachments. Only a
      // stable message ID may address cached bytes when the URL was dropped.
      const stableIdent =
        image.msgId && source.platform !== 'xianyu' && !/^(dom:|st:|ts:|xy:)/.test(image.msgId)
      const message = stableIdent ? ['id', image.msgId] : target ? ['url', target] : null
      const key =
        customerIdent && message && source.canCache?.(customerIdent) !== false
          ? JSON.stringify([storeId, customerIdent, source.platform, source.identity, message])
          : ''
      const cached = key && cache.get(key)
      if (cached && cached.owner === owner) {
        convertedUp.push(cached.png)
        continue
      }
      if (!target) throw Error('本机没有这张图片')
      const response = await source.session.fetch(target, {
        credentials: source.credentials ?? 'omit',
        cache: 'default',
        redirect: 'error',
        signal: beacon,
      })
      try {
        const image = await unscrambleMerchandisePicture(response, (reader) => {
          beacon.throwIfAborted()
          return reader.read()
        })
        assertCurrent()
        const png = await inlineAnswerPicture(image.bytes, image.mimeType)
        assertCurrent()
        if (key) remember(key, png, owner)
        convertedUp.push(png)
      } finally {
        if (!response.bodyUsed) await response.body?.cancel().catch(() => undefined)
      }
    }
    return convertedUp
  }
}
