export const merchantWebPlatforms = {
  'doudian-web': {
    label: '抖店店铺',
    url: 'https://fxg.jinritemai.com/',
    domain: 'jinritemai.com',
  },
  jd: { label: '京麦店铺', url: 'https://shop.jd.com/', domain: 'jd.com' },
  qianfan: { label: '小红书店铺', url: 'https://ark.xiaohongshu.com/', domain: 'xiaohongshu.com' },
  dewu: { label: '得物店铺', url: 'https://stark.dewu.com/', domain: 'dewu.com' },
  kuaishou: { label: '快手店铺', url: 'https://s.kwaixiaodian.com/', domain: 'kwaixiaodian.com' },
  wechat: { label: '微信店铺', url: 'https://store.weixin.qq.com/', domain: 'weixin.qq.com' },
} as const

export type MerchantWebPlatform = keyof typeof merchantWebPlatforms
export function isMerchantWebPlatform(id: string): id is MerchantWebPlatform {
  return Object.hasOwn(merchantWebPlatforms, id)
}

export function isShopBackendPlatform(
  id: string,
): id is 'pdd-web' | 'doudian-client' | 'xianyu' | MerchantWebPlatform {
  return id === 'pdd-web' || id === 'doudian-client' || id === 'xianyu' || isMerchantWebPlatform(id)
}

export function canOpenStoreBackend(store: {
  platform: string
  runtime: {
    open: boolean
    online: boolean
    authenticated?: boolean | null
    identityError?: string
  }
}): boolean {
  const { runtime } = store
  return (
    isShopBackendPlatform(store.platform) &&
    runtime.open &&
    (isMerchantWebPlatform(store.platform) ||
      (runtime.online &&
        !runtime.identityError &&
        (runtime.authenticated === true ||
          (store.platform === 'doudian-client' && runtime.authenticated !== false))))
  )
}

export const merchantWebEntries = Object.entries(merchantWebPlatforms).map(([id, item]) => ({
  id,
  label: item.label,
}))
