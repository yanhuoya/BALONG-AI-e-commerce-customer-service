export { default as ShopOpsPanel } from './components/OutletOpsBoard.vue'
export { default as AutoSettings } from './components/SelfPreference.vue'
export { default as ImageRecognizeSettings } from './components/PictureRecognizePreference.vue'
export { default as OperationApprovalPanel } from './components/ActionApprovalBoard.vue'
export { getReceptionService, useReceptionAction } from './services/action'
export {
  copyTransfer,
  buildReceptionSetupSaver,
  skimReceptionSetup,
  skimReceptionSetupOrigin,
} from './setup'
export type {
  ReceptionTransfer,
  ReceptionSetupSketch,
  ReceptionSetupPart,
  ReceptionSetupPersistLedger,
  ReceptionSetupSaver,
  ReceptionSetupOrigin,
  ReceptionSetupTarget,
  ReceptionGreeting,
} from './setup'
