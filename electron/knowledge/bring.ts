import { randomUUID } from 'node:crypto'
import {
  bringDigest as digest,
  originalBlobType,
  partIdentityMark,
  originPartIdentityMark,
  invalidateDetachedParts,
  type BringDocument,
} from './bringIdentityMark'
import type { ExpertiseVault } from './vault'
import type {
  ExpertiseErrand,
  ExpertiseArtifact,
  ExpertiseOriginRef,
  ExpertiseOriginLocator,
  MerchandiseTie,
} from '../../src/shared/contracts/expertise'
import type { KnowledgeImportPreview } from '../../src/shared/contracts/expertiseAssembly'
import { pictureParts, decodeExpertiseBlob, type DecodedPart } from './origins'
export const originalTag = '原文件：'
interface BringItem {
  key: string
  partKey: string
  label: string
  text: string
  locator: ExpertiseOriginLocator
  assetIds: string[]
  product?: DecodedPart['product']
  intent?: DecodedPart['intent']
  chat?: boolean
  bindingId?: string
  duplicate: boolean
}
interface BringPlan {
  storeId: string
  sourceRefs: ExpertiseOriginRef[]
  bindings: MerchandiseTie[]
  membership: string
  items: BringItem[]
  documents: BringDocument[]
}
export function buildExpertiseImporter(options: {
  repository: ExpertiseVault
  assertStore?(storeId: string): void
  assertActive(): void
  changed(): void
}) {
  const repo = options.repository
  const workers = new Map<string, AbortController>(),
    runs = new Map<string, Promise<void>>()
  let closed = false
  const membership = (storeId: string) =>
    JSON.stringify(
      repo
        .listBindings()
        .filter((b) => b.storeId === storeId)
        .map((b) => [b.id, b.revision])
        .sort(),
    )
  function active(storeId: string, bindingId?: string) {
    if (closed) throw Error('导入服务已关闭')
    options.assertActive()
    options.assertStore?.(storeId)
    if (bindingId) {
      const b = repo.getBinding(bindingId)
      if (!b?.active || b.storeId !== storeId) throw Error('目标商品已变化')
    }
  }
  function enlistBlobs(
    storeId: string,
    files: { name: string; bytes: Uint8Array }[],
    bindingId?: string,
  ) {
    active(storeId, bindingId)
    return repo.transaction(() =>
      files.map((file) => {
        const asset = repo.addAsset(
          file.bytes,
          {
            name: file.name,
            mimeType: originalBlobType(file.name).mimeType,
          },
          storeId,
        )
        const old = repo
          .listSources({ storeId })
          .find(
            (s) =>
              s.label === originalTag + file.name &&
              repo.getMetadata(`cleared-source:${s.id}`) !== '1' &&
              s.locator.assetId === asset.id &&
              s.bindingId === bindingId,
          )
        const sourceId =
          old?.id ??
          repo.saveSource({
            storeId,
            bindingId,
            kind: 'document',
            label: originalTag + file.name,
            text: '原始文件已保存；解析内容和处理结果请查看对应资料与任务。',
            locator: { assetId: asset.id },
            assetIds: [asset.id],
          }).id
        if (!repo.getMetadata(`original-file:${sourceId}`))
          repo.setMetadata(`original-file:${sourceId}`, JSON.stringify(originalBlobType(file.name)))
        return sourceId
      }),
    )
  }
  async function preview(
    storeId: string,
    sourceIds: string[],
    bindingIds: string[],
  ): Promise<KnowledgeImportPreview> {
    active(storeId)
    if (!sourceIds.length) throw Error('请选择资料')
    const bindings = bindingIds.map((id) => {
      active(storeId, id)
      return repo.getBinding(id)!
    })
    const before = membership(storeId),
      refs: ExpertiseOriginRef[] = [],
      items: BringItem[] = [],
      documents: BringDocument[] = [],
      warnings: string[] = [],
      encodings: string[] = []
    const seen = new Set<string>()
    for (const id of new Set(sourceIds)) {
      const source = repo.getSource(id)
      if (
        !source ||
        source.storeId !== storeId ||
        !source.label.startsWith(originalTag) ||
        !source.locator.assetId
      )
        throw Error('不是当前店铺登记的原始文件')
      refs.push({ sourceId: id, revision: source.revision })
      const original = repo.row<ExpertiseArtifact>('assets', source.locator.assetId)!
      const blobExtraInfo = repo.getMetadata(`original-file:${source.id}`)
      const file = blobExtraInfo
        ? (JSON.parse(blobExtraInfo) as { name: string; extension: string; mimeType: string })
        : originalBlobType(source.label.slice(originalTag.length))
      const parsed = await decodeExpertiseBlob(file.name, repo.readAsset(original.id))
      const targets = bindings.length ? bindings.map((b) => b.id) : [source.bindingId ?? '']
      const merchandiseRows = parsed.parts.some((part) => Boolean(part.product))
      const documentTokenKey = digest([
        storeId,
        file.name,
        merchandiseRows ? ['csv-products'] : [...targets].sort(),
      ])
      const document: BringDocument = {
        key: documentTokenKey,
        label: file.name,
        targets,
        productRows: merchandiseRows,
        lease: repo.getMetadata(`import-document:${documentTokenKey}`),
        partKeys: [],
      }
      if (documents.some((existing) => existing.key === document.key))
        throw Error('同一目标不能同时导入多个同名文件；请改名或分别确认替换')
      documents.push(document)
      if (repo.listSources({ storeId }).some((s) => s.label === file.name && !s.removed))
        warnings.push(
          `${file.name}：同名资料按位置更新；被修改或移除位置的已审核引用将失效，旧版本仍可核对。`,
        )
      active(storeId)
      warnings.push(...parsed.warnings)
      encodings.push(`${source.label.slice(originalTag.length)}：${parsed.encoding}`)
      // Reimporting identical bytes must preserve existing source IDs and reviewed citations.
      // A target imported before whole-image storage can still own several source tiles.
      const legacyPicture = new Map<number, Set<string>>()
      for (const previous of repo.listSources({ storeId })) {
        const { image, tile, assetId } = previous.locator
        const target = previous.bindingId ?? ''
        if (
          previous.label !== file.name ||
          assetId !== original.id ||
          !image ||
          (tile ?? 0) < 2 ||
          !targets.includes(target) ||
          repo.getMetadata(`cleared-source:${previous.id}`) === '1'
        )
          continue
        const legacyTargets = legacyPicture.get(image) ?? new Set<string>()
        legacyTargets.add(target)
        legacyPicture.set(image, legacyTargets)
      }
      const variants: { part: DecodedPart; legacy: boolean }[] = []
      for (const part of parsed.parts) {
        variants.push({ part, legacy: false })
        if (part.image && legacyPicture.has(part.locator.image ?? 0)) {
          const oldTiles = await pictureParts(part.image.bytes, part.locator)
          variants.push(...oldTiles.map((tile) => ({ part: tile, legacy: true })))
        }
      }
      for (const { part, legacy } of variants) {
        const assetIds = [original.id]
        if (part.image) {
          const visual = repo.addAsset(
            part.image.bytes,
            { name: `${file.name}图像`, mimeType: part.image.mimeType },
            storeId,
          )
          if (visual.id !== original.id) assetIds.push(visual.id)
        }
        let targets: (MerchandiseTie | undefined)[] = part.product
          ? [undefined]
          : bindings.length
            ? bindings
            : [source.bindingId ? (repo.getBinding(source.bindingId) ?? undefined) : undefined]
        if (part.intent?.productIds.length) {
          targets = repo
            .listBindings()
            .filter(
              (b) =>
                b.storeId === storeId &&
                b.skuId === (part.intent!.skuId ?? '') &&
                part.intent!.productIds.includes(b.productId) &&
                (!bindings.length ||
                  bindings.some((v) => v.id === b.id || (!v.skuId && v.productId === b.productId))),
            )
          if (targets.length !== new Set(part.intent.productIds).size)
            throw Error('意图JSON中有未映射到所选店铺/商品的编号，请先建立对应商品或修正导入文件')
        }
        for (const target of targets) {
          if (Boolean(legacyPicture.get(part.locator.image ?? 0)?.has(target?.id ?? '')) !== legacy)
            continue
          const partTokenKey = partIdentityMark(
            file.name,
            part.product?.productId ?? target?.id,
            part.locator,
            Boolean(part.product),
          )
          document.partKeys.push(partTokenKey)
          if (target && !document.targets.includes(target.id)) document.targets.push(target.id)
          const key = digest([
            file.name,
            storeId,
            original.id,
            part.locator,
            part.product?.productId,
            target?.id ?? '',
            part.intent ?? null,
          ])
          const previous = repo
            .listSources({ storeId })
            .find(
              (source) =>
                source.locator.assetId &&
                repo.getMetadata(`cleared-source:${source.id}`) !== '1' &&
                originPartIdentityMark(repo, source, Boolean(part.product)) === partTokenKey,
            )
          const duplicate =
            seen.has(key) ||
            Boolean(
              previous &&
                !previous.removed &&
                previous.locator.assetId === original.id &&
                previous.text === part.text,
            )
          seen.add(key)
          items.push({
            key,
            partKey: partTokenKey,
            label: source.label.slice(originalTag.length),
            text: part.text,
            locator: {
              ...part.locator,
              assetId: original.id,
              ...(part.image ? { imageAssetId: assetIds.at(-1)! } : {}),
            },
            assetIds,
            product: part.product,
            intent: part.intent,
            chat: part.chat,
            bindingId: target?.id,
            duplicate,
          })
        }
      }
    }
    if (
      before !== membership(storeId) ||
      refs.some((r) => repo.getSource(r.sourceId)?.revision !== r.revision)
    )
      throw Error('预览期间资料或商品已变化，请重试')
    const merchandiseRows = new Set<string>()
    for (const item of items)
      if (item.product) {
        if (merchandiseRows.has(item.product.productId)) item.duplicate = true
        merchandiseRows.add(item.product.productId)
      }
    const previewIdent = randomUUID(),
      plan: BringPlan = {
        storeId,
        sourceRefs: refs,
        bindings,
        membership: before,
        items,
        documents,
      }
    repo.setMetadata(`import-preview:${previewIdent}`, JSON.stringify(plan))
    return {
      previewId: previewIdent,
      files: refs.length,
      parts: items.length,
      duplicates: items.filter((i) => i.duplicate).length,
      encodings,
      warnings,
      rows: items.map((item) => ({
        label: item.label,
        target: item.product
          ? `商品 ${item.product.productId} · ${item.product.title}`
          : item.bindingId
            ? `商品 ${repo.getBinding(item.bindingId)?.productId}`
            : '本店通用问答/资料',
        locator: item.locator,
        text: item.text.slice(0, 2000),
        duplicate: item.duplicate,
        kind: item.intent ? 'intent' : item.product ? 'product' : item.chat ? 'chat' : 'document',
      })),
    }
  }
  interface BringCheckpoint {
    index: number
    completed: number
    skipped: number
    membership: string
    sourceIds: string[]
  }
  function confirm(plan: BringPlan, currentMembership = plan.membership) {
    active(plan.storeId)
    if (
      (plan.documents ?? []).some(
        (d) => repo.getMetadata(`import-document:${d.key}`) !== d.lease,
      ) ||
      currentMembership !== membership(plan.storeId) ||
      plan.sourceRefs.some((ref) => repo.getSource(ref.sourceId)?.revision !== ref.revision)
    )
      throw Error('预览资料或目标商品已变化，请重新预览')
  }
  function getErrand(storeId: string, id: string) {
    active(storeId)
    const job = repo.getJob(id)
    if (!job || job.kind !== 'import' || job.storeId !== storeId) throw Error('导入任务不属于本店')
    return job
  }
  function apply(previewIdent: string, storeId: string) {
    active(storeId)
    const raw = repo.getMetadata(`import-preview:${previewIdent}`)
    if (!raw) throw Error('导入预览不存在，请重新选择')
    const plan = JSON.parse(raw) as BringPlan
    if (plan.storeId !== storeId) throw Error('导入店铺不符')
    confirm(plan)
    const job = repo.transaction(() => {
      for (const document of plan.documents ?? []) {
        document.lease = randomUUID()
        repo.setMetadata(`import-document:${document.key}`, document.lease)
      }
      return repo.createJob({ kind: 'import', storeId, payload: { ...plan } })
    })
    repo.setMetadata(`import-preview:${previewIdent}`, '')
    schedule(job.id)
    return { jobId: job.id }
  }
  function schedule(id: string) {
    const canceller = new AbortController()
    workers.set(id, canceller)
    setTimeout(() => {
      if (canceller.signal.aborted) {
        if (workers.get(id) === canceller) workers.delete(id)
        return
      }
      const operation = run(id, canceller).finally(() => {
        if (workers.get(id) === canceller) workers.delete(id)
        runs.delete(id)
      })
      runs.set(id, operation)
      void operation
    }, 0)
  }
  async function run(id: string, canceller: AbortController) {
    try {
      let job = repo.getJob(id)!
      const plan = job.payload as unknown as BringPlan
      let cp = (job.checkpoint.index === undefined
        ? { index: 0, completed: 0, skipped: 0, membership: plan.membership, sourceIds: [] }
        : job.checkpoint) as unknown as BringCheckpoint
      if (!['queued', 'running'].includes(job.status) || canceller.signal.aborted || closed) return
      confirm(plan, cp.membership)
      repo.transaction(() => invalidateDetachedParts(repo, plan.storeId, plan.documents ?? []))
      job = repo.updateJob(id, {
        expectedRevision: job.revision,
        status: 'running',
        checkpoint: { ...cp },
        progress: { completed: cp.index, total: plan.items.length },
      })
      while (cp.index < plan.items.length) {
        if (closed || canceller.signal.aborted) return
        confirm(plan, cp.membership)
        const item = plan.items[cp.index]!
        repo.transaction(() => {
          if (item.duplicate) cp.skipped++
          else {
            let binding = item.bindingId ? repo.getBinding(item.bindingId) : null
            if (item.product) {
              binding =
                repo
                  .listBindings()
                  .find(
                    (b) =>
                      b.storeId === plan.storeId &&
                      b.productId === item.product!.productId &&
                      !b.skuId,
                  ) ?? null
              if (!binding)
                binding = repo.bindProduct({
                  storeId: plan.storeId,
                  productId: item.product.productId,
                  title: item.product.title,
                  canonicalId: repo.saveCanonical({ title: item.product.title }).id,
                })
            }
            const previous = repo
              .listSources({ storeId: plan.storeId })
              .find(
                (source) =>
                  source.locator.assetId &&
                  repo.getMetadata(`cleared-source:${source.id}`) !== '1' &&
                  originPartIdentityMark(repo, source, Boolean(item.product)) ===
                    (item.partKey ??
                      partIdentityMark(
                        item.label,
                        item.product?.productId ?? binding?.id,
                        item.locator,
                        Boolean(item.product),
                      )),
              )
            const source = repo.saveSource({
              id: previous?.id,
              expectedRevision: previous?.revision,
              storeId: plan.storeId,
              bindingId: binding?.id,
              kind: item.chat ? 'chat' : item.locator.imageAssetId ? 'image' : 'document',
              label: item.label,
              text: item.text,
              locator: item.locator,
              assetIds: item.assetIds,
            })
            if (item.intent)
              repo.saveDraft({
                scope: binding
                  ? { kind: 'binding', bindingId: binding.id }
                  : { kind: 'store', storeId: plan.storeId },
                question: item.intent.question,
                answer: item.intent.answer,
                keywords: item.intent.keywords,
                origin: 'import',
                field: item.intent.field,
                expiresAt: item.intent.expiresAt,
                sourceRefs: [{ sourceId: source.id, revision: source.revision }],
              })
            repo.setMetadata(`import-item:${item.key}`, source.id)
            cp.sourceIds.push(source.id)
            cp.completed++
          }
          cp = { ...cp, index: cp.index + 1, membership: membership(plan.storeId) }
          job = repo.updateJob(id, {
            expectedRevision: job.revision,
            checkpoint: { ...cp },
            progress: { completed: cp.index, total: plan.items.length },
          })
        })
        options.changed()
        await new Promise<void>((resolve) => setImmediate(resolve))
      }
      if (!closed && !canceller.signal.aborted)
        repo.updateJob(id, {
          expectedRevision: job.revision,
          status: 'succeeded',
          error: cp.skipped ? `${cp.skipped}项重复已跳过` : '',
        })
    } catch (cause) {
      if (!closed && !canceller.signal.aborted) {
        const job = repo.getJob(id)!
        repo.updateJob(id, {
          expectedRevision: job.revision,
          status: 'failed',
          error: cause instanceof Error ? cause.message : String(cause),
        })
      }
    } finally {
      if (!closed) options.changed()
    }
  }
  function stop(storeId: string, id: string, cancel = false) {
    const job = getErrand(storeId, id)
    workers.get(id)?.abort()
    if (!['succeeded', 'cancelled'].includes(job.status))
      repo.updateJob(id, {
        expectedRevision: job.revision,
        status: cancel ? 'cancelled' : 'paused',
      })
    options.changed()
    return { jobId: id }
  }
  function resume(storeId: string, id: string) {
    const job = getErrand(storeId, id)
    if (workers.has(id)) throw Error('导入仍在停止，请稍后')
    if (!['paused', 'failed'].includes(job.status)) throw Error('此任务不能继续')
    const plan = job.payload as unknown as BringPlan
    confirm(
      plan,
      typeof job.checkpoint.membership === 'string' ? job.checkpoint.membership : plan.membership,
    )
    repo.updateJob(id, { expectedRevision: job.revision, status: 'queued', error: '' })
    schedule(id)
    return { jobId: id }
  }
  return {
    registerFiles: enlistBlobs,
    preview,
    apply,
    resume,
    pause: (s: string, id: string) => stop(s, id),
    cancel: (s: string, id: string) => stop(s, id, true),
    removeStore(storeId: string) {
      for (const job of repo
        .rows<ExpertiseErrand>('jobs')
        .filter(
          (j) =>
            j.kind === 'import' &&
            j.storeId === storeId &&
            !['succeeded', 'cancelled'].includes(j.status),
        ))
        stop(storeId, job.id, true)
      for (const [id, canceller] of workers)
        if (repo.getJob(id)?.storeId === storeId) canceller.abort()
    },
    async quiesceStore(storeId: string) {
      for (const [id, canceller] of workers)
        if (repo.getJob(id)?.storeId === storeId) canceller.abort()
      await Promise.allSettled(
        [...runs.entries()]
          .filter(([id]) => repo.getJob(id)?.storeId === storeId)
          .map(([, operation]) => operation),
      )
    },
    dispose() {
      if (closed) return
      for (const canceller of workers.values()) canceller.abort()
      for (const job of repo
        .rows<ExpertiseErrand>('jobs')
        .filter((j) => j.kind === 'import' && ['queued', 'running'].includes(j.status)))
        repo.updateJob(job.id, {
          expectedRevision: job.revision,
          status: 'paused',
          error: '应用退出，等待手动继续',
        })
      closed = true
    },
  }
}
