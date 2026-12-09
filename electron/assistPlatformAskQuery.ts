import type { Session, WebContents } from 'electron'

interface AskQueryTrace {
  pending: Set<number>
  started: number
  failed: boolean
  settledAt: number
  paths?: readonly string[]
}
type AskQueryParticular = { webContentsId?: number; resourceType: string; url: string }
interface SessionWatcher {
  owners: Set<symbol>
  traces: Map<number, { owner: symbol; trace: AskQueryTrace }>
}
const observers = new WeakMap<Session, SessionWatcher>()
/** One observer per store Session; never changes a request or reads headers/bodies. */
export function buildAssistAskQueryWatch(origin = 'https://mms.pinduoduo.com') {
  const sessions = new Set<Session>()
  const owner = Symbol('query-monitor')
  const traces = new Map<number, AskQueryTrace>()
  const relevant = (watcher: SessionWatcher, details: AskQueryParticular) => {
    if (details.resourceType !== 'xhr' || details.webContentsId === undefined) return
    try {
      // The observer is shared across all same-session collectors and accepts only their origin.
      const url = new URL(details.url)
      if (url.origin !== origin) return
      const trace = watcher.traces.get(details.webContentsId)?.trace
      if (trace?.paths && !trace.paths.includes(url.pathname)) return
      return trace
    } catch {
      return
    }
  }
  function register(session: Session) {
    if (sessions.has(session)) return observers.get(session)!
    sessions.add(session)
    let watcher = observers.get(session)
    if (watcher) {
      watcher.owners.add(owner)
      return watcher
    }
    watcher = { owners: new Set([owner]), traces: new Map() }
    observers.set(session, watcher)
    const shared = watcher
    const filter = { urls: [`${origin}/*`] }
    session.webRequest.onSendHeaders(filter, (details) => {
      const trace = relevant(shared, details)
      if (trace && !trace.pending.has(details.id)) {
        trace.started++
        trace.pending.add(details.id)
      }
    })
    const finish = (
      details: { id: number; webContentsId?: number; resourceType: string; url: string },
      success: boolean,
    ) => {
      const trace = relevant(shared, details)
      if (!trace?.pending.delete(details.id)) return
      trace.failed ||= !success
      trace.settledAt = Date.now()
    }
    session.webRequest.onCompleted(filter, (details) =>
      finish(details, details.statusCode >= 200 && details.statusCode < 300),
    )
    session.webRequest.onErrorOccurred(filter, (details) => finish(details, false))
    return watcher
  }
  return {
    async run(
      page: Pick<WebContents, 'id' | 'session' | 'isDestroyed'>,
      action: () => Promise<void>,
      ready: () => Promise<boolean>,
      beacon?: AbortSignal,
      askPaths?: readonly string[],
      options: { requireRequest?: boolean } = {},
    ) {
      beacon?.throwIfAborted()
      if (traces.has(page.id)) throw Error('平台查询正在进行')
      const watcher = register(page.session)
      if (watcher.traces.has(page.id)) throw Error('平台查询正在进行')
      const trace: AskQueryTrace = {
        pending: new Set(),
        started: 0,
        failed: false,
        settledAt: Date.now(),
        paths: askPaths,
      }
      traces.set(page.id, trace)
      watcher.traces.set(page.id, { owner, trace })
      try {
        await action()
        // Navigation can consume the initial load budget. Always inspect its completed native
        // request and rendered page before timing out; the caller bounds the action separately.
        const deadline = Date.now() + 8000
        while (Date.now() < deadline) {
          beacon?.throwIfAborted()
          if (page.isDestroyed() || traces.get(page.id) !== trace) throw Error('平台查询已取消')
          const rendered = await ready()
          if (
            (trace.started > 0 || options.requireRequest === false) &&
            trace.pending.size === 0 &&
            Date.now() - trace.settledAt >= 200 &&
            rendered
          ) {
            if (trace.failed) throw Error('平台查询请求失败，保留上次结果')
            return
          }
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
        throw Error('尚未确认平台查询完成，保留上次结果')
      } finally {
        if (traces.get(page.id) === trace) traces.delete(page.id)
        if (watcher.traces.get(page.id)?.trace === trace) watcher.traces.delete(page.id)
      }
    },
    dispose() {
      traces.clear()
      for (const session of sessions) {
        const watcher = observers.get(session)
        if (!watcher) continue
        for (const [id, item] of watcher.traces) if (item.owner === owner) watcher.traces.delete(id)
        watcher.owners.delete(owner)
        if (watcher.owners.size) continue
        session.webRequest.onSendHeaders(null)
        session.webRequest.onCompleted(null)
        session.webRequest.onErrorOccurred(null)
        observers.delete(session)
      }
      sessions.clear()
    },
  }
}
