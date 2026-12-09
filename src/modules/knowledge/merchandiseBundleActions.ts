import type KnowledgeProductPackage from './components/ExpertiseMerchandiseBundle.vue'
import type { buildExpertiseTenant } from './keeperService'

type BundleActions = Pick<
  InstanceType<typeof KnowledgeProductPackage>['$props'],
  | 'load'
  | 'images'
  | 'save'
  | 'publish'
  | 'withdraw'
  | 'estimate'
  | 'start'
  | 'reviewRead'
  | 'reviewSave'
  | 'reviewComplete'
  | 'reviewAutoFill'
  | 'reviewOrganize'
  | 'reviewOrganizeRead'
  | 'reviewOrganizeSave'
  | 'reviewOrganizeApprove'
  | 'reviewOrganizeWithdraw'
>

export function buildMerchandiseBundleActions(
  service: Pick<
    ReturnType<typeof buildExpertiseTenant>,
    'productPackage' | 'productPackageImages' | 'pipeline'
  >,
  storeId: string,
  bindingId: string,
): Required<BundleActions> {
  return {
    load: () => service.productPackage({ action: 'read', storeId, bindingId }),
    images: () => service.productPackageImages(storeId, bindingId),
    save: (input) => service.productPackage({ action: 'save', storeId, draft: input }),
    publish: (sketchIdent, expectedRevision, manualReviewEdits) =>
      service.productPackage({
        action: 'publish',
        storeId,
        bindingId,
        draftId: sketchIdent,
        expectedRevision,
        manualReviewEdits,
      }),
    withdraw: (expectedRevision) =>
      service.productPackage({
        action: 'withdraw',
        storeId,
        bindingId,
        expectedRevision,
      }),
    estimate: (mode, force, options) =>
      service.pipeline({
        action: 'product-estimate',
        storeId,
        bindingId,
        mode,
        force,
        unlimitedCalls: options.unlimitedCalls,
        autoRetry: options.autoRetry,
        collectQuestions: options.collectQuestions,
      }),
    start: (guessIdent) =>
      service.pipeline({
        action: 'product-start',
        storeId,
        bindingId,
        estimateId: guessIdent,
      }),
    reviewRead: (jobId) => service.pipeline({ action: 'product-review-read', storeId, jobId }),
    reviewSave: (jobId, input) =>
      service.pipeline({ action: 'product-review-save', storeId, jobId, ...input }),
    reviewComplete: (jobId, input) =>
      service.pipeline({ action: 'product-review-complete', storeId, jobId, ...input }),
    reviewAutoFill: (jobId, input) =>
      service.pipeline({ action: 'product-review-auto-fill', storeId, jobId, ...input }),
    reviewOrganize: (jobId, input) =>
      service.pipeline({ action: 'product-review-organize', storeId, jobId, ...input }),
    reviewOrganizeRead: (jobId) =>
      service.pipeline({ action: 'product-review-organize-read', storeId, jobId }),
    reviewOrganizeSave: (jobId, input) =>
      service.pipeline({ action: 'product-review-organize-save', storeId, jobId, ...input }),
    reviewOrganizeApprove: (jobId) =>
      service.pipeline({ action: 'product-review-organize-approve', storeId, jobId }),
    reviewOrganizeWithdraw: (jobId) =>
      service.pipeline({ action: 'product-review-organize-withdraw', storeId, jobId }),
  }
}
