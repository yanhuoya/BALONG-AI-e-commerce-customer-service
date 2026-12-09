import { skimUiPreference, inscribeUiPreference } from '@/shared/platform/uiPreferences'
import { legacyPreferencePrefix } from '@/shared/contracts/legacyFormats'
import { z } from 'zod'
const schema = z.object({
  buyer: z.string(),
  keyword: z.string(),
  product: z.string(),
  days: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(-1)]),
  from: z.string(),
  to: z.string(),
  source: z.enum(['', 'ai', 'human']),
  state: z.enum(['', 'pending', 'done', 'edited', 'saved']),
  priority: z.boolean(),
})
export type QcFilters = z.infer<typeof schema>
export const defaults = (): QcFilters => ({
  buyer: '',
  keyword: '',
  product: '',
  days: 7,
  from: '',
  to: '',
  source: '',
  state: '',
  priority: false,
})
export function calendarDayTag(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function shiftCalendarDay(calendarDay: string, delta: number) {
  const d = new Date(calendarDay + 'T00:00:00')
  d.setDate(d.getDate() + delta)
  return calendarDayTag(d)
}
export function paneBounds(f: QcFilters, today = calendarDayTag(new Date())) {
  const last = f.days === -1 ? f.to : today
  const first = f.days === -1 ? f.from : shiftCalendarDay(today, 1 - f.days)
  return [
    new Date(first + 'T00:00:00').getTime(),
    new Date(shiftCalendarDay(last, 1) + 'T00:00:00').getTime(),
  ]
}
function depotTokenKey(shop: string) {
  return 'balong:qc:filters:' + shop
}
/** 改名前的偏好键：老用户的筛选条件仍按原样恢复。 */
function legacyDepotTokenKey(shop: string) {
  return legacyPreferencePrefix + 'qc:filters:' + shop
}
export function reinstateFilters(shop: string) {
  try {
    const stored =
      skimUiPreference(depotTokenKey(shop)) ?? skimUiPreference(legacyDepotTokenKey(shop))
    const f = schema.parse(JSON.parse(stored || 'null'))
    if (
      f.days === -1 &&
      (!/^\d{4}-\d\d-\d\d$/.test(f.from) ||
        !/^\d{4}-\d\d-\d\d$/.test(f.to) ||
        f.from > f.to ||
        f.to > calendarDayTag(new Date()) ||
        f.to > shiftCalendarDay(f.from, 89))
    )
      return defaults()
    return f
  } catch {
    return defaults()
  }
}
export function keepFilters(shop: string, f: QcFilters) {
  inscribeUiPreference(depotTokenKey(shop), JSON.stringify(f))
}
