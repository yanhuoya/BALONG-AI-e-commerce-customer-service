import path from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { dialog } from 'electron'
import type { Dialog } from '../../src/shared/contracts/backend'
import type { ExpertiseVault } from '../knowledge'
import type { ExpertiseModelPort, ExpertiseAssemblyPort, ExpertiseEngine } from '../expertiseEngine'
import { buildXianyuHarvestProvider, type XianyuListingPort } from '../knowledge/xianyuListing'
import { buildExpertiseHarvester } from '../knowledge/harvester'
import { buildExpertisePerDayAudit } from '../knowledge/perDay'
import { buildExpertisePictureOcr } from '../knowledge/pictureOcr'
import { buildExpertiseAssemblyCoordinator } from '../knowledge/assembly'
import { buildExpertiseOriginAssembly } from '../knowledge/originAssembly'
import type { buildPddStudyProvider } from '../pddStudyProvider'

/** The knowledge runtime owns the registered pipeline; this assembly only supplies its live ports. */
export interface ExpertiseAssemblyHolder {
  setPipeline(port: ExpertiseAssemblyPort): void
  assertStore(storeId: string): void
  complete: ExpertiseEngine['complete']
  prepareLearning?: ExpertiseEngine['prepareLearning']
  learningPolicy?: ExpertiseEngine['learningPolicy']
  vision: ExpertiseEngine['vision']
  modelIdentity(): string
  modelMinimumIntervalMs(): number
  modelMode?(): 'local' | 'managed'
  receptionBusy?(): boolean
}
export type ExpertiseHarvestProvider = Pick<
  ReturnType<typeof buildPddStudyProvider>,
  'identity' | 'collectProducts' | 'readProductImage'
>
export type ExpertisePictureRecognizer = NonNullable<
  Parameters<typeof buildExpertisePictureOcr>[0]['recognize']
>
type ExpertiseAssemblyCoordinator = ReturnType<typeof buildExpertiseAssemblyCoordinator>

/** Keep the model port live: managed mode and per-account limits change after startup. */
export function buildExpertiseOriginModel(
  knowledge: Pick<
    ExpertiseAssemblyHolder,
    | 'complete'
    | 'prepareLearning'
    | 'vision'
    | 'modelIdentity'
    | 'modelMinimumIntervalMs'
    | 'learningPolicy'
    | 'modelMode'
    | 'receptionBusy'
  >,
): ExpertiseModelPort {
  return {
    complete: knowledge.complete,
    // Never resolve this at assembly time: the runtime's model is installed
    // asynchronously by the backend and local Key must stay on the legacy path.
    get prepareLearning() {
      return knowledge.prepareLearning
    },
    vision: knowledge.vision,
    identity: knowledge.modelIdentity,
    minimumIntervalMs: knowledge.modelMinimumIntervalMs,
    learningPolicy: knowledge.learningPolicy,
    modelMode: knowledge.modelMode,
    receptionBusy: knowledge.receptionBusy,
  }
}

/**
 * Assembles collection, source import/learning and the daily check behind the single pipeline.
 * Read callbacks stay lazy because backend readiness and platform products are wired later.
 */
export function buildExpertiseAssemblyWiring(options: {
  workspaceId: string
  repository: ExpertiseVault
  knowledge: ExpertiseAssemblyHolder
  provider: ExpertiseHarvestProvider
  xianyuCatalog?: XianyuListingPort
  assertActive(): void
  getStore(storeId: string): { id: string; platform: string; storeName?: string } | undefined
  conversations(): Dialog[]
  dailyAvailable(): boolean
  dailyStores(): string[]
  changed(): void
  recognizeImage?: ExpertisePictureRecognizer
  pipeline?: ExpertiseAssemblyCoordinator
  simulationSources?: Parameters<typeof buildExpertiseOriginAssembly>[0]['simulationSources']
}) {
  const pipeline = options.pipeline ?? buildExpertiseAssemblyCoordinator()
  const xianyu = options.xianyuCatalog && buildXianyuHarvestProvider(options.xianyuCatalog)
  const originFor = (storeId: string) =>
    xianyu && options.getStore(storeId)?.platform === 'xianyu' ? xianyu : options.provider
  pipeline.register(
    buildExpertiseHarvester({
      repository: options.repository,
      supportsXianyu: Boolean(xianyu),
      provider: {
        identity: (id) => originFor(id).identity(id),
        collectProducts: (input) => originFor(input.identity.storeId).collectProducts(input),
      },
      readImage: (input) => originFor(input.identity.storeId).readProductImage(input),
      assertActive: options.assertActive,
      getStore: options.getStore,
      changed: options.changed,
    }),
  )
  pipeline.register(
    buildExpertiseOriginAssembly({
      repository: options.repository,
      imageOcr: buildExpertisePictureOcr({
        repository: options.repository,
        assertActive: options.assertActive,
        assertStore: options.knowledge.assertStore,
        recognize: options.recognizeImage,
      }),
      assertStore: options.knowledge.assertStore,
      getStore: options.getStore,
      model: buildExpertiseOriginModel(options.knowledge),
      assertActive: options.assertActive,
      changed: options.changed,
      chats: options.conversations,
      simulationSources: options.simulationSources,
      chooseFiles: async () => {
        const result = await dialog.showOpenDialog({
          title: '选择知识资料',
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: '知识资料',
              extensions: [
                'pdf',
                'docx',
                'xlsx',
                'csv',
                'txt',
                'md',
                'png',
                'jpg',
                'jpeg',
                'webp',
                'gif',
                'bmp',
                'json',
              ],
            },
          ],
        })
        options.assertActive()
        if (result.canceled) return []
        if (result.filePaths.length > 100) throw Error('一次最多100份资料')
        return Promise.all(
          result.filePaths.map(async (file) => {
            const info = await stat(file)
            if (!info.isFile() || info.size > 100 * 1024 * 1024)
              throw Error('仅接受100MB以内普通文件')
            return { name: path.basename(file), bytes: await readFile(file) }
          }),
        )
      },
    }),
  )
  options.knowledge.setPipeline(pipeline)
  const daily = buildExpertisePerDayAudit({
    repository: options.repository,
    available: options.dailyAvailable,
    stores: options.dailyStores,
    start: (storeId, bindingIds) =>
      pipeline.request({ action: 'start', kind: 'daily-check', storeId, bindingIds }),
  })
  return { pipeline, daily }
}
