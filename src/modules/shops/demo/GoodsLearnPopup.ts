/** 本地演示视图数据；真实接入时需映射为模块领域类型。 */
export interface GoodsLearnPopupDemo {
  isTemplate: boolean
  isTemplateSummary: boolean
  isDisabled: boolean
  disabled: number
  style: string
  gldPanel: string
  gldBtn: string
  gldBody: string
  gldPanelSummary: string
  gldBatch: string
  gldKpis: string
}
export function buildGoodsLearnPopupDemo(): GoodsLearnPopupDemo {
  return {
    isTemplate: false,
    isTemplateSummary: false,
    isDisabled: false,
    disabled: 0,
    style: '',
    gldPanel: '',
    gldBtn: '',
    gldBody: '',
    gldPanelSummary: '',
    gldBatch: '',
    gldKpis: '',
  }
}
