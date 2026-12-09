import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import type { Readable } from 'node:stream'

/** 主进程私有传输标记，不序列化到模型JSON或HTTP请求头。 */
interface StudyAskSeed extends RequestInit {
  waitForResponse?: boolean
}
const ceilingReplyBackBytes = 16 * 1024 * 1024

/** 学习等待服务端完整结束；无本地时限，连接丢失仍是未知结果，绝不在传输层重发。 */
function lingerForReplyBack(input: string | URL, seed2: StudyAskSeed): Promise<Response> {
  const url = new URL(input)
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    url.username ||
    url.password
  )
    return Promise.reject(Error('learning_transport_endpoint_rejected'))
  if (typeof seed2.body !== 'string' || seed2.method !== 'POST')
    return Promise.reject(Error('learning_transport_requires_json_post'))
  const body = seed2.body
  return new Promise<Response>((resolve, reject) => {
    if (seed2.signal?.aborted) {
      reject(new DOMException('操作已取消', 'AbortError'))
      return
    }
    const headers = new Headers(seed2.headers)
    headers.set('accept-encoding', 'identity')
    headers.set('content-length', String(Buffer.byteLength(body)))
    const askHeadLines: Record<string, string> = {}
    headers.forEach((value, key) => {
      askHeadLines[key] = value
    })
    let response: IncomingMessage | undefined
    let reader: Readable | undefined
    let settled = false
    const finish = (error?: unknown, value?: Response) => {
      if (settled) return
      settled = true
      seed2.signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve(value!)
    }
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      {
        method: 'POST',
        headers: askHeadLines,
        agent: false,
      },
      (incoming) => {
        response = incoming
        incoming.setTimeout(0)
        const encoding = String(incoming.headers['content-encoding'] ?? '').toLowerCase()
        reader =
          encoding === 'gzip'
            ? incoming.pipe(createGunzip())
            : encoding === 'deflate'
              ? incoming.pipe(createInflate())
              : encoding === 'br'
                ? incoming.pipe(createBrotliDecompress())
                : incoming
        const chunks: Buffer[] = []
        let bytes = 0
        reader.on('data', (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          bytes += buffer.byteLength
          // 内存仍有上限；超大响应明确失败，不能截成合法知识。
          if (bytes > ceilingReplyBackBytes) {
            finish(Error('learning_response_too_large'))
            request.destroy()
            incoming.destroy()
            reader?.destroy()
          } else chunks.push(buffer)
        })
        reader.once('error', (error) => finish(error))
        incoming.once('aborted', () => finish(Error('learning_response_interrupted')))
        incoming.once('error', (error) => finish(error))
        incoming.once('close', () => {
          if (!incoming.complete) finish(Error('learning_response_interrupted'))
        })
        reader.once('end', () => {
          if (!incoming.complete) {
            finish(Error('learning_response_interrupted'))
            return
          }
          const status = incoming.statusCode ?? 502
          const outcomeHeadLines = new Headers()
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (value === undefined || ['content-length', 'content-encoding'].includes(name))
              continue
            for (const item of Array.isArray(value) ? value : [String(value)])
              outcomeHeadLines.append(name, item)
          }
          try {
            // 不自动跟随重定向，避免将用户Key带到另一个目的地。
            const text = Buffer.concat(chunks).toString('utf8')
            finish(
              undefined,
              new Response([204, 205, 304].includes(status) ? null : text, {
                status,
                statusText: incoming.statusMessage ?? '',
                headers: outcomeHeadLines,
              }),
            )
          } catch (error) {
            finish(error)
          }
        })
      },
    )
    const abort = () => {
      const error = new DOMException('操作已取消', 'AbortError')
      finish(error)
      request.destroy(error)
      response?.destroy()
      reader?.destroy()
    }
    // 不使用fetch的headers/body截止时间；显式取消仍可释放本次连接。
    request.setTimeout(0)
    request.once('socket', (socket) => socket.setTimeout(0))
    request.once('error', (error) => finish(error))
    seed2.signal?.addEventListener('abort', abort, { once: true })
    if (seed2.signal?.aborted) abort()
    else request.end(body)
  })
}

/** 只有显式无本地超时的学习请求采用等待传输，普通接待/连接测试保留既有fetch。 */
export function buildExpertiseModelFetch(fallback: typeof fetch = globalThis.fetch): typeof fetch {
  return (input, seed2) => {
    const learning = seed2 as StudyAskSeed | undefined
    if (!learning?.waitForResponse) return fallback(input, seed2)
    if (typeof input !== 'string' && !(input instanceof URL))
      return Promise.reject(Error('learning_transport_requires_url'))
    return lingerForReplyBack(input, learning)
  }
}
