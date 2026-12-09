import type { BrowserWindow, BrowserWindowConstructorOptions, WebContents } from 'electron'

const merchantBirthplace = 'https://mms.pinduoduo.com'

function webLink(value: string) {
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch {
    // Invalid and non-web URLs do not leave the desktop app.
  }
}

export function installPddShopPopups(
  page: WebContents,
  buildPane: (options: BrowserWindowConstructorOptions) => BrowserWindow,
  openExternal: (url: string) => Promise<void>,
) {
  const install = (opener: WebContents) => {
    opener.setWindowOpenHandler(({ url }) => {
      const target = webLink(url)
      if (
        webLink(opener.getURL())?.origin !== merchantBirthplace ||
        (url !== 'about:blank' && target?.origin !== merchantBirthplace)
      ) {
        if (target && target.origin !== merchantBirthplace)
          void openExternal(target.href).catch(() => {})
        return { action: 'deny' }
      }
      return {
        action: 'allow',
        createWindow: (options) => {
          const child = buildPane({
            ...options,
            webPreferences: {
              ...options.webPreferences,
              session: page.session,
              preload: undefined,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              webviewTag: false,
              webSecurity: true,
            },
          })
          const guard = (event: Electron.Event, destination: string) => {
            if (
              destination !== 'about:blank' &&
              webLink(destination)?.origin !== merchantBirthplace
            )
              event.preventDefault()
          }
          const shutWithOpener = () => {
            if (!child.isDestroyed()) child.destroy()
          }
          opener.once('destroyed', shutWithOpener)
          child.once('closed', () => opener.removeListener('destroyed', shutWithOpener))
          child.webContents.on('will-navigate', guard)
          child.webContents.on('will-redirect', guard)
          install(child.webContents)
          return child.webContents
        },
      }
    })
  }
  install(page)
}
