import pdd from '@/UI/images/workbenchPlatformPdd.png'
import doudian from '@/UI/images/workbenchPlatformDoudian.png'
import dewu from '@/UI/images/workbenchPlatformDewu.png'
import qianniu from '@/UI/images/workbenchPlatformQianniu.png'
import qianfan from '@/UI/images/workbenchPlatformQianfan.png'
import kuaishou from '@/UI/images/workbenchPlatformKuaishou.png'
import jd from '@/UI/images/workbenchPlatformJingmai.png'
import wechat from '@/UI/images/workbenchPlatformWechat.png'
import xianyu from '@/UI/images/workbenchPlatformXianyu.png'
import { simPlatformId, simPlatformLabel } from '@/shared/contracts/simulation'

export interface PlatformLabel {
  label: string
  icon?: string
}

/** One display mapping for store platform ids; unknown ids stay visible instead of being mislabeled. */
const brands: Record<string, PlatformLabel> = {
  'pdd-web': { label: '拼多多', icon: pdd },
  'pdd-client': { label: '拼多多客户端', icon: pdd },
  'doudian-web': { label: '抖店', icon: doudian },
  'doudian-client': { label: '抖店客户端', icon: doudian },
  dewu: { label: '得物', icon: dewu },
  qianniu: { label: '千牛', icon: qianniu },
  qianfan: { label: '小红书', icon: qianfan },
  kuaishou: { label: '快手', icon: kuaishou },
  jd: { label: '京麦', icon: jd },
  jingmai: { label: '京麦', icon: jd },
  wechat: { label: '微信', icon: wechat },
  xianyu: { label: '闲鱼', icon: xianyu },
  [simPlatformId]: { label: simPlatformLabel },
}

export const platformBrand = (platform: string): PlatformLabel =>
  brands[platform] ?? { label: platform }
