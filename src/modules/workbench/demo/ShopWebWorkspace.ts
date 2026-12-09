/** 本地演示视图数据；真实接入时需映射为模块领域类型。 */
export interface ShopWebWorkspaceDemo {
  stores: { stores: string; activeStoreId: string; visible: boolean }
  storeZoomCapture: string
  rows: Array<{ id: string; webPartition: string }>
  style: string
  styleSummary: string
}
export function buildShopWebWorkspaceDemo(): ShopWebWorkspaceDemo {
  return {
    stores: { stores: '', activeStoreId: '', visible: false },
    storeZoomCapture: '',
    rows: [],
    style: '',
    styleSummary: '',
  }
}
