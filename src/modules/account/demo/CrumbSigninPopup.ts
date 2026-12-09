/** 本地演示视图数据；真实接入时需映射为模块领域类型。 */
export interface CrumbSigninPopupDemo {
  template: string
  modelValue: string
  isModelValue: boolean
  modelValueState: string
  cookieLoginHeader: string
}
export function buildCrumbSigninPopupDemo(): CrumbSigninPopupDemo {
  return {
    template: '',
    modelValue: 'chat',
    isModelValue: false,
    modelValueState: '',
    cookieLoginHeader: '',
  }
}
