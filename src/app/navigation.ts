import type { Component } from 'vue'
import { conversationRecordsName } from '@/shared/label'
import { ShopHomePanel, ShopGoodsPanel, ShopsListPanel } from '@/modules/shops'
import { ShopOpsPanel } from '@/modules/reception'
import {
  MediaLibrary,
  KnowledgeManagerView,
  ShopKbPanel,
  ShopIntentPanel,
  ShopIntentLearnPanel,
} from '@/modules/knowledge'
import { OpenSourceLicensesPanel } from '@/modules/legal'

/** 标题、面板和菜单共用此注册表；不再维护三份相互漂移的映射。 */
export const boardRosterBoard = {
  media: { title: '素材库', component: MediaLibrary },
  knowledge: { title: '知识库', component: KnowledgeManagerView },
  home: { title: '数据看板', component: ShopHomePanel },
  shops: { title: '店铺与商品', component: ShopsListPanel },
  goods: { title: '店铺商品', component: ShopGoodsPanel },
  desk: { title: '店铺工作台', component: ShopGoodsPanel },
  auto: { title: '自动操作', component: ShopOpsPanel },
  image: { title: '图片识别', component: ShopOpsPanel },
  intent: { title: '意图问法', component: ShopIntentPanel },
  'intent-doc': { title: '文档转意图', component: ShopIntentLearnPanel },
  'intent-chat': { title: '聊天转意图', component: ShopIntentLearnPanel },
  kb: { title: '尺码规格', component: ShopKbPanel },
  qc: { title: conversationRecordsName, component: KnowledgeManagerView },
  training: { title: 'AI训练场', component: KnowledgeManagerView },
  licenses: { title: '开源许可', component: OpenSourceLicensesPanel },
} satisfies Record<string, { title: string; component: Component }>

export type BoardTokenKey = keyof typeof boardRosterBoard
export interface NavItem {
  key: BoardTokenKey
  title: string
  children?: NavItem[]
}
export function isBoardTokenKey(value: unknown): value is BoardTokenKey {
  return typeof value === 'string' && Object.hasOwn(boardRosterBoard, value)
}
/** 旧模拟入口由配置中心兼容打开 AI 训练场。 */
export function resolveBoardTokenKey(value: unknown): BoardTokenKey {
  if (value === 'sim') return 'training'
  return isBoardTokenKey(value) ? value : 'shops'
}
const item = (key: BoardTokenKey, children?: BoardTokenKey[]): NavItem => ({
  key,
  title: boardRosterBoard[key].title,
  children: children?.map((key) => item(key)),
})
export const navGroups: { label?: string; items: NavItem[] }[] = [
  { items: [item('home'), item('shops'), item('knowledge')] },
  { items: [item('media'), item('image')] },
  { label: '接待质量', items: [item('qc'), item('training')] },
  { label: '关于', items: [item('licenses')] },
]
