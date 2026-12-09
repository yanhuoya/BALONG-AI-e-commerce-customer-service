import type { BrowserWindow, WebContentsView } from 'electron'
import { workbenchTitlebarHeight } from '../src/shared/workbenchViewport'

export type PlatformViewportLayout = 'default' | 'onboarding-login'
export type PlatformPresentation = {
  storeId: string
  visible: boolean
  layout: PlatformViewportLayout
}

type PlatformViews = ReadonlyMap<
  string,
  { store: { platform: string }; view: WebContentsView | null }
>
export type PlatformScreenArrangement = (entries: PlatformViews) => void

export function platformViewBounds(
  window: BrowserWindow | undefined,
  layout: PlatformViewportLayout,
) {
  if (!window || window.isDestroyed()) return null
  const [width, height] = window.getContentSize()
  const x = 300
  const y = layout === 'onboarding-login' ? 216 : workbenchTitlebarHeight
  return { x, y, width: Math.max(0, width - x), height: Math.max(0, height - y) }
}

export function layoutPlatformViews(
  entries: PlatformViews,
  window: BrowserWindow | undefined,
  presentation: PlatformPresentation,
) {
  const bounds = platformViewBounds(window, presentation.layout)
  for (const [id, { view }] of entries) {
    if (!view) continue
    const visible = Boolean(
      bounds?.width && bounds.height && presentation.visible && id === presentation.storeId,
    )
    view.setVisible(visible)
    if (visible && bounds) view.setBounds(bounds)
  }
}
