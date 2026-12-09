export { default as ShopIntentPanel } from './components/OutletIntentBoard.vue'
export { default as ShopIntentLearnPanel } from './components/OutletIntentLearnBoard.vue'
export { default as ShopTrainingPanel } from './components/OutletTrainingBoard.vue'
export { default as TrainingCorrectModal } from './components/TrainingCorrectOverlay.vue'
export { default as ShopKbPanel } from './components/OutletKbBoard.vue'
export { default as IntentEditorModal } from './components/IntentEditorOverlay.vue'
export { default as ExampleDialog } from './components/ExamplePopup.vue'
export { platformStudyTransportTokenKey } from './platformStudy'
export type {
  PlatformStudyTransport,
  PlatformStudyStill,
  PlatformStudyBegin,
  PlatformStudyChoreAsk,
  PlatformStudyAssess,
  PlatformStudyUnlockOrigin,
} from './platformStudy'

export { default as KnowledgeManagerView } from './components/ExpertiseKeeperScreen.vue'
export { openKnowledgeManager, buildExpertiseTenant } from './keeperService'
export { useExpertiseOnboarding } from './onboarding'
export { collectionIssueLabel } from './harvestIssue'

export { default as MediaLibrary } from './components/MediaLibrary.vue'

export { default as KnowledgeCatalogTable } from './components/ExpertiseListingGrid.vue'
export { buildSetupFaqSketch, type SetupFaqFields } from './setupFaqSketch'
export { default as SetupFaqFieldGroup } from './components/SetupFaqFields.vue'
export { default as SetupAnswerImages } from './components/SetupAnswerPicture.vue'

export { default as LearningRateLimitWait } from './components/StudyRateCapLinger.vue'
export { default as KnowledgeThumbnail } from './components/ExpertiseThumbnail.vue'
