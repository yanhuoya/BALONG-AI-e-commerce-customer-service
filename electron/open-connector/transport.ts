import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  failReply,
  ltcpRequestSchema,
  okReply,
  type LtcpEvent,
  type LtcpInfo,
  type LtcpReply,
  type LtcpRequest,
} from './protocol'

/**
 * BCP/1 传输层：本机 HTTP + JSON（请求/响应）+ SSE（事件推送）。
 *
 * 为什么不是自定义 TCP 帧或私有 WebSocket 子协议：
 * - HTTP/JSON/SSE 都是公开标准，任何语言三行代码就能实现对端；
 * - 不需要为了一个本机通道引入 ws 之类的第三方依赖；
 * - 回环绑定 + token + 禁止重定向，暴露面比"监听 19995 等任意 TCP 客户端连入"小。
 */
export interface LtcpHandler {
  info(): LtcpInfo
  call(request: LtcpRequest): Promise<LtcpReply>
}

export interface LtcpServerOptions {
  handler: LtcpHandler
  token?: string
  host?: string
  port?: number
  bodyLimitBytes?: number
}

const DEFAULT_BODY_LIMIT = 4 * 1024 * 1024

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

export class LtcpServer {
  readonly #handler: LtcpHandler
  readonly #token: string
  readonly #host: string
  readonly #requestedPort: number
  readonly #bodyLimit: number
  readonly #clients = new Set<ServerResponse>()
  #server: Server | undefined
  #heartbeat: ReturnType<typeof setInterval> | undefined
  #port = 0

  constructor(options: LtcpServerOptions) {
    this.#handler = options.handler
    this.#token = options.token ?? randomBytes(24).toString('hex')
    this.#host = options.host ?? '127.0.0.1'
    this.#requestedPort = options.port ?? 0
    this.#bodyLimit = options.bodyLimitBytes ?? DEFAULT_BODY_LIMIT
    if (!['127.0.0.1', 'localhost'].includes(this.#host)) {
      throw new Error('ltcp_host_not_loopback')
    }
  }

  get token(): string {
    return this.#token
  }

  get url(): string {
    return `http://${this.#host === 'localhost' ? '127.0.0.1' : this.#host}:${this.#port}`
  }

  get port(): number {
    return this.#port
  }

  async start(): Promise<{ url: string; token: string; port: number }> {
    if (this.#server) return { url: this.url, token: this.#token, port: this.#port }
    const server = createServer((request, response) => {
      void this.#route(request, response)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.#requestedPort, this.#host, () => {
        server.removeListener('error', reject)
        resolve()
      })
    })
    const address = server.address()
    this.#port = typeof address === 'object' && address ? address.port : this.#requestedPort
    this.#server = server
    this.#heartbeat = setInterval(() => {
      for (const client of this.#clients) client.write(': ping\n\n')
    }, 15_000)
    return { url: this.url, token: this.#token, port: this.#port }
  }

  publish(event: LtcpEvent): void {
    if (!this.#clients.size) return
    const frame = `event: ltcp\ndata: ${JSON.stringify(event)}\n\n`
    for (const client of this.#clients) {
      try {
        client.write(frame)
      } catch {
        this.#clients.delete(client)
      }
    }
  }

  async close(): Promise<void> {
    if (this.#heartbeat) clearInterval(this.#heartbeat)
    this.#heartbeat = undefined
    for (const client of this.#clients) client.end()
    this.#clients.clear()
    const server = this.#server
    this.#server = undefined
    if (!server) return
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  async #route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://${this.#host}`)
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-ltcp-protocol', 'ltcp/1')

    if (request.method === 'GET' && url.pathname === '/ltcp/info') {
      // 发现端点：只暴露协议与平台标识，不需要 token，也不含凭据。
      const info = this.#handler.info()
      writeJson(response, 200, {
        protocol: info.protocol,
        connector: info.connector,
        platform: info.platform,
      })
      return
    }

    if (!this.#authorized(request, url)) {
      writeJson(response, 401, failReply('unauthorized', 'token_invalid'))
      return
    }

    if (request.method === 'GET' && url.pathname === '/ltcp/events') {
      this.#openEvents(response)
      return
    }

    if (request.method === 'POST' && url.pathname === '/ltcp/rpc') {
      await this.#rpc(request, response)
      return
    }

    writeJson(response, 404, failReply('method_not_found', 'unknown_route'))
  }

  #authorized(request: IncomingMessage, url: URL): boolean {
    const header = request.headers['x-ltcp-token']
    const supplied =
      (Array.isArray(header) ? header[0] : header) ?? url.searchParams.get('token') ?? ''
    if (!supplied) return false
    const expected = digest(this.#token)
    const actual = digest(supplied)
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  }

  #openEvents(response: ServerResponse): void {
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    response.write(`event: ready\ndata: ${JSON.stringify({ protocol: 'ltcp/1' })}\n\n`)
    this.#clients.add(response)
    const drop = () => this.#clients.delete(response)
    response.on('close', drop)
    response.on('error', drop)
  }

  async #rpc(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let body: string
    try {
      body = await readBody(request, this.#bodyLimit)
    } catch (error) {
      writeJson(
        response,
        413,
        failReply('invalid_params', 'body_too_large', { detail: String(error) }),
      )
      return
    }
    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(body)
    } catch {
      writeJson(response, 400, failReply('invalid_params', 'body_not_json'))
      return
    }
    const parsed = ltcpRequestSchema.safeParse(parsedJson)
    if (!parsed.success) {
      writeJson(response, 400, failReply('invalid_params', 'request_schema'))
      return
    }
    let reply: LtcpReply
    try {
      reply = await this.#handler.call(parsed.data)
    } catch (error) {
      reply = failReply('internal', error instanceof Error ? error.message : 'handler_error')
    }
    writeJson(response, reply.ok ? 200 : statusFor(reply), reply)
  }
}

function statusFor(reply: LtcpReply): number {
  if (reply.ok) return 200
  if (reply.error.code === 'invalid_params') return 400
  if (reply.error.code === 'method_not_found') return 404
  return 200
}

function writeJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

function readBody(request: IncomingMessage, limit: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        request.destroy()
        reject(new Error('body_too_large'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

/** 便于自测：把 handler 的任意方法直接跑一遍，不经过 HTTP。 */
export const __internal = { okReply, statusFor }
