import type { BrowserWindow } from 'electron'
import assert from 'node:assert/strict'

/** UI-only checks: no real credentials, remote login, model calls or buyer messages. */
export async function simpleSigninAudits(options: {
  win: BrowserWindow
  load(route: string): Promise<void>
  check(name: string, route: string, run: () => Promise<void>): Promise<void>
}) {
  const { win, load, check } = options
  const evaluate = <T>(script: string) => win.webContents.executeJavaScript(script) as Promise<T>
  async function wait(script: string) {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await evaluate<boolean>(script)) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error('等待登录界面超时')
  }
  const open = async () => {
    await evaluate(
      `(async () => { document.querySelector('.topComputeTrigger').click(); await Promise.resolve(); document.querySelector('.account-entry')?.click() })()`,
    )
    await wait(`Boolean(document.querySelector('.simpleLoginDialog .serviceOption'))`)
  }
  await check('login:one-entry-and-two-simple-options', '/', async () => {
    await load('/')
    await open()
    const text = await evaluate<string>(`document.querySelector('.simpleLoginDialog').innerText`)
    assert.match(text, /第三方托管服务/)
    assert.match(text, /无需配置 API/)
    assert.match(text, /TOK 积分由第三方 TOK 平台提供和管理/)
    assert.ok(await evaluate(`!document.querySelector('.topActions .login-trigger')`))
    assert.doesNotMatch(text, /充值|套餐/)
  })
  await check('login:support-page-opens', '/shop/recharge', async () => {
    await load('/shop/recharge')
    await wait(
      `location.hash === '#/shop/recharge' && Boolean(document.querySelector('.billingDashboard'))`,
    )
  })
  await check('login:closing-clears-unsaved-key', '/', async () => {
    await load('/')
    await open()
    await evaluate(`document.querySelector('.apiEntry button').click()`)
    await wait(`Boolean(document.querySelector('.simpleLoginDialog input[type="password"]'))`)
    await evaluate(`(() => {
      const input = document.querySelector('.simpleLoginDialog input[type="password"]');
      input.value = 'isolated-unsaved-placeholder';
      input.dispatchEvent(new Event('input', {bubbles: true}));
      document.querySelector('.simpleLoginDialog .el-dialog__headerbtn').click();
    })()`)
    await wait(
      `!document.querySelector('.simpleLoginDialog') || document.querySelector('.simpleLoginDialog').getBoundingClientRect().width === 0`,
    )
    await open()
    await evaluate(`document.querySelector('.apiEntry button').click()`)
    await wait(`Boolean(document.querySelector('.simpleLoginDialog input[type="password"]'))`)
    assert.equal(
      await evaluate(`document.querySelector('.simpleLoginDialog input[type="password"]').value`),
      '',
    )
    await evaluate(`document.querySelector('.simpleLoginDialog .el-dialog__headerbtn').click()`)
  })
  await check('settings:legacy-route-redirect', '/settings', async () => {
    await load('/settings')
    assert.equal(await evaluate<boolean>(`location.hash.includes('/shop/manage')`), true)
    assert.doesNotMatch(await evaluate<string>('document.body.innerText'), /高级模型配置/)
  })
}
