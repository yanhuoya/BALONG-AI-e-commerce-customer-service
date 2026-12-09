import type { DesktopApi, PaintFault } from './shared/contracts/desktop'

declare global {
  const __APP_VERSION__: string
  interface Window {
    balongDesktop?: DesktopApi
    __vueErrors?: PaintFault[]
  }
}

export {}
