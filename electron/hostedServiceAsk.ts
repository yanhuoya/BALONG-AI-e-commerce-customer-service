import { hostedBusinessCargoSchema } from '../src/shared/contracts/hostedBusiness'

export const hostedServiceAskSchema = hostedBusinessCargoSchema

/** Only a main-process validated team/billing path can reuse the encrypted device session. */
export function confirmHostedServiceAsk(
  endpoint: string,
  input: {
    method?: string
    body?: unknown
  } = {},
) {
  return hostedServiceAskSchema.parse({ endpoint, ...input })
}
