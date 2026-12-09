/**
 * 页面桥的共享错误与超时工具：只处理错误归一、回包解码和调用超时，
 * 与页面注入、DOM 选择器无关，单独放一个模块便于替换和测试。
 */

export interface XianyuRelayTransportFault extends Error {
  code?: 'bridge_transport' | 'bridge_rejected'
}

export function noticeOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

export function relayFault(message: string, code: 'bridge_transport' | 'bridge_rejected'): Error {
  const error = new Error(message) as XianyuRelayTransportFault
  error.code = code
  return error
}

/** 页面可能把结果序列化成字符串返回；只有合法 JSON 才解码，其余原样保留。 */
export function decodeAnswerPayload(data: unknown): unknown {
  if (typeof data !== 'string') return data
  try {
    return JSON.parse(data)
  } catch {
    return data
  }
}

/** 页面执行没有回调时不能永久挂起：超时统一映射为 bridge_transport。 */
export function withDeadline<T>(
  promise: Promise<T>,
  deadlineMs: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(
      () => reject(relayFault(`${label}超时（${deadlineMs}ms）`, 'bridge_transport')),
      deadlineMs,
    )
    timer.unref?.()
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}
