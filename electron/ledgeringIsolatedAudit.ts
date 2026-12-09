import { app, BrowserWindow, safeStorage, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { buildOnsiteEngine, type OnsiteEngine } from './onsiteEngine'
import { enlistBusinessIpc } from './businessIpc'
import { buildPane, haulPainter } from './panes'
import { buildLedgeringAssembly } from './ledgeringAssembly'
import { assembleDashboard, dashboardDump } from '../src/modules/shops/dashboard'

// Only the dedicated runner supplies these absolute temporary paths. No production entry reads them.
const root = process.env.BALONG_REPORTING_CHECK_ROOT
const output = process.env.BALONG_REPORTING_CHECK_OUTPUT
const stage = process.env.BALONG_REPORTING_CHECK_STAGE
if (
  !root ||
  !output ||
  !path.isAbsolute(root) ||
  !path.isAbsolute(output) ||
  !['a-first', 'b', 'a-restart'].includes(stage || '')
)
  throw Error('Missing isolated reporting check arguments')
app.setPath('userData', path.join(root, `electron-${stage}`))
delete process.env.VITE_DEV_SERVER_URL
app.on('window-all-closed', () => {})
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const origin = 'https://reporting-fixture.invalid'
const userId = stage === 'b' ? 902 : 901
// 本机与所有托管账号共用同一工作区，账号 B 只验证不会改写账号 A 的事件证据。
const expected = 1
const payloadRoot = path.join(root, 'runtime')
const auth = path.join(payloadRoot, 'managed-auth', hash(origin))
const payloadDir = payloadRoot
const checks: string[] = []
let runtime: OnsiteEngine | undefined, win: BrowserWindow | undefined, off: (() => void) | undefined
let networkTries = 0
const wait = async (probe: () => boolean) => {
  for (let index = 0; index < 100; index++) {
    if (probe()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw Error('Reporting observation timed out')
}
app.on('session-created', (value) =>
  value.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] },
    (_details, afterCall) => {
      networkTries++
      afterCall({ cancel: true })
    },
  ),
)
void app
  .whenReady()
  .then(async () => {
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*'] },
      (_details, afterCall) => {
        networkTries++
        afterCall({ cancel: true })
      },
    )
    assert(safeStorage.isEncryptionAvailable(), 'Native OS encryption unavailable')
    fs.mkdirSync(auth, { recursive: true })
    fs.mkdirSync(payloadDir, { recursive: true })
    fs.writeFileSync(
      path.join(payloadRoot, 'model-source.json'),
      JSON.stringify({ mode: 'managed', apiOrigin: origin, portalOrigin: origin }),
    )
    fs.writeFileSync(path.join(auth, 'last-account.json'), JSON.stringify({ userId }))
    const expiresAt = Math.floor(Date.now() / 1000) + 3600
    fs.writeFileSync(
      path.join(auth, 'session.enc'),
      safeStorage.encryptString(
        JSON.stringify({
          version: 1,
          origin,
          userId,
          sessionId: `fixture-${userId}`,
          expiresAt,
          refreshToken: 'ISOLATED_REFRESH_SECRET',
          pendingOperationId: null,
        }),
      ),
    )
    // 只在首阶段建立共用资料；后续账号和重启必须读取同一份本机数据，不能覆盖。
    if (stage === 'a-first') {
      const now = Date.now()
      fs.writeFileSync(
        path.join(payloadDir, 'stores.json'),
        JSON.stringify({
          stores: [
            {
              id: 'fixture-store',
              platform: 'pdd-web',
              storeName: '共用工作区验证，非实店',
              createdAt: now,
              aiEnabled: false,
            },
          ],
        }),
      )
      fs.writeFileSync(
        path.join(payloadDir, 'conversations.json'),
        JSON.stringify([
          {
            storeId: 'fixture-store',
            uid: 'PRIVATE_BUYER_UID',
            name: 'PRIVATE_BUYER_NAME',
            status: 'pending',
            messages: Array.from({ length: expected }, (_, index) => ({
              from: 'buyer',
              content: `PRIVATE_CUSTOMER_BODY_${index}`,
              ts: now - 1000 + index,
            })),
          },
        ]),
      )
    }
    runtime = buildOnsiteEngine({
      dataDir: payloadRoot,
      getWindow: () => win,
      managedTransport: {
        // Validate the protocol URL inside managed-session without opening a real browser.
        openExternal: async () => {},
        fetchImpl: async (input) => {
          const url = new URL(String(input))
          assert.equal(url.origin, origin)
          if (url.pathname === '/api/client/auth/device/authorize')
            return new Response(
              JSON.stringify({
                device_code: 'fixture-device',
                user_code: 'ABCD-EFGH',
                expires_in: 60,
                interval: 1,
                verification_uri: origin + '/balong/device',
                verification_uri_complete: origin + '/balong/device?user_code=ABCD-EFGH',
              }),
            )
          if (url.pathname === '/api/client/auth/logout')
            return new Response(JSON.stringify({ revoked: true }))
          if (
            url.pathname === '/api/client/auth/refresh' ||
            url.pathname === '/api/client/auth/device/token'
          )
            return new Response(
              JSON.stringify({
                access_token: 'ISOLATED_ACCESS_SECRET',
                refresh_token: 'ISOLATED_REFRESH_SECRET',
                user_id: userId,
                session_id: `fixture-${userId}`,
                token_type: 'Bearer',
                expires_at: expiresAt,
                access_expires_at: expiresAt - 60,
              }),
              { status: 200 },
            )
          if (url.pathname === '/api/client/me')
            return new Response(
              JSON.stringify({
                user_id: userId,
                display_name: `夹具账号${userId}`,
                status: 'enabled',
                trial: { limit: 1, used: 0, reserved: 0, remaining: 1, expires_at: expiresAt },
                capabilities: { model: 'fixture-no-model-request', vision: false, max_images: 0 },
              }),
              { status: 200 },
            )
          throw Error(`Unexpected request path: ${url.pathname}`)
        },
      },
    })
    if (stage === 'a-first') fs.unlinkSync(path.join(auth, 'session.enc'))
    await runtime.start()
    if (stage === 'a-first') {
      assert.equal(runtime.snapshot().managed.session.status, 'signed_out')
      await runtime.execute({
        workspaceId: runtime.snapshot().workspaceId,
        action: 'managed-login',
        values: {},
      })
      await wait(() => runtime?.snapshot().managed.session.status === 'signed_in')
      assert.equal(runtime.snapshot().managed.restartRequired, false)
      assert.equal(runtime.scheduler().snapshot().running, true)
      checks.push(
        'known-account startup without credentials resumes scheduler after same-account login',
      )
    }
    // A startup observation must be scheduled after managed.init makes the workspace accessible.
    await wait(() => runtime?.snapshot().reporting?.today.real['buyerMessage'] === expected)
    checks.push('real runtime observes archive after managed session initialization')
    assert.equal(runtime.dataDirectory(), payloadDir)
    assert.equal(runtime.snapshot().managed.session.account?.userId, userId)
    checks.push('actual managed account reads the shared local directory')
    win = buildPane({ smoke: true })
    off = enlistBusinessIpc(runtime)
    await haulPainter(win, '/shop/manage?panel=home')
    const dto = await win.webContents.executeJavaScript('window.balongDesktop.backendSnapshot()')
    assert.equal(dto.reporting.today.real.buyerMessage, expected)
    assert.equal(dto.managed.session.account.userId, userId)
    checks.push('real sandboxed preload and business IPC return reporting DTO')
    const snapshot = runtime.snapshot()
    const exported = JSON.stringify(
      dashboardDump(assembleDashboard(snapshot, [], 'today', Date.now()), 'today', Date.now()),
    )
    const ledger = fs.readFileSync(path.join(payloadDir, 'reporting-events-v1.json'), 'utf8')
    for (const sensitive of [
      'PRIVATE_BUYER_UID',
      'PRIVATE_BUYER_NAME',
      'PRIVATE_CUSTOMER_BODY',
      'ISOLATED_ACCESS_SECRET',
      'ISOLATED_REFRESH_SECRET',
    ]) {
      assert(!exported.includes(sensitive))
      assert(!ledger.includes(sensitive))
    }
    checks.push('native runtime export and durable ledger exclude buyer details and credentials')
    const pipe = buildLedgeringAssembly(path.join(root, `aftersale-${stage}`))
    const source = {
      storeId: 'fixture-store',
      storeName: '隔离',
      platform: 'pdd-web',
      kind: 'aftersale' as const,
      status: 'success' as const,
      complete: true,
      total: 2,
      message: '',
      lastSyncedAt: Date.now(),
      items: [],
    }
    const aftersaleStill = {
      ...snapshot,
      reporting: pipe.snapshot({ workspaceId: snapshot.workspaceId, stores: [source] }),
    }
    const summary = assembleDashboard(aftersaleStill, [], 'today', Date.now())
    assert.equal(summary.aftersales.total, 2)
    assert.equal(summary.aftersales.sources[0]?.scope, 'current-merchant-pending')
    const stale = assembleDashboard(
      {
        ...snapshot,
        reporting: pipe.snapshot({
          workspaceId: snapshot.workspaceId,
          stores: [{ ...source, status: 'stale' }],
        }),
      },
      [],
      'today',
      Date.now(),
    )
    assert.equal(stale.aftersales.total, null)
    checks.push('synthetic aftersale pending scope is explicit and stale totals are unavailable')
    const timerBeforeSignout = runtime.scheduler()
    await runtime.execute({
      workspaceId: snapshot.workspaceId,
      action: 'managed-logout',
      values: {},
    })
    assert.equal(runtime.snapshot().reporting?.today.real['buyerMessage'], expected)
    checks.push('logout keeps shared local reporting visible')
    assert.equal(timerBeforeSignout.snapshot().running, true, 'logout keeps shared local scheduler')
    await runtime.execute({
      workspaceId: snapshot.workspaceId,
      action: 'managed-login',
      values: {},
    })
    await wait(() => runtime?.snapshot().managed.session.status === 'signed_in')
    assert.equal(runtime.snapshot().managed.restartRequired, false)
    assert.equal(
      runtime.scheduler().snapshot().running,
      true,
      'same-account login must restart scheduler',
    )
    checks.push('same-account reauthentication resumes scheduler without workspace replacement')
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(
      path.join(output, `${stage}.json`),
      JSON.stringify(
        {
          stage,
          passed: true,
          expectedBuyerEvents: expected,
          ledgerFingerprint: hash(ledger),
          checks,
          blockedBrowserNetworkAttempts: networkTries,
          scope:
            'isolated Electron, actual runtime/preload/IPC, synthetic account and archive, no live platform or model calls',
        },
        null,
        2,
      ),
    )
  })
  .catch((error: unknown) => {
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(
      path.join(output, `${stage}-failure.txt`),
      error instanceof Error ? error.stack || error.message : String(error),
    )
    process.exitCode = 1
  })
  .finally(async () => {
    off?.()
    win?.destroy()
    await runtime?.dispose()
    app.exit(Number(process.exitCode || 0))
  })
