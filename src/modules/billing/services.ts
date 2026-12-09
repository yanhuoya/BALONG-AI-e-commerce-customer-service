import type { InjectionKey } from 'vue'
import {
  chargingListingSchema,
  chargingCheckoutSchema,
  chargingPurchaseSchema2,
  isChargingCheckoutLink,
  chargingIdentifier,
  chargingDuctSchema,
  type ChargingDuct,
} from './contracts'

/** 主进程实现受限认证请求。渲染层不接触 Bearer、供应商密钥或任意 URL 请求。 */
export interface ChargingTransport {
  request(
    method: 'GET' | 'POST',
    path:
      | '/api/client/billing'
      | '/api/client/billing/orders'
      | `/api/client/billing/orders/${string}`,
    body?: { plan_id: string; request_id: string; channel?: ChargingDuct },
  ): Promise<unknown>
  openCheckout(url: string): Promise<void>
}

export const chargingTransportTokenKey: InjectionKey<ChargingTransport> =
  Symbol('billing-transport')

export function buildChargingTenant(transport: ChargingTransport) {
  return {
    async catalog() {
      const result = chargingListingSchema.safeParse(
        await transport.request('GET', '/api/client/billing'),
      )
      if (!result.success)
        throw Object.assign(new Error('Invalid billing catalog'), { code: 'invalid_response' })
      return result.data
    },
    async orders() {
      const result = chargingPurchaseSchema2.safeParse(
        await transport.request('GET', '/api/client/billing/orders'),
      )
      if (!result.success)
        throw Object.assign(new Error('Invalid billing orders'), { code: 'invalid_response' })
      return result.data.orders
    },
    async checkout(planIdent: string, requestId: string, channel?: ChargingDuct) {
      // 订单号与请求号会进入受白名单限制的端点拼接，先按同一字符集核对。
      chargingIdentifier.parse(planIdent)
      chargingIdentifier.parse(requestId)
      if (channel) chargingDuctSchema.parse(channel)
      const result = chargingCheckoutSchema.safeParse(
        await transport.request('POST', '/api/client/billing/orders', {
          plan_id: planIdent,
          request_id: requestId,
          ...(channel ? { channel } : {}),
        }),
      )
      if (!result.success)
        throw Object.assign(new Error('Invalid billing checkout'), { code: 'invalid_response' })
      return result.data
    },
    async order(id: string) {
      chargingIdentifier.parse(id)
      const result = chargingCheckoutSchema.safeParse(
        await transport.request('GET', `/api/client/billing/orders/${id}`),
      )
      if (!result.success)
        throw Object.assign(new Error('Invalid billing order'), { code: 'invalid_response' })
      return result.data
    },
    async close(id: string) {
      chargingIdentifier.parse(id)
      const result = chargingCheckoutSchema.safeParse(
        await transport.request('POST', `/api/client/billing/orders/${id}/close`),
      )
      if (!result.success)
        throw Object.assign(new Error('Invalid billing close'), { code: 'invalid_response' })
      return result.data
    },
    async openCheckout(url: string) {
      if (!isChargingCheckoutLink(url)) throw new Error('支付地址未通过校验')
      await transport.openCheckout(url)
    },
  }
}
