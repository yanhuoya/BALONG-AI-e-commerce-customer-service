import type { InjectionKey } from 'vue'
import type { PlatformStudyTransport } from '../../shared/contracts/platformStudy'

/** App assembly injects a lease-checked desktop adapter; browser previews remain read-only. */
export const platformStudyTransportTokenKey: InjectionKey<PlatformStudyTransport> = Symbol(
  'platform-learning-transport',
)

export type {
  PlatformStudyTransport,
  PlatformStudyStill,
  PlatformStudyBegin,
  PlatformStudyChoreAsk,
  PlatformStudyAssess,
  PlatformStudyUnlockOrigin,
} from '../../shared/contracts/platformStudy'
