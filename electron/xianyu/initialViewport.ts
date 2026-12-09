import type { BrowserWindow } from 'electron'
import {
  platformViewBounds,
  type PlatformScreenArrangement,
  type PlatformViewportLayout,
} from '../platformViewport'

export function withXianyuInitialViewport(
  arrangementScreen: PlatformScreenArrangement,
  getPane: () => BrowserWindow | undefined,
  getArrangement: () => PlatformViewportLayout,
): PlatformScreenArrangement {
  return (entries) => {
    arrangementScreen(entries)
    for (const { store, view } of entries.values()) {
      if (store.platform !== 'xianyu' || !view || view.getVisible()) continue
      const current = view.getBounds()
      if (current.width > 0 && current.height > 0) continue

      const window = getPane()
      if (!window || window.isDestroyed()) continue
      const bounds = platformViewBounds(window, getArrangement())
      if (!bounds) continue
      const { width, height } = bounds
      const parent = window.contentView
      const index = parent.children.indexOf(view)
      if (width <= 0 || height <= 0 || index < 0) continue

      // Chromium 首次以零尺寸挂载后，在隐藏状态直接设尺寸不会更新渲染视口。
      // 先在父窗口外设好尺寸，再按原顺序挂回，整个过程保留隐藏状态。
      parent.removeChildView(view)
      try {
        view.setBounds({ x: -width, y: 0, width, height })
      } finally {
        parent.addChildView(view, index)
      }
    }
  }
}
