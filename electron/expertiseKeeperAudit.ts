/** Hidden/offscreen native acceptance. Temporary account, synthetic knowledge, loopback model only. */
import { app, ipcMain, dialog, type BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BackendCommand } from '../src/shared/contracts/backend'
import { expertiseAskSchema } from '../src/shared/contracts/expertiseTenant'
import { createServer } from 'node:http'
import { buildPane, haulPainter } from './panes'
import { buildOnsiteEngine, requireAppFrame } from './onsiteEngine'
import { enlistBusinessIpc } from './businessIpc'
import { buildExpertisePane } from './expertisePane'
import { enlistExpertiseIpc } from './expertiseIpc'
import { buildWorkspaceEngine } from './workspaceEngine'
import { expertiseTypingAudit } from './expertiseTypingAudit'
import { expertiseHostedWipeAudit } from './expertiseHostedWipeAudit'
import { buildHarvesterRaw } from './knowledge/harvesterRaw'
import { merchandiseParticularOutcome } from './knowledge/merchandiseParticularOutcome'
import { merchandiseRawOutcome } from './knowledge/merchandiseRaw'

import { executePddSheetScript } from './pddHarvestProbe'
import { merchandiseHarvestSpanSchema } from '../src/shared/contracts/platformMerchandise'
import { merchandiseExpertiseBundleSchema } from '../src/shared/contracts/merchandiseExpertise'
import type { MerchandiseEntryFact } from '../src/shared/contracts/merchandiseExpertise'
import type { MerchandiseStudyGuess } from '../src/shared/contracts/expertiseAssembly'
import { merchandiseExpertiseFingerprint } from './knowledge/merchandiseBundle'
import { buildSetupRuleSet } from '../src/modules/shops/setupRuleSet'

const addQuestionEntry = '.questionAdd input'
const addQuestionButton = '[data-testid=append-question]'
const firstQuestion = '.questionList li:first-child .questionText'
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-manager-check-'))
const output = path.resolve('.local/artifacts/knowledgeManagerCheck/evidence')
fs.mkdirSync(output, { recursive: true })
if (fs.existsSync(path.join(output, 'failure.txt')))
  fs.renameSync(
    path.join(output, 'failure.txt'),
    path.join(output, `previous-failure-${Date.now()}.txt`),
  )
fs.writeFileSync(path.join(output, 'cleanup.json'), JSON.stringify({ directory: root }))
app.setPath('userData', path.join(root, 'electron'))
// 隔离验收由末尾显式 exit 决定结果；清理最后窗口不能抢先把失败变成默认 exit 0。
app.on('window-all-closed', () => {})
let runtime: ReturnType<typeof buildWorkspaceEngine> | undefined,
  parent: BrowserWindow | undefined,
  win: BrowserWindow | undefined
const calls: unknown[] = [],
  checks: string[] = []
const disposals: (() => void)[] = []
const model = createServer(async (req, res) => {
  let text = ''
  for await (const chunk of req) text += chunk
  const payload = JSON.parse(text) as { messages?: { role: string; content: unknown }[] }
  calls.push(payload)
  let content = process.argv.includes('--product-package-only')
    ? '隔离模型：材质为棉。'
    : '隔离模型：依据已审核资料，支持七天退换。'
  // 回环模型只回放协议夹具；它不代表图片语义识别或真实供应商用量。
  const prompt = String(payload.messages?.[0]?.content ?? '')
  if (prompt.includes('同一个买家问题')) {
    content = JSON.stringify({
      questions: ['这个规格也适用吗？', ' 这个规格也适用吗? ', '本款规格也能用吗？'],
    })
  } else if (prompt.includes('客服回复草稿助手')) {
    const input = JSON.parse(String(payload.messages?.[1]?.content ?? '{}')) as {
      answer?: string
    }
    content = JSON.stringify({
      reply: input.answer
        ? `您好，${input.answer}`
        : '您好，麻烦提供具体型号，我帮您核实是否适用。',
    })
  } else if (process.argv.includes('--product-package-only')) {
    if (prompt.includes('电商图片资料读取器'))
      content = JSON.stringify({
        facts: [
          { text: '合成像素观察，仅用于协议验收', kind: 'visible', conditions: [], sequence: null },
        ],
        unknowns: [],
      })
    else if (prompt.includes('商品资料综合整理器')) {
      const input = JSON.parse(
        String(payload.messages?.find((message) => message.role === 'user')?.content),
      ) as {
        scopedInputs: {
          id: string
          inputFacts: Pick<
            MerchandiseEntryFact,
            'id' | 'text' | 'protected' | 'steps' | 'conditions' | 'exceptions'
          >[]
        }[]
      }
      content = JSON.stringify({
        title: '隔离验收商品',
        partitions: input.scopedInputs.map((partition) => ({
          id: partition.id,
          sections: [
            {
              id: 'fixture',
              title: '合成资料',
              facts: partition.inputFacts.map((fact, index) => ({
                id: `fixture-${index}`,
                text: fact.text,
                conditions: fact.conditions ?? [],
                exceptions: fact.exceptions ?? [],
                steps: fact.steps ?? [],
                risk: 'normal',
                protected: fact.protected,
              })),
            },
          ],
          coverage: partition.inputFacts.map((fact, index) => ({
            inputFactId: fact.id,
            disposition: 'used',
            factIds: [`fixture-${index}`],
            reason: '',
          })),
        })),
        conflicts: [],
        unknowns: [],
      })
    } else if (prompt.includes('独立商品知识审查员') || prompt.includes('商品知识跨批独立审查员'))
      content = JSON.stringify({
        passed: true,
        issues: [],
        revisitSourceIds: [],
        revisitRegions: [],
      })
  }
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content,
          },
        },
      ],
    }),
  )
})
const lag = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function evaluate<T>(script: string): Promise<T> {
  try {
    return await win!.webContents.executeJavaScript(script, true)
  } catch (cause) {
    throw new Error(`Native evaluation failed: ${script}`, { cause })
  }
}
async function until(script: string) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate<boolean>(script)) return
    await lag(50)
  }
  throw Error('页面等待超时 ' + script + '\n' + (await evaluate<string>('document.body.innerText')))
}
async function click(text: string) {
  await evaluate(
    `(()=>{const node=[...document.querySelectorAll('button,[role="menuitem"]')].find(n=>n.textContent.trim()===${JSON.stringify(text)});if(!node)throw Error('missing button');node.click()})()`,
  )
  await lag(90)
}
async function unlockExpertisePreference() {
  const settings = `document.querySelector('[aria-label="知识库管理"] button')`
  if (!(await evaluate(`Boolean(${settings})`))) await click('知识库')
  await until(`Boolean(${settings})`)
  await evaluate(`${settings}.click()`)
  await until(`Boolean(document.querySelector('.knowledgeSettings'))`)
}
/**
 * refresh() replaces the whole panel with the loading placeholder in the misses view, so a
 * filter click must wait for the target button to be mounted and re-enabled. The run() busy
 * gate keeps the filter disabled until the disposition write and its follow-up refresh settle.
 */
async function lingerMissSift(status: 'open' | 'resolved' | 'ignored') {
  await until(`(() => {
    const button=document.querySelector('[data-testid="miss-filter-${status}"]');
    return Boolean(button) && !button.disabled;
  })()`)
}
async function addQuestion(question: string) {
  await input(addQuestionEntry, question)
  await evaluate(`document.querySelector('${addQuestionButton}').click()`)
}

async function input(picker2: string, value: string) {
  await evaluate(
    `(()=>{const n=document.querySelector(${JSON.stringify(picker2)});n.value=${JSON.stringify(value)};n.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  )
}
async function screenshot(name: string) {
  await lag(150)
  const image = await win!.webContents.capturePage()
  assert(!image.isEmpty())
  fs.writeFileSync(path.join(output, name), image.toPNG())
}
const deadline = setTimeout(() => {
  console.error('native manager timeout')
  app.exit(1)
}, 120000)
app
  .whenReady()
  .then(async () => {
    await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve))
    const address = model.address()
    assert(address && typeof address !== 'string')
    parent = buildPane({ smoke: true })
    runtime = buildWorkspaceEngine({
      factory: () =>
        buildOnsiteEngine({ dataDir: path.join(root, 'account'), getWindow: () => parent }),
    })
    disposals.push(enlistBusinessIpc(runtime))
    await runtime.start()
    const w = runtime.snapshot().workspaceId
    const command = (
      action: BackendCommand['action'],
      values: Record<string, unknown> = {},
      storeId?: string,
    ) => runtime!.execute({ workspaceId: w, action, values, storeId })
    const a = String(
      (
        await command('add-store', {
          platform: process.argv.includes('--product-package-only') ? 'pdd-web' : 'sim-local',
          storeName: '隔离验收甲店',
        })
      ).data.id,
    )
    const b = String(
      (await command('add-store', { platform: 'sim-local', storeName: '隔离验收乙店' })).data.id,
    )
    await command('select-store', {}, a)
    await command('save-model-settings', {
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'local-knowledge-check',
      apiKey: '',
      testConnection: true,
    })
    let repo = runtime.knowledge().repository
    const thumbnail = repo.addAsset(
      fs.readFileSync(path.resolve('src/UI/images/workbenchPlatformPdd.png')),
      { name: '现有测试图标.png', mimeType: 'image/png' },
    )
    for (let i = 0; i < 8; i++) {
      const canonical = repo.saveCanonical({
        title: `隔离验收商品 ${i + 1} · 可核对来源及SKU`,
        code: `CHECK-${i + 1}`,
      })
      const binding = repo.bindProduct({
        canonicalId: canonical.id,
        storeId: a,
        productId: `product-${i + 1}`,
        title: canonical.title,
      })
      const source = repo.saveSource({
        kind: 'manual',
        storeId: a,
        bindingId: binding.id,
        label: '合成验收资料',
        text: '这是隔离验收商品资料，仅用于测试。材质为棉，支持七天退换。',
        assetIds: [thumbnail.id],
      })
      const draft = repo.saveDraft({
        scope: { kind: 'canonical', canonicalId: canonical.id },
        question: '支持退换吗',
        answer: '支持七天退换。',
        sourceRefs: [{ sourceId: source.id, revision: source.revision }],
      })
      if (i === 0) {
        repo.bindProduct({ canonicalId: canonical.id, storeId: b, productId: 'other-product' })
        repo.publish({
          entryId: draft.id,
          expectedDraftRevision: draft.revision,
          expectedSourceRevisions: { [source.id]: source.revision },
        })
      }
    }
    buildHarvesterRaw(repo).write(a, {
      productId: 'product-1',
      title: '隔离验收商品 1 · 可核对来源及SKU',
      merchantCode: 'CHECK-1',
      description: '合成资料',
      attributes: [],
      images: [],
      skus: [
        {
          skuId: 'red',
          specs: [
            { name: '颜色', value: '红色' },
            { name: '尺码', value: 'L' },
          ],
          merchantCode: 'RED',
          barcode: '',
          price: '19.9',
          stock: 3,
        },
      ],
      sourceUrl: 'https://mms.pinduoduo.com/goods/goods_add/index?goods_id=product-1',
      capturedAt: Date.now() - 7200000,
      detailStatus: 'complete',
      detailNote: '',
    })
    let creations = 0
    let hides = 0
    let guessGate: Promise<void> | undefined
    let merchandiseParticularGate: Promise<void> | undefined
    const manager = buildExpertisePane({
      workspace: () => runtime!.snapshot().workspaceId,
      stores: () => runtime!.snapshot().stores.map((s) => s.id),
      workArea: () => ({ x: 0, y: 0, width: 1440, height: 1000 }),
      create: () => {
        creations++
        win = buildPane({ smoke: true, knowledge: true })
        const native = win
        return {
          isDestroyed: () => native.isDestroyed(),
          setBounds: (bounds) => native.setBounds(bounds),
          show: () => {},
          focus: () => {},
          hide: () => {
            hides++
            native.hide()
          },
          destroy: () => native.destroy(),
          on: (_event, ear) => native.on('close', ear),
          webContents: native.webContents,
        }
      },
      load: async () => {
        await haulPainter(win!, '/knowledge')
      },
    })
    disposals.push(
      enlistExpertiseIpc({
        ipc: {
          handle: (name, handler) => ipcMain.handle(name, handler),
          removeHandler: (name) => ipcMain.removeHandler(name),
        },
        authorize: (event) => requireAppFrame(event as Electron.IpcMainInvokeEvent),
        resolve: () => ({
          workspaceId: runtime!.snapshot().workspaceId,
          async request(input) {
            const request = expertiseAskSchema.parse(input)
            if (
              request.operation === 'pipeline' &&
              ['estimate', 'product-estimate'].includes(request.input.action)
            )
              await guessGate
            if (request.operation === 'query' && request.query.type === 'detail')
              await merchandiseParticularGate
            return runtime!.knowledge().request(request)
          },
        }),
        window: manager,
        restore: (workspaceId, token) => runtime!.restoreKnowledge(workspaceId, token),
        clear: (workspaceId, token, confirmation) =>
          runtime!.clearKnowledge(workspaceId, token, confirmation),
      }),
    )
    await manager.open({ workspaceId: w, storeId: a })
    await until(`document.querySelectorAll('.knowledgeCard').length===8`)
    checks.push('real route/preload/trusted IPC/SQLite cards loaded')
    const merchandiseTagBounds = await evaluate<Array<{ height: number; top: number }>>(`(() => {
      const heading = document.querySelector('[aria-label="复制商品 ID product-1"]')
        ?.closest('.knowledgeCardHeading');
      return Array.from(heading?.querySelectorAll('.cardTag') ?? [], tag => {
        const { height, top } = tag.getBoundingClientRect();
        return { height, top };
      });
    })()`)
    assert.equal(merchandiseTagBounds.length, 3, 'the product card shows price, ID and source')
    assert.ok(
      merchandiseTagBounds.every(
        ({ height, top }) => height === 20 && top === merchandiseTagBounds[0].top,
      ),
      'product price, ID and source tags share the same height and top edge',
    )
    checks.push('product price, ID and source tags aligned at 20 CSS pixels')
    if (process.argv.includes('--product-tags-only')) {
      await screenshot('product-tags.png')
      console.log(JSON.stringify({ checks, productTagBounds: merchandiseTagBounds }))
      return
    }
    if (process.argv.includes('--store-picker-only')) {
      const picker = (await evaluate(`(() => {
        const picker = document.querySelector('.knowledge-store-picker');
        const label = picker.querySelector('.el-select__placeholder');
        const range = document.createRange();
        range.selectNodeContents(label.querySelector('span') ?? label);
        const measure = () => ({
          label: label.textContent.trim(),
          lines: range.getClientRects().length,
          fits: label.scrollWidth <= label.clientWidth && label.scrollHeight <= label.clientHeight,
        });
        const wide = measure();
        picker.style.width = '165px';
        const narrow = measure();
        picker.style.removeProperty('width');
        return { wide, narrow };
      })()`)) as {
        wide: { label: string; lines: number; fits: boolean }
        narrow: { label: string; lines: number; fits: boolean }
      }
      assert.match(picker.wide.label, /隔离验收甲店 \/ /)
      assert.equal(picker.wide.lines, 1, JSON.stringify(picker))
      assert.ok(
        picker.wide.fits && picker.narrow.fits && picker.narrow.lines > 1,
        JSON.stringify(picker),
      )
      assert.equal(picker.wide.label, picker.narrow.label)
      await evaluate(
        "document.querySelector('[data-testid=knowledge-store] .el-select__wrapper').click()",
      )
      await until("Boolean(document.querySelector('.knowledgeStorePopper [role=option]'))")
      checks.push('store and platform fit on one line or wrap fully in narrow space')
      console.log(JSON.stringify({ checks, picker }))
      return
    }

    if (process.argv.includes('--product-package-only')) {
      // 此快速草稿由合成来源及程序校验构造，只验原生界面/桥/发布/请求，不冒充真实模型学习效果。
      const binding = repo
        .listBindings()
        .find((item) => item.storeId === a && item.productId === 'product-1' && !item.skuId)!
      const source = repo
        .listSources({ bindingId: binding.id })
        .find((item) => item.label === '合成验收资料')!
      const content = merchandiseExpertiseBundleSchema.parse({
        schemaVersion: 1,
        title: binding.title,
        coveredSkuIds: ['red'],
        inputs: [
          {
            id: 'material',
            text: '材质为棉',
            kind: 'static',
            skuIds: [],
            evidence: [
              {
                kind: 'source',
                sourceId: source.id,
                revision: source.revision,
                path: [],
                quote: '材质为棉',
                fingerprint: merchandiseExpertiseFingerprint('材质为棉'),
              },
            ],
            anchors: ['棉'],
          },
        ],
        sections: [
          {
            id: 'material',
            title: '材质',
            facts: [{ id: 'cotton', text: '材质为棉', inputFactIds: ['material'] }],
          },
        ],
        coverage: [{ inputFactId: 'material', disposition: 'used', factIds: ['cotton'] }],
      })
      repo.productPacks.saveDraft({
        bindingId: binding.id,
        expectedRevision: 0,
        inputFingerprint: merchandiseExpertiseFingerprint(content.inputs),
        content,
        validation: {
          strategy: 'quick',
          status: 'passed',
          errors: [],
          independentChecks: 0,
          repairs: 0,
          imageRevisits: 0,
          checkedInputFingerprint: merchandiseExpertiseFingerprint(content.inputs),
          checkedContentHash: merchandiseExpertiseFingerprint(content),
        },
      })
      // 商品卡先打开知识详情，进入原始资料后再打开预算面板。
      const beforeUnlockingCardTraining = calls.length
      await evaluate('document.querySelector(\'[data-testid="product-knowledge"]\').click()')
      await until(
        `Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '原始资料')`,
      )
      assert.equal(
        calls.length,
        beforeUnlockingCardTraining,
        '商品卡训练入口只能导航，不能调用模型',
      )
      const beforeUnlockingStudy = calls.length
      await click('原始资料')
      await click('商品综合学习…')
      assert.equal(
        calls.length,
        beforeUnlockingStudy,
        '旧商品资料入口只能打开知识包，不能提交重复学习',
      )
      await until(
        "document.querySelector('[data-testid=\"package-preview\"]')?.textContent.includes('材质为棉')",
      )
      let yieldGuess = () => {}
      guessGate = new Promise<void>((resolve) => {
        yieldGuess = resolve
      })
      try {
        await click('重新训练…')
        await until(
          `Boolean(document.querySelector('progress[aria-label="正在估算学习用量…"]:indeterminate'))`,
        )
      } finally {
        yieldGuess()
      }
      await until(`Boolean(document.querySelector('[aria-label="确认学习预算"]'))`)
      assert.equal(await evaluate(`document.querySelector('.estimateProgress') === null`), true)
      await evaluate(
        `document.querySelector('[aria-label="确认学习预算"] button:last-child').click()`,
      )
      assert.equal(calls.length, beforeUnlockingStudy)
      if (process.argv.includes('--estimate-progress-only')) {
        manager.dispose()
        return
      }
      await screenshot('product-package-draft.png')
      await click('审核整包…')
      assert.equal(repo.productPacks.getState(binding.id).publishedVersionId, null)
      await click('确认人工审核并发布')
      await until(
        "document.querySelector('[data-testid=\"package-effective\"]')?.textContent.includes('材质为棉')",
      )
      assert(repo.productPacks.getState(binding.id).publishedVersionId)
      const published = repo.productPacks.read(binding.id)
      const compactText = repo.productPacks.project(binding.id).compactText
      await screenshot('product-package-published.png')
      const setupModelAsk = calls.length
      const trialBegunAt = performance.now()
      const cpuBefore = process.cpuUsage()
      const trial = await evaluate(
        `window.balongDesktop.knowledge.request(${JSON.stringify({
          workspaceId: w,
          operation: 'trial',
          input: { storeId: a, productId: binding.productId, query: '这款什么材质？' },
        })})`,
      )
      assert.match(JSON.stringify(trial), /隔离模型/)
      const trialElapsedMs = performance.now() - trialBegunAt
      const cpu = process.cpuUsage(cpuBefore)
      const resources = app
        .getAppMetrics()
        .map((item) => ({ type: item.type, cpu: item.cpu, memory: item.memory }))
      assert.equal(
        calls.length - setupModelAsk,
        1,
        '静态试问只能发一次回环模型请求；连接测试另外统计',
      )
      assert(JSON.stringify(calls.at(-1)).includes('材质为棉'))
      assert(
        !JSON.stringify(calls.at(-1)).includes('支持七天退换'),
        '旧商品问答不能重复注入新包路径',
      )
      repo.saveSource({
        id: source.id,
        expectedRevision: source.revision,
        kind: source.kind,
        storeId: source.storeId,
        bindingId: source.bindingId,
        label: source.label,
        locator: source.locator,
        assetIds: source.assetIds,
        text: source.text.replace('材质为棉', '材质为麻'),
      })
      assert.equal(repo.productPacks.project(binding.id).status, 'blocked')
      await click('原始资料')
      await click('商品综合学习…')
      await until(
        "document.querySelector('[data-testid=\"package-effective\"]')?.textContent.includes('不会回退旧商品知识')",
      )
      await screenshot('product-package-invalidated.png')
      const trialModelAsk = calls.length - setupModelAsk
      const studyBefore = calls.length
      const studyBegunAt = performance.now()
      const studyCpuBefore = process.cpuUsage()
      const imageUrl = 'https://img.pddpic.com/isolated-protocol.png'
      const studiedRoot = buildHarvesterRaw(repo).write(
        a,
        {
          productId: 'learning-wire-product',
          title: '合成学习链路商品',
          merchantCode: '',
          description: '合成静态资料，不代表真实商品',
          attributes: [],
          images: [imageUrl],
          skus: [],
          imageGroups: { carousel: [{ url: imageUrl, position: 1 }], detail: [], sku: [] },
          sourceUrl: 'https://mms.pinduoduo.com/goods/goods_detail?goods_id=learning-wire-product',
          capturedAt: Date.now(),
          detailStatus: 'complete',
          detailNote: '',
          shipping: {
            templateName: '已关闭的配送夹具',
            freeRegions: ['北京'],
            paidRules: [],
            excludedRegions: [],
          },
          collectionCoverage: merchandiseHarvestSpanSchema.parse(
            Object.fromEntries(
              ['basic', 'attributes', 'description', 'services', 'shipping'].map((name) => [
                name,
                { status: 'captured', source: 'native+page', reason: '' },
              ]),
            ),
          ),
        },
        [{ url: imageUrl, assetId: thumbnail.id, mimeType: 'image/png' }],
      ).binding
      await runtime.knowledge().request({
        workspaceId: w,
        operation: 'pipeline',
        input: {
          action: 'product-training-sections',
          storeId: a,
          bindingId: studiedRoot.id,
          change: { section: 'services', enabled: true },
        },
      })
      const learningEstimate = (await runtime.knowledge().request({
        workspaceId: w,
        operation: 'pipeline',
        input: {
          action: 'product-estimate',
          storeId: a,
          bindingId: studiedRoot.id,
          mode: 'standard',
          force: false,
          unlimitedCalls: true,
          autoRetry: true,
        },
      })) as MerchandiseStudyGuess
      assert.equal(calls.length, studyBefore, '估算不能调用模型')
      assert.equal(learningEstimate.expectedCalls, 3)
      assert.equal(learningEstimate.unlimitedCalls, true)
      assert.equal(learningEstimate.autoRetry, true)
      assert.equal(typeof learningEstimate.maxCalls, 'number', '不限次数仍保留数字估算')
      const started = (await runtime.knowledge().request({
        workspaceId: w,
        operation: 'pipeline',
        input: {
          action: 'product-start',
          storeId: a,
          bindingId: studiedRoot.id,
          estimateId: learningEstimate.estimateId,
        },
      })) as { jobId: string }
      for (let attempt = 0; attempt < 300; attempt++) {
        const job = repo.getJob(started.jobId)!
        if (['succeeded', 'failed', 'needs-confirmation'].includes(job.status)) break
        await lag(50)
      }
      const studyErrand = repo.getJob(started.jobId)!
      assert.equal(studyErrand.status, 'succeeded', studyErrand.error)
      assert.equal(studyErrand.payload.unlimitedCalls, true)
      assert.equal(studyErrand.progress.total, null, '无限学习不能显示估算硬上限')
      assert.equal(studyErrand.checkpoint.submittedCalls, 3)
      assert.equal(studyErrand.checkpoint.totalRetries, 0)
      assert.equal(calls.length - studyBefore, 3, '标准学习应恰有视觉、融合、独立校验三次请求')
      assert.doesNotMatch(
        JSON.stringify(calls.slice(studyBefore)),
        /已关闭的配送夹具|本店采集配送规则|包邮地区=北京/,
      )
      const inventedBundle = repo.productPacks.read(studiedRoot.id)
      assert(inventedBundle.draft)
      assert.equal(inventedBundle.published, null, '模型成功不能自动发布')
      const repeated = (await runtime.knowledge().request({
        workspaceId: w,
        operation: 'pipeline',
        input: {
          action: 'product-estimate',
          storeId: a,
          bindingId: studiedRoot.id,
          mode: 'standard',
          force: false,
          unlimitedCalls: true,
          autoRetry: true,
        },
      })) as MerchandiseStudyGuess
      assert.equal(repeated.expectedCalls, 0, '同输入应复用三个阶段结果')
      const studyElapsedMs = performance.now() - studyBegunAt
      const studyCpu = process.cpuUsage(studyCpuBefore)
      fs.writeFileSync(
        path.join(output, 'product-package-report.json'),
        JSON.stringify(
          {
            completedAt: new Date().toISOString(),
            fixture: 'synthetic loopback; quick manual publication + standard image/fusion/check',
            checks: [
              'native preload/IPC draft preview',
              'explicit atomic publication',
              'runtime text matches JSON',
              'one static model HTTP request',
              'old product knowledge excluded',
              'source invalidation keeps immutable history',
              'standard image/fusion/independent check: three HTTP requests',
              'standard learning excludes disabled platform shipping evidence',
              'unchanged repeat estimate: zero model requests',
            ],
            published,
            compactText,
            modelRequests: calls.length,
            setupModelRequests: setupModelAsk,
            trialModelRequests: trialModelAsk,
            learningModelRequests: calls.length - studyBefore,
            learningElapsedMs: studyElapsedMs,
            learningCpu: studyCpu,
            learningResources: app
              .getAppMetrics()
              .map((item) => ({ type: item.type, cpu: item.cpu, memory: item.memory })),
            generatedPackage: inventedBundle,
            learningJob: studyErrand,
            repeatedEstimateCalls: repeated.expectedCalls,
            trialElapsedMs,
            timingScope: 'UI触发至回环结果显示，包含轮询；不是远程模型性能',
            cpu,
            resources,
            requests: calls,
            semanticAcceptance: 'not performed; synthetic fixture only',
          },
          null,
          2,
        ),
      )
      manager.dispose()
      return
    }

    if (process.argv.includes('--product-metadata-only')) {
      const c = String(
        (await command('add-store', { platform: 'sim-local', storeName: '隔离验收丙店' })).data.id,
      )
      const single = repo.saveDraft({
        scope: { kind: 'store', storeId: a },
        question: '隔离验收：单店规则',
        answer: '仅甲店。',
      })
      const subset = repo.saveDraft({
        scope: { kind: 'template', storeIds: [a] },
        question: '隔离验收：只选一家店的模板',
        answer: '仅应用到甲店。',
      })
      for (const entry of [single, subset])
        repo.publish({
          entryId: entry.id,
          expectedDraftRevision: entry.revision,
          expectedSourceRevisions: {},
        })

      const setup = buildSetupRuleSet({
        execute: (input) => command(input.action, input.values, input.storeId),
        assertCurrent() {},
      })
      const outletSketch = await setup.load(a)
      await setup.save(a, {
        ...outletSketch,
        origins: ['隔离验收甲店仓库'],
        carriers: ['中通'],
      })

      await evaluate("document.querySelector('[data-testid=general-tab]').click()")
      await until(`[...document.querySelectorAll('[data-testid=setup-answer]')]
        .some((row) => row.innerText.includes('隔离验收甲店仓库'))`)
      assert.equal(
        await evaluate(
          "Number(document.querySelector('[data-testid=general-tab] small').textContent)",
        ),
        Number(await evaluate("document.querySelectorAll('[data-testid=setup-answer]').length")) +
          1,
      )
      const huntEntry = 'input[placeholder="搜索通用问答"]'
      await input(huntEntry, '隔离验收甲店仓库')
      await until("document.querySelectorAll('[data-testid=setup-answer]').length === 1")
      await evaluate("document.querySelector('[data-testid=setup-answer-edit]').click()")
      await until(
        `Boolean(document.querySelector('[aria-label="编辑问答组"] [aria-label="关闭编辑"]'))`,
      )
      await evaluate(`document.querySelector('[aria-label="关闭编辑"]').click()`)
      await input(huntEntry, '')
      assert(!(await evaluate<string>('document.body.innerText')).includes(single.question))
      await until(
        `document.querySelector('.knowledgeContent').innerText.includes(${JSON.stringify(subset.question)})`,
      )
      await click('新建通用问答')
      await until(`Boolean(document.querySelector('${addQuestionEntry}'))`)
      const toggleApplicable = (shopName: string) =>
        evaluate(`[...document.querySelectorAll('.knowledgeEditor fieldset label')]
          .find(label => label.textContent.trim() === ${JSON.stringify(shopName)})
          .querySelector('input').click()`)
      await toggleApplicable('隔离验收乙店')
      await toggleApplicable('隔离验收丙店')
      const question = '隔离验收：通用回答范围'
      await addQuestion(question)
      await input('[data-testid=draft-answer]', '按选中的店铺使用。')
      await click('审核并发布…')
      await until("Boolean(document.querySelector('[aria-label=审核发布]'))")
      const dialog = await evaluate<string>(
        "document.querySelector('[aria-label=审核发布]').innerText",
      )
      assert(dialog.includes('隔离验收甲店'))
      assert(!dialog.includes('隔离验收乙店') && !dialog.includes('隔离验收丙店'))
      await click('明确审核并发布所选条目')
      await until("Boolean(document.querySelector('[aria-label=批量审核结果]'))")
      const [shared] = repo.listEntries({ search: question }).items
      assert.equal(shared?.status, 'approved')
      assert.deepEqual(shared?.approved?.scope, { kind: 'template', storeIds: [a] })
      await evaluate("document.querySelector('[aria-label=批量审核结果] footer button').click()")
      await click('保存并关闭')
      await until(
        "document.querySelector('.knowledgeContent')?.innerText.includes('隔离验收：通用回答范围')",
      )
      assert(await evaluate("Boolean(document.querySelector('[data-testid=setup-answer]'))"))
      const switchGeneralShop = async (id: string) => {
        await evaluate(
          "document.querySelector('[data-testid=knowledge-store] .el-select__wrapper').click()",
        )
        const option = `.knowledgeStoreOption[data-store-id="${id}"]`
        await until(
          `Boolean(document.querySelector(${JSON.stringify(option)})?.getClientRects().length)`,
        )
        await evaluate(`document.querySelector(${JSON.stringify(option)}).click()`)
        await until(
          `document.querySelector('[data-testid=knowledge-store]').dataset.storeId === ${JSON.stringify(id)}`,
        )
      }
      await switchGeneralShop(b)
      await until(`!document.querySelector('[data-testid=setup-answer]') &&
        document.querySelector('.knowledgeContent')?.innerText.includes('暂无通用问答')`)
      assert(
        !repo
          .resolveKnowledge({ storeId: b, query: question })
          .citations.some((row) => row.entryId === shared.id),
      )
      await switchGeneralShop(a)
      const sharedCard = `[...document.querySelectorAll('.knowledgeCard')]
        .find(card => card.innerText.includes(${JSON.stringify(question)}))`
      await until(`Boolean((${sharedCard})?.querySelector('button:enabled'))`)
      await evaluate(`(${sharedCard}).querySelector('button').click()`)
      await until(`Boolean(document.querySelector('${addQuestionEntry}'))`)
      await toggleApplicable('隔离验收乙店')
      await click('审核并发布…')
      await until("Boolean(document.querySelector('[aria-label=审核发布]'))")
      const partialPopup = await evaluate<string>(
        "document.querySelector('[aria-label=审核发布]').innerText",
      )
      assert(partialPopup.includes('隔离验收甲店') && partialPopup.includes('隔离验收乙店'))
      assert(!partialPopup.includes('隔离验收丙店'))
      await click('明确审核并发布所选条目')
      await until("Boolean(document.querySelector('[aria-label=批量审核结果]'))")
      assert.deepEqual(repo.getEntry(shared.id)?.approved?.scope, {
        kind: 'template',
        storeIds: [a, b],
      })
      assert(
        repo
          .resolveKnowledge({ storeId: b, query: question })
          .citations.some((row) => row.entryId === shared.id),
      )
      assert(
        !repo
          .resolveKnowledge({ storeId: c, query: question })
          .citations.some((row) => row.entryId === shared.id),
      )
      await evaluate("document.querySelector('[aria-label=批量审核结果] footer button').click()")
      await click('保存并关闭')

      const waitingReach = repo.saveDraft({
        id: shared.id,
        expectedRevision: repo.getEntry(shared.id)!.revision,
        scope: { kind: 'template', storeIds: [a] },
        question,
        answer: '仅供甲店的待审答案。',
      })
      await switchGeneralShop(b)
      await until(`(${sharedCard})?.innerText.includes('按选中的店铺使用。')`)
      assert(
        !(await evaluate<string>(`(${sharedCard}).innerText`)).includes('仅供甲店的待审答案。'),
      )
      assert.equal(
        repo
          .resolveKnowledge({ storeId: b, query: question })
          .citations.find((row) => row.entryId === shared.id)?.answer,
        '按选中的店铺使用。',
      )
      repo.saveDraft({
        id: shared.id,
        expectedRevision: waitingReach.revision,
        scope: { kind: 'store', storeId: a },
        question,
        answer: '从待审核编辑器改出的单店草稿。',
      })
      await switchGeneralShop(a)
      await until(`(${sharedCard})?.innerText.includes('草稿可在「对话记录 → 待审核」中处理')`)
      assert(!(await evaluate(`Boolean((${sharedCard}).querySelector('button'))`)))

      await command('link-shop-config', { sourceStoreId: a }, b)
      const policies = (await runtime.knowledge().request({
        workspaceId: w,
        operation: 'general-entries',
        kind: 'setup',
        page: { storeId: a },
      })) as { items: import('../src/shared/contracts/expertise').ExpertiseRecord[] }
      const origin = policies.items.find((entry) =>
        entry.approved?.answer.includes('隔离验收甲店仓库'),
      )
      assert(origin)
      await runtime.knowledge().request({
        workspaceId: w,
        operation: 'command',
        command: {
          type: 'edit-setup-answer',
          edit: {
            storeId: a,
            entryId: origin.id,
            expectedRevision: origin.revision,
            question: '隔离验收：从哪个库发货？',
            keywords: ['核对仓库来源'],
            matchEnabled: false,
          },
        },
      })
      const followerBirthplace = () =>
        repo
          .rows<import('../src/shared/contracts/expertise').ExpertiseRecord>('entries')
          .find(
            (entry) =>
              entry.approved?.scope.kind === 'store' &&
              entry.approved.scope.storeId === b &&
              entry.approved.conflictKey === origin.approved?.conflictKey,
          )
      assert.equal(followerBirthplace()?.approved?.question, '隔离验收：从哪个库发货？')
      assert.equal(followerBirthplace()?.approved?.matchEnabled, false)
      assert.deepEqual(followerBirthplace()?.approved?.keywords, ['核对仓库来源'])
      const bothLinked = `[...document.querySelectorAll('[data-testid=setup-answer-stores]')]
        .some(label => label.innerText.includes('来源店铺 隔离验收甲店') &&
          label.innerText.includes('适用店铺 隔离验收甲店、隔离验收乙店') &&
          !label.innerText.includes('隔离验收丙店'))`
      await until(bothLinked)
      await switchGeneralShop(b)
      await until(
        `${bothLinked} && document.querySelector('.knowledgeContent')?.innerText.includes('隔离验收：从哪个库发货？')`,
      )
      await command('unlink-shop-config', { sourceStoreId: a }, b)
      await until(`[...document.querySelectorAll('[data-testid=setup-answer-stores]')]
        .some(label => label.innerText.trim() === '适用店铺 隔离验收乙店')`)
      assert.equal(followerBirthplace()?.approved?.question, '隔离验收：从哪个库发货？')
      await switchGeneralShop(a)
      await until("Boolean(document.querySelector('[data-testid=setup-answer]'))")
      await click('商品 8')
      await until("Boolean(document.querySelector('[data-testid=product-edit]:enabled'))")

      const fixture = JSON.parse(
        fs.readFileSync(
          path.resolve('tests/fixtures/knowledgeIngestion/pddProductMetadata.json'),
          'utf8',
        ),
      ) as {
        expected: import('../src/shared/contracts/platformMerchandise').PlatformMerchandiseExtraInfo
      }
      const collectionCoverage = merchandiseHarvestSpanSchema.parse(
        Object.fromEntries(
          ['basic', 'attributes', 'description', 'services', 'shipping'].map((name) => [
            name,
            { status: 'captured', source: 'native+page', reason: '' },
          ]),
        ),
      )
      const photoUrls = ['main', 'detail', 'a', 'b'].map(
        (name) => `https://fixture.example/${name}.png`,
      )
      buildHarvesterRaw(repo).write(
        a,
        {
          ...fixture.expected,
          productId: 'product-1',
          merchantCode: '',
          images: photoUrls,
          imageGroups: {
            carousel: [{ url: photoUrls[0]!, position: 1 }],
            detail: [{ url: photoUrls[1]!, position: 2 }],
            sku: [
              { url: photoUrls[2]!, position: 1, skuId: 'fixture-a' },
              { url: photoUrls[3]!, position: 2, skuId: 'fixture-b' },
            ],
          },
          skus: ['a', 'b'].map((letter) => ({
            skuId: 'fixture-' + letter,
            specs: [{ name: '款式', value: letter.toUpperCase() + ' 款' }],
            merchantCode: '',
            barcode: '',
            price: '',
            stock: null,
          })),
          capturedAt: Date.now(),
          sourceUrl: 'https://mms.pinduoduo.com/goods/goods_detail?goods_id=product-1',
          detailStatus: 'complete',
          detailNote: '隔离采集夹具',
          collectionCoverage,
        },
        photoUrls.map((url) => ({ url, assetId: thumbnail.id, mimeType: 'image/png' })),
      )
      const merchandiseTie = repo
        .listBindings()
        .find(
          (binding) => binding.storeId === a && binding.productId === 'product-1' && !binding.skuId,
        )!
      repo.saveSource({
        kind: 'manual',
        storeId: a,
        bindingId: merchandiseTie.id,
        label: '历史资料验收',
        text: '历史原始正文',
        removed: true,
      })
      const makePoint = (question: string) =>
        repo.saveDraft({
          scope: { kind: 'binding', bindingId: merchandiseTie.id },
          question,
          answer: '隔离验收回答',
        })
      const oldPoint = makePoint('隔离验收：旧撤回知识点')
      repo.withdraw(oldPoint.id, oldPoint.revision)
      const point = makePoint('隔离验收：待删除知识点')
      repo.publish({
        entryId: point.id,
        expectedDraftRevision: point.revision,
        expectedSourceRevisions: {},
      })
      const assessSku = repo.bindProduct({
        canonicalId: merchandiseTie.canonicalId,
        storeId: a,
        productId: merchandiseTie.productId,
        skuId: 'review-navigation-sku',
      })
      const waitingPoint = repo.saveDraft({
        scope: { kind: 'binding', bindingId: assessSku.id },
        question: '隔离验收：SKU 待审核知识点',
        answer: '仅该 SKU 适用。',
      })
      const otherCanonical = repo.saveCanonical({ title: '隔离验收：另一共享商品' })
      const unrelatedSku = repo.bindProduct({
        canonicalId: otherCanonical.id,
        storeId: a,
        productId: merchandiseTie.productId,
        skuId: 'unrelated-review-sku',
      })
      const unrelatedPoint = repo.saveDraft({
        scope: { kind: 'binding', bindingId: unrelatedSku.id },
        question: '隔离验收：另一共享商品的 SKU 待审核知识点',
        answer: '属于另一共享商品。',
      })
      const card =
        "document.querySelector('[aria-label=\"复制商品 ID product-1\"]')?.closest('.knowledgeCard')"
      const waitingButton = `${card}?.querySelector('[data-testid=knowledge-card-pending]')`
      const editButton = `${card}?.querySelector('[data-testid=product-edit]')`
      await click('商品 8')
      await until(`Boolean(${waitingButton} && !${waitingButton}.disabled)`)
      assert.equal(await evaluate(`${waitingButton}.textContent.trim()`), '待审核')
      await evaluate(`${waitingButton}.click()`)
      await until("document.activeElement?.id === 'product-knowledge-heading'")
      assert(
        await evaluate(`(() => {
          const body = document.querySelector('.knowledgeProductProfileBody')
          const heading = document.activeElement.getBoundingClientRect()
          const viewport = body.getBoundingClientRect()
          return body.scrollTop > 0 && heading.top >= viewport.top && heading.bottom <= viewport.bottom
        })()`),
      )
      assert.equal(repo.getEntry(waitingPoint.id)?.status, 'draft')
      assert(
        !(
          await evaluate<string>("document.querySelector('.productKnowledgeCards').textContent")
        ).includes(unrelatedPoint.question),
      )
      const pointButton = `[...document.querySelectorAll('.pointOpen')].find(button => button.textContent.includes(${JSON.stringify(waitingPoint.question)}))`
      assert.equal(
        await evaluate(
          `${pointButton}.closest('li').querySelector('[data-state=draft]').textContent.trim()`,
        ),
        '待审核',
      )
      assert.match(
        await evaluate<string>(
          "document.querySelector('.productKnowledgeCards [data-state=approved]').textContent",
        ),
        /✓\s*已审核/,
      )
      await evaluate(`${pointButton}.click()`)
      await until(
        `document.querySelector('.knowledgeEntry[aria-pressed=true]')?.textContent.includes(${JSON.stringify(waitingPoint.question)})`,
      )
      assert.equal(
        await evaluate(
          "getComputedStyle(document.querySelector('.knowledgeEntryRows > li + li')).borderTopStyle",
        ),
        'solid',
      )
      await click('审核并发布…')
      await click('明确审核并发布所选条目')
      await until("Boolean(document.querySelector('[aria-label=批量审核结果]'))")
      assert.equal(repo.getEntry(waitingPoint.id)?.status, 'approved')
      assert.equal(repo.getEntry(unrelatedPoint.id)?.status, 'draft')
      await evaluate("document.querySelector('[aria-label=批量审核结果] footer button').click()")
      const assessSketch = '[data-testid="review-draft"]'
      const approvedQuestion = JSON.stringify(waitingPoint.question)
      const approvedRow = `[...document.querySelectorAll('.knowledgeEntry')].find(button => button.textContent.includes(${approvedQuestion}) && button.textContent.includes('已审核'))`
      await until(`Boolean(${approvedRow})`)
      await evaluate(`${approvedRow}.click()`)
      await until(
        `document.querySelector('${firstQuestion}')?.textContent.trim() === ${approvedQuestion}`,
      )
      assert.equal(await evaluate(`Boolean(document.querySelector('${assessSketch}'))`), false)
      assert.equal(
        await evaluate(`['save-draft', 'delete-knowledge-point'].every(id => {
          const button = document.querySelector('[data-testid="' + id + '"]')
          return button?.classList.contains('el-button') &&
            getComputedStyle(button).backgroundColor === 'rgb(255, 255, 255)'
        })`),
        true,
      )
      const originalAnswer = repo.getEntry(waitingPoint.id)!.approved!.answer
      const sketchAnswer = '[data-testid=draft-answer]'
      const answerSuggestion = '[data-testid=draft-answer-suggestion]'
      await click('AI 润色回复')
      await until(`document.querySelector('${answerSuggestion}')?.textContent.includes('您好')`)
      assert.equal(
        await evaluate(`document.querySelector('${sketchAnswer}').value`),
        originalAnswer,
      )
      assert.equal(repo.getEntry(waitingPoint.id)?.draft.answer, originalAnswer)
      await screenshot('product-answer-suggestion.png')
      await click('使用此回复')
      await click('保存草稿')
      assert.equal(repo.getEntry(waitingPoint.id)?.draft.answer, '您好，' + originalAnswer)
      assert.equal(repo.getEntry(waitingPoint.id)?.approved?.answer, originalAnswer)
      await input(sketchAnswer, '')
      await click('AI 生成回复')
      await until(
        `document.querySelector('${answerSuggestion}')?.textContent.includes('核实是否适用')`,
      )
      assert.equal(await evaluate(`document.querySelector('${sketchAnswer}').value`), '')
      await input(sketchAnswer, originalAnswer + ' 补充说明。')
      await until(`!document.querySelector('${answerSuggestion}')`)
      await until(`Boolean(document.querySelector('${assessSketch}'))`)
      await click('保存草稿')
      assert.equal(repo.getEntry(waitingPoint.id)?.status, 'draft')
      assert.equal(repo.getEntry(waitingPoint.id)?.approved?.answer, originalAnswer)
      await input('[data-testid=draft-answer]', originalAnswer)
      const manualQuestion = '这款型号能用吗？'
      const acceptedQuestion = '这个规格也适用吗？'
      const candidates = '.knowledgeQuestionCandidates input[type=checkbox]'
      const addSuggestions = '[data-testid=add-question-variants]'
      const callsBeforeQuestions = calls.length
      await addQuestion(manualQuestion)
      await click('AI 生成相似问法')
      await until(`document.querySelectorAll('${candidates}').length === 2`)
      assert.equal(calls.length - callsBeforeQuestions, 1)
      assert.equal(await evaluate(`document.querySelector('${addSuggestions}').disabled`), true)
      assert.equal(await evaluate(`document.querySelectorAll('${candidates}:checked').length`), 0)
      assert.deepEqual(repo.getEntry(waitingPoint.id)?.approved?.keywords, [])
      await evaluate(`document.querySelector('${candidates}').click()`)
      await click('加入草稿')
      await evaluate(`(() => {
        const rows = document.querySelectorAll('.questionList li')
        const dataTransfer = new DataTransfer()
        for (const [element, type] of [
          [rows[1].querySelector('.questionGrip'), 'dragstart'],
          [rows[0], 'dragover'],
          [rows[0], 'drop'],
        ]) element.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))
      })()`)
      await until(`
        document.querySelector('${firstQuestion}')?.textContent.trim() === ${JSON.stringify(manualQuestion)} &&
        document.querySelector('.knowledgeEntry[aria-pressed=true] b')?.textContent.trim() === ${JSON.stringify(manualQuestion)}
      `)
      await screenshot('product-question-order.png')
      const originalQuestion = waitingPoint.question
      await click('保存草稿')
      assert.equal(repo.getEntry(waitingPoint.id)?.draft.question, manualQuestion)
      assert.equal(repo.getEntry(waitingPoint.id)?.approved?.question, originalQuestion)
      assert.deepEqual(repo.getEntry(waitingPoint.id)?.draft.keywords, [
        originalQuestion,
        acceptedQuestion,
      ])
      assert.deepEqual(repo.getEntry(waitingPoint.id)?.approved?.keywords, [])
      await click('审核并发布…')
      const assessVariants = await evaluate<string>(
        "document.querySelector('[aria-label=审核发布] .knowledge-review-variants').textContent",
      )
      assert(assessVariants.includes(originalQuestion) && assessVariants.includes(acceptedQuestion))
      assert(!assessVariants.includes('本款规格也能用吗？'))
      await click('明确审核并发布所选条目')
      await until("Boolean(document.querySelector('[aria-label=批量审核结果]'))")
      assert.equal(repo.getEntry(waitingPoint.id)?.approved?.question, manualQuestion)
      assert.deepEqual(repo.getEntry(waitingPoint.id)?.approved?.keywords, [
        originalQuestion,
        acceptedQuestion,
      ])
      await evaluate("document.querySelector('[aria-label=批量审核结果] footer button').click()")
      await until(
        `[...document.querySelectorAll('button:enabled')].some(button => button.textContent.trim() === '保存并关闭')`,
      )
      await click('保存并关闭')
      await until(`Boolean(${editButton} && !${waitingButton})`)
      await click('商品 8')
      await until("Boolean(document.querySelector('[data-testid=product-edit]:enabled'))")
      await evaluate("document.querySelector('[data-testid=product-edit]:enabled').click()")
      const eraseButton = '[aria-label="删除知识点：隔离验收：待删除知识点"]'
      await until(`Boolean(document.querySelector(${JSON.stringify(eraseButton)}))`)
      assert(
        !(
          await evaluate<string>("document.querySelector('.productKnowledgeCards').innerText")
        ).includes(oldPoint.question),
      )
      const otherPoint = makePoint('隔离验收：保留另一条知识点')
      await click('知识问答')
      await until("Boolean(document.querySelector('.knowledgeReviewGrid'))")
      const editorErase = '[data-testid="delete-knowledge-point"]'
      assert.equal(await evaluate(`Boolean(document.querySelector('${editorErase}'))`), false)
      assert.equal(
        await evaluate(
          "document.querySelector('.knowledgeReviewGrid').textContent.includes('对照原始资料')",
        ),
        false,
      )
      await evaluate(
        `[...document.querySelectorAll('.knowledgeEntry')].find(button => button.textContent.includes(${JSON.stringify(point.question)})).click()`,
      )
      await until(
        `document.querySelector('${firstQuestion}')?.textContent.trim() === ${JSON.stringify(point.question)}`,
      )
      assert.equal(
        await evaluate(
          `document.querySelector('${editorErase}')?.previousElementSibling?.textContent.trim()`,
        ),
        '保存草稿',
      )
      assert.equal(
        await evaluate("Boolean(document.querySelector('.knowledgeEntry[aria-pressed=true]'))"),
        true,
      )
      await screenshot('product-knowledge-qa.png')
      await evaluate(`document.querySelector('${editorErase}').click()`)
      await until("Boolean(document.querySelector('[aria-label=删除知识点]'))")
      await click('确认删除')
      await until(`!document.querySelector('${editorErase}')`)
      assert.equal(repo.getEntry(point.id), null)
      assert.ok(repo.getEntry(otherPoint.id))
      assert.equal(repo.getBinding(merchandiseTie.id)?.active, true)
      await screenshot('product-knowledge-deleted.png')
      const callsBeforePreview = calls.length
      await click('发送上下文')
      const textarea = '.knowledgeReplyContext textarea[readonly]'
      await until(
        `Boolean(document.querySelector('${textarea}')?.value.includes('商品客服知识库'))`,
      )
      const skimPreview = () => evaluate<string>(`document.querySelector('${textarea}').value`)
      const fullPreview = await skimPreview()
      const services = /serviceCommitments|24小时发货及揽收|7天无理由退货/
      const shipping = /"shipping"|新疆西藏收费默认模板|运费规则/
      assert.doesNotMatch(fullPreview, services)
      assert.doesNotMatch(fullPreview, shipping)
      const answerRaw = () => [
        merchandiseParticularOutcome(
          repo,
          a,
          { product_code: merchandiseTie.productId, status: 'found', evidence: [] },
          6000,
        ).content,
        merchandiseRawOutcome(repo, a, merchandiseTie.productId, {
          storeLabel: '甲店',
          tokenBudget: 6000,
        }).content,
      ]
      for (const content of answerRaw()) {
        assert.doesNotMatch(content, services)
        assert.doesNotMatch(content, shipping)
      }
      assert.equal(
        await evaluate("document.querySelectorAll('.knowledgeReplyContext textarea').length"),
        1,
        '发送上下文只显示一个文本框',
      )
      await until(
        `(() => {
          const section = document.querySelector('.knowledgeSendAttachments');
          return section?.querySelectorAll('.knowledgeReferenceImages li').length === 1
            && section.textContent.includes('详情页第 2 张')
            && section.textContent.includes('SKU fixture-a')
            && section.textContent.includes('SKU fixture-b')
            && !section.textContent.includes('买家照片')
            && !section.textContent.includes('主图');
        })()`,
      )
      assert.equal(calls.length, callsBeforePreview, '查看上下文不会提交模型请求')
      const serviceOrigin = repo
        .listSources({ storeId: a, bindingId: merchandiseTie.id })
        .find((item) => !item.removed && item.label === '平台服务与配送资料')
      assert.ok(serviceOrigin)
      const guessForServiceOrigin = async () =>
        (await runtime!.knowledge().request({
          workspaceId: runtime!.snapshot().workspaceId,
          operation: 'pipeline',
          input: {
            action: 'estimate',
            storeId: a,
            bindingIds: [merchandiseTie.id],
            sourceIds: [serviceOrigin.id],
          },
        })) as { estimateId: string }
      const switchFor = (label: string) => `.metadata-send-switch [aria-label="${label}发送给 AI"]`
      const lingerSwitch = async (label: string, enabled: boolean) => {
        const picker2 = JSON.stringify(switchFor(label))
        await until(`(() => {
          const toggle = document.querySelector(${picker2})
          return toggle && !toggle.disabled && toggle.checked === ${enabled}
        })()`)
      }
      const clickSwitch = (label: string) =>
        evaluate(`document.querySelector(${JSON.stringify(switchFor(label))}).click()`)
      await click('原始资料')
      await lingerSwitch('服务与承诺', false)
      await lingerSwitch('配送规则', false)
      for (const label of ['服务与承诺', '配送规则']) {
        const title = await evaluate<string>(
          `document.querySelector(${JSON.stringify(switchFor(label))}).closest('.metadata-send-switch').title`,
        )
        assert.match(title, /所有店铺和商品.*默认关闭/)
      }
      await clickSwitch('配送规则')
      await lingerSwitch('配送规则', true)
      await clickSwitch('服务与承诺')
      await lingerSwitch('服务与承诺', true)
      const beforeDisable = await guessForServiceOrigin()
      await clickSwitch('服务与承诺')
      await lingerSwitch('服务与承诺', false)
      await lingerSwitch('配送规则', true)
      assert.match(
        await evaluate<string>("document.querySelector('.productRawMetadata').innerText"),
        services,
        '关闭发送后原始服务资料仍展示',
      )
      await click('发送上下文')
      await until(`Boolean(document.querySelector('${textarea}')?.value)`)
      const servicesDeactivated = await skimPreview()
      assert.doesNotMatch(servicesDeactivated, services)
      assert.match(servicesDeactivated, shipping)
      for (const content of answerRaw()) {
        assert.doesNotMatch(content, services)
        assert.match(content, shipping)
      }

      await click('原始资料')
      await lingerSwitch('服务与承诺', false)
      await clickSwitch('服务与承诺')
      await lingerSwitch('服务与承诺', true)
      await clickSwitch('配送规则')
      await lingerSwitch('配送规则', false)
      await screenshot('product-send-sections.png')
      await click('发送上下文')
      await until(`Boolean(document.querySelector('${textarea}')?.value)`)
      const preview = await skimPreview()
      assert.match(preview, services)
      assert.doesNotMatch(preview, shipping)
      for (const content of answerRaw()) {
        assert.match(content, services)
        assert.doesNotMatch(content, shipping)
      }
      assert.deepEqual(
        await runtime!.knowledge().request({
          workspaceId: runtime!.snapshot().workspaceId,
          operation: 'pipeline',
          input: { action: 'product-training-sections', storeId: b },
        }),
        { services: true, shipping: false },
      )
      assert.equal(calls.length, callsBeforePreview, '只读预览和修改发送设置不调用模型')
      await assert.rejects(
        runtime!.knowledge().request({
          workspaceId: runtime!.snapshot().workspaceId,
          operation: 'pipeline',
          input: {
            action: 'start',
            kind: 'learn',
            storeId: a,
            bindingIds: [merchandiseTie.id],
            sourceIds: [serviceOrigin.id],
            estimateId: beforeDisable.estimateId,
          },
        }),
        /发送设置已变化/,
      )
      const siftedGuess = await guessForServiceOrigin()
      const frozenCommonEntry = repo.getMetadata(`learning-estimate:${siftedGuess.estimateId}`)
      assert.ok(frozenCommonEntry)
      assert.match(frozenCommonEntry, services)
      assert.doesNotMatch(frozenCommonEntry, /新疆西藏收费默认模板|付费规则：/)
      await screenshot('product-send-context.png')
      await assert.rejects(
        runtime!.knowledge().request({
          workspaceId: runtime!.snapshot().workspaceId,
          operation: 'pipeline',
          input: { action: 'product-training-sections', storeId: b, bindingId: merchandiseTie.id },
        }),
        /店铺/,
      )
      const trainingOutcome = await runtime!.knowledge().request({
        workspaceId: runtime!.snapshot().workspaceId,
        operation: 'pipeline',
        input: { action: 'train-product-knowledge', storeId: a, bindingId: merchandiseTie.id },
      })
      assert.ok(trainingOutcome)
      assert.equal(calls.length, callsBeforePreview + 1)
      assert.equal(
        (calls.at(-1) as { messages?: { role: string; content: string }[] }).messages?.find(
          (message) => message.role === 'user',
        )?.content,
        preview,
        '预览文本与实际提交给回环模型的整件商品整理输入一致',
      )

      await until(
        "Boolean([...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='原始资料'))",
      )
      await click('原始资料')
      await until("Boolean(document.querySelector('.platformLearningHeading button'))")
      await until(
        "document.querySelector('.productTrainingContext button')?.textContent.includes('展开已有训练稿')",
      )
      assert.equal(
        await evaluate(
          "document.querySelector('.platformLearningHeading button').textContent.trim()",
        ),
        '详情页资料快速训练',
      )
      assert.equal(
        await evaluate("document.querySelector('.platformLearningHeading button').disabled"),
        true,
      )
      assert.equal(
        await evaluate(
          "document.querySelector('.knowledgeSources').textContent.includes('商品知识库 JSON')",
        ),
        false,
      )

      await until("Boolean(document.querySelector('.productRawMetadata'))")
      assert.equal(
        await evaluate(
          "document.querySelector('.knowledgeSources').textContent.includes('对照原始资料')",
        ),
        true,
      )
      const content = await evaluate<string>(
        "document.querySelector('.productRawMetadata').innerText",
      )
      for (const expected of [
        '商品属性',
        '开锁方式',
        '感应锁、IC卡锁、感应卡、指纹锁、密码锁',
        '服务与承诺',
        '新疆西藏收费默认模板',
        '1件内28.00元，每增加1件，加25.00元',
        '香港、澳门、台湾',
      ])
        assert(content.includes(expected), expected)
      assert(!content.includes('库存'))
      assert.equal(
        await evaluate(
          "[...document.querySelectorAll('.knowledgeSources pre')].every(node => node.closest('details')?.open === false)",
        ),
        true,
        '原料 JSON 应默认折叠',
      )
      assert.equal(
        await evaluate(
          "[...document.querySelectorAll('.knowledgeSourceGroup')].filter(node => node.dataset.sourceGroup !== 'current').every(node => !node.open)",
        ),
        true,
        '其他来源组应默认折叠',
      )
      assert.equal(
        await evaluate("Boolean(document.querySelector('[data-source-group=history]'))"),
        false,
      )
      assert(
        !(
          await evaluate<string>("document.querySelector('.knowledgeSources').textContent")
        ).includes('历史资料验收'),
      )
      assert(
        !(await evaluate<string>("document.querySelector('.knowledgeSources').innerText")).includes(
          '版本历史',
        ),
      )
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
      assert(
        await evaluate(
          "[...document.querySelectorAll('.knowledgeSources button')].every(button => !button.textContent.includes('导出'))",
        ),
      )
      // 原生离屏绘制避免隐藏窗口截图仍停留在上一帧；不抢用户焦点或遮挡桌面。
      win!.setPosition(-16000, -16000)
      win!.showInactive()
      await lag(350)
      assert(
        await evaluate(
          "(()=>{const r=document.querySelector('.knowledgeWorkspace').getBoundingClientRect();return r.width>0&&r.height>0&&r.top<innerHeight})()",
        ),
      )
      await screenshot('product-metadata.png')
      await evaluate(
        "[...document.querySelectorAll('.productRawMetadata h4')].find(n=>n.textContent.includes('配送规则')).scrollIntoView({block:'center'})",
      )
      await screenshot('product-metadata-shipping.png')
      win!.setContentSize(820, 850)
      await until('innerWidth <= 830')
      assert(
        await evaluate(
          `(() => {
            const layout = document.querySelector('.metadataLayout')
            const panel = document.querySelector('.knowledgeSources')
            return getComputedStyle(layout).gridTemplateColumns.trim().split(/\\s+/).length === 1 &&
              panel.scrollWidth <= panel.clientWidth + 1
          })()`,
        ),
        '窄窗口的原始资料应使用单列且没有横向滚动',
      )
      await screenshot('product-metadata-narrow.png')
      fs.writeFileSync(
        path.join(output, 'product-metadata-report.json'),
        JSON.stringify(
          {
            passed: true,
            isolated: true,
            paidModelCalls: 0,
            checks: [
              '通用问答从单店改为部分店铺，共用审核名单与实际回复范围一致',
              '模板缩小范围待审核时，移出店铺继续显示并使用审核版；通用列表不会直接发布旧单店草稿',
              '复用店显示来源和全部适用店铺，修改来源同步问法与匹配开关，取消复用保留副本',
              '真实IPC读取完整商品文字原料',
              '属性与服务承诺分组展示',
              '完整收费原文及地区',
              '不展示库存',
              '其他来源分组折叠，原始 JSON 默认隐藏',
              '仅显示当前商品与其他有效来源，文件留存使用知识库备份',
              '已撤回知识点不显示；确认删除后从数据库和当前商品卡片移除',
              '发送上下文只显示只读文本，打开不访问模型，文本与回环模型收到的整理输入一致',
              '服务和配送开关默认关闭，悬停说明全局范围，切换跨店生效，关闭后整理与接待工具均省略对应原始资料',
              '普通学习按开关冻结原始材料，旧估算不能提交关闭的资料',
              '整件训练稿可在原始资料中展开',
              'SKU 待审核入口定位知识点且不发布；问答列表有分隔线，显式发布后商品入口隐藏',
              '手动添加和勾选的 AI 问法只进入草稿，审核确认显示问法，发布后随知识点生效',
              '无页面横向溢出',
              '窄窗口单列且原始资料无横向滚动',
            ],
          },
          null,
          2,
        ),
      )
      manager.dispose()
      return
    }

    if (process.argv.includes('--collection-diagnostics-only')) {
      const job = repo.createJob({ kind: 'collect', storeId: a, payload: {} })
      repo.updateJob(job.id, {
        expectedRevision: job.revision,
        status: 'paused',
        progress: { completed: 0, total: 10 },
        error: '读取详情入口失败：商品原生蓝色标题未唯一核对',
        checkpoint: {
          diagnostics: [
            {
              at: Date.now(),
              step: '打开商品详情',
              status: 'info',
              path: '/goods/goods_list',
              message: '标题没有 href；监听原生蓝色标题点击产生的详情链接',
            },
            {
              at: Date.now(),
              step: '读取详情入口',
              status: 'failed',
              path: '/goods/goods_list',
              message: 'Error: 商品原生蓝色标题未唯一核对',
            },
          ],
        },
      })
      await click('商品 8')
      await until("Boolean(document.querySelector('.collectionDiagnostics'))")
      await evaluate("document.querySelector('.collectionDiagnostics').open=true")
      assert(
        await evaluate(
          "document.querySelector('.collectionDiagnostics').textContent.includes('读取详情入口 · 失败')",
        ),
      )
      assert(
        await evaluate(
          "document.querySelector('.collectionDiagnostics').textContent.includes('标题没有 href')",
        ),
      )
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
      // 真正的 Electron 页面异常必须能跨进程带回原始原因，而非笼统 Script failed。
      await assert.rejects(
        executePddSheetScript(
          win!.webContents,
          '读取详情入口',
          "(()=>{throw Error('商品原生蓝色标题未唯一核对')})()",
        ),
        /读取详情入口失败：Error: 商品原生蓝色标题未唯一核对/,
      )
      await screenshot('collection-diagnostics.png')
      fs.writeFileSync(
        path.join(output, 'collection-diagnostics-report.json'),
        JSON.stringify(
          {
            passed: true,
            isolated: true,
            loopbackModelCalls: calls.length,
            paidModelCalls: 0,
            checks: [
              '任务诊断通过真实 IPC 展示',
              '展开显示步骤和实际错误',
              'Electron 脚本异常保留原始原因',
              '无页面横向溢出',
            ],
          },
          null,
          2,
        ),
      )
      manager.dispose()
      return
    }

    if (process.argv.includes('--batch-learning-only')) {
      const modelCallsBefore = calls.length
      await until(`Boolean(document.querySelector('.knowledgeCard > input[type="checkbox"]'))`)
      const emptySelection =
        "(document.querySelector('.knowledgeSelection')?.getClientRects().length ?? 0) === 0"
      assert(
        await evaluate(
          `!document.querySelector('[aria-label="返回工作台"], .knowledge-batch-toggle')`,
        ),
      )
      await until(emptySelection)
      await evaluate(`document.querySelector('.knowledgeCard > input[type="checkbox"]').click()`)
      await until(
        `document.querySelector('.knowledgeSelection')?.innerText.includes('已选 1 项') === true`,
      )
      await click('全选当前筛选 8 项')
      await until(`document.querySelector('.knowledgeSelection').innerText.includes('已选 8 项')`)
      let yieldParticular = () => {}
      let yieldGuess = () => {}
      merchandiseParticularGate = new Promise<void>((resolve) => {
        yieldParticular = resolve
      })
      guessGate = new Promise<void>((resolve) => {
        yieldGuess = resolve
      })
      try {
        await click('学习选中的 8 件商品')
        await until(
          `Boolean(document.querySelector('.estimateProgress progress[value="0"][max="8"]'))`,
        )
        yieldParticular()
        await until(
          `Boolean(document.querySelector('progress[aria-label="正在估算 8 件商品的学习用量…"]:indeterminate'))`,
        )
      } finally {
        yieldParticular()
        yieldGuess()
      }
      await until(`document.body.innerText.includes('确认开始学习')`)
      assert.equal(await evaluate(`document.querySelector('.estimateProgress') === null`), true)
      await screenshot('batch-learning-preview.png')
      await click('取消')
      await click('全不选')
      await until(emptySelection)
      await screenshot('batch-learning-toolbar.png')
      assert.equal(calls.length, modelCallsBefore)
      checks.push(
        'selection shows batch actions; select all 8, preview, cancel and clear hide the batch actions; no model call',
      )
      fs.writeFileSync(
        path.join(output, 'batch-learning-report.json'),
        JSON.stringify({ checks, modelRequests: calls.length - modelCallsBefore }, null, 2),
      )
      manager.dispose()
      return
    }

    if (process.argv.includes('--review-bulk-delete-only')) {
      const drafts = ['甲', '乙', '丙'].map((tag) =>
        repo.saveDraft({
          scope: { kind: 'store', storeId: a },
          question: `隔离验收：批量删除草稿${tag}`,
          answer: '隔离验收批量删除回答',
        }),
      )
      const kept = repo.saveDraft({
        scope: { kind: 'store', storeId: a },
        question: '隔离验收：保留草稿',
        answer: '不在勾选范围内',
      })
      // 基础设置问答只由店铺设置维护：队列里能勾选，但批量删除必须跳过。
      const setupDraft = repo.saveDraft({
        scope: { kind: 'store', storeId: a },
        question: '隔离验收：基础设置草稿',
        answer: '随店铺设置维护',
        origin: 'setup',
      })
      const entryCount = () => repo.rows<{ id: string }>('entries').length
      const before = entryCount()
      const bulkDeleteButton = `[...document.querySelectorAll('.knowledgeSelection button')].find(n => n.textContent.trim() === '删除所选草稿')`
      const cardCount = `document.querySelectorAll('.knowledgeContent .knowledgeCard').length`
      await click('对话记录')
      await until(`Boolean(document.querySelector('[data-testid="quality-review-tab"]:enabled'))`)
      await evaluate(`document.querySelector('[data-testid="quality-review-tab"]').click()`)
      await until(
        `[...document.querySelectorAll('.knowledgeContent .knowledgeCard')].filter(card => card.textContent.includes('隔离验收：批量删除草稿')).length === 3 &&
          document.body.innerText.includes('隔离验收：保留草稿')`,
      )
      console.log(
        JSON.stringify({
          reviewCards: await evaluate<number>(cardCount),
          entries: entryCount(),
        }),
      )
      // 未勾选时不出现批量删除入口，避免误删整页草稿。
      assert.equal(await evaluate(`Boolean(${bulkDeleteButton})`), false)
      const checkCard = (question: string) =>
        `(()=>{const card=[...document.querySelectorAll('.knowledgeContent .knowledgeCard')].find(c=>c.textContent.includes(${JSON.stringify(question)}));if(!card)throw Error('missing card');card.querySelector('input[type=checkbox]').click();return true})()`
      for (const draft of drafts) await evaluate(checkCard(draft.question))
      await until(`document.querySelector('.knowledgeSelection')?.innerText.includes('已选 3 项')`)
      assert.equal(
        await evaluate(`Boolean(${bulkDeleteButton} && !${bulkDeleteButton}.disabled)`),
        true,
      )
      await screenshot('review-bulk-delete-selection.png')
      await click('删除所选草稿')
      await until(`Boolean(document.querySelector('[aria-label="删除所选待审核草稿"]'))`)
      await screenshot('review-bulk-delete-confirm.png')
      await click('确认删除所选草稿')
      for (let i = 0; i < 120 && drafts.some((draft) => repo.getEntry(draft.id)); i++) await lag(50)
      const remaining = drafts.filter((draft) => repo.getEntry(draft.id))
      if (remaining.length)
        console.log(
          JSON.stringify({
            remaining: remaining.map((draft) => draft.question),
            banner: await evaluate<string>(
              `Array.from(document.querySelectorAll('[role="alert"], .knowledgeAlert, .knowledgeNotice')).map(n => n.innerText.trim()).join(' | ')`,
            ),
            body: (await evaluate<string>('document.body.innerText')).slice(0, 800),
          }),
        )
      assert.equal(remaining.length, 0)
      // 未勾选条目必须保留；基础设置问答不在待审核队列，也不得被批量删除影响。
      assert.equal(repo.getEntry(kept.id)?.status, 'draft')
      assert.equal(repo.getEntry(setupDraft.id)?.status, 'draft')
      assert.equal(entryCount(), before - 3)
      await until(
        `!document.querySelector('[aria-label="删除所选待审核草稿"]') &&
          document.body.innerText.includes('已删除 3 条待审核草稿') &&
          [...document.querySelectorAll('.knowledgeContent .knowledgeCard')].every(card => !card.textContent.includes('隔离验收：批量删除草稿'))`,
      )
      assert.equal(
        await evaluate(
          `document.querySelector('.knowledgeSelection')?.innerText.includes('已选 0 项') ?? true`,
        ),
        true,
      )
      await screenshot('review-bulk-delete-done.png')
      checks.push(
        'review queue bulk delete: selection gate, confirm dialog, per-entry delete removes only checked drafts and keeps the rest',
      )
      fs.writeFileSync(
        path.join(output, 'review-bulk-delete-report.json'),
        JSON.stringify(
          {
            checkedAt: new Date().toISOString(),
            checks,
            modelRequests: calls.length,
            visibleWindows: false,
          },
          null,
          2,
        ),
      )
      manager.dispose()
      return
    }

    if (process.argv.includes('--misses-only')) {
      const miss = repo.recordMiss({ storeId: a, question: '隔离验收：售后如何处理？' })
      const ignored = repo.recordMiss({ storeId: a, question: '隔离验收：已忽略的问题' })
      repo.updateMiss(ignored.id, 'ignored')
      repo.recordMiss({ storeId: b, question: '乙店问题不得出现在甲店' })
      repo.saveDraft({
        scope: { kind: 'store', storeId: a },
        question: '甲店待审核问答',
        answer: '隔离验收草稿',
      })
      repo.saveDraft({
        scope: { kind: 'store', storeId: b },
        question: '乙店待审核问答',
        answer: '隔离验收草稿',
      })
      assert.equal(
        await evaluate(`Boolean(document.querySelector('[data-testid="quality-review-tab"]'))`),
        false,
      )
      await click('对话记录')
      await until(`Boolean(document.querySelector('.qcWorkspace'))`)
      assert.equal(
        await evaluate(`Boolean(document.querySelector('[data-testid="products-tab"]'))`),
        false,
      )
      await screenshot('questions-conversation-quality.png')
      await until(`Boolean(document.querySelector('[data-testid="quality-review-tab"]:enabled'))`)
      await evaluate(`document.querySelector('[data-testid="quality-review-tab"]').click()`)
      await until(
        `Array.from(document.querySelectorAll('.knowledgeContent .knowledgeCard')).some(card => card.textContent.includes('甲店待审核问答'))`,
      )
      assert(!(await evaluate<string>('document.body.innerText')).includes('乙店待审核问答'))
      await until(`Boolean(document.querySelector('[data-testid="quality-misses-tab"]:enabled'))`)
      await evaluate(`document.querySelector('[data-testid="quality-misses-tab"]').click()`)
      await until(`document.body.innerText.includes('隔离验收：售后如何处理？')`)
      assert(
        !(await evaluate<string>('document.body.innerText')).includes('乙店问题不得出现在甲店'),
      )
      await click('标记解决')
      await until(
        `!document.querySelector('.knowledgeCard') && document.body.innerText.includes('已解决')`,
      )
      assert.equal(
        repo.listMisses({ storeId: a }).items.find((item) => item.id === miss.id)?.status,
        'resolved',
      )
      await screenshot('miss-resolved-feedback.png')
      await lingerMissSift('resolved')
      await click('已解决')
      await until(
        `document.querySelector('.knowledgeCard')?.textContent.includes('隔离验收：售后如何处理？')`,
      )
      assert((await evaluate<string>('document.body.innerText')).includes('已解决'))
      await screenshot('miss-resolved-history.png')
      await click('重新打开')
      await until(`!document.querySelector('.knowledgeCard')`)
      assert.equal(
        repo.listMisses({ storeId: a }).items.find((item) => item.id === miss.id)?.status,
        'open',
      )
      await lingerMissSift('open')
      await click('待处理')
      await until(
        `document.querySelector('.knowledgeCard')?.textContent.includes('隔离验收：售后如何处理？')`,
      )
      await click('忽略')
      await until(`!document.querySelector('.knowledgeCard')`)
      await lingerMissSift('ignored')
      await click('已忽略')
      await until(`document.querySelectorAll('.knowledgeCard').length === 2`)
      await screenshot('miss-ignored-history.png')
      const unanswered = repo.recordMiss({ storeId: a, question: '隔离验收：如何开售后单？' })
      await click('待处理')
      await until(
        `document.querySelector('.knowledgeCard')?.textContent.includes('隔离验收：如何开售后单？')`,
      )
      await click('补充答案')
      await until(`Boolean(document.querySelector('[data-testid="draft-answer"]'))`)
      await input('[data-testid="draft-answer"]', '测试答案：在订单详情提交售后申请。')
      await click('保存草稿')
      await until(`document.body.innerText.includes('草稿已自动保存')`)
      const draft = repo.listEntries({ storeId: a, search: unanswered.question }).items[0]
      assert(draft)
      assert.equal(draft.approved, null)
      assert.equal(repo.getMiss(unanswered.id)?.status, 'open')
      await click('审核并发布…')
      await until(`Boolean(document.querySelector('[aria-label="审核发布"]'))`)
      await click('明确审核并发布所选条目')
      for (let i = 0; i < 100 && repo.getMiss(unanswered.id)?.status === 'open'; i++) await lag(40)
      assert.equal(repo.getMiss(unanswered.id)?.status, 'resolved')
      assert.equal(repo.getEntry(draft.id)?.status, 'approved')
      await until(`Boolean(document.querySelector('[data-testid="quality-misses-tab"]:enabled'))`)
      await click('知识库')
      await until(
        `Boolean(document.querySelector('[data-testid="products-tab"].active')) && !document.querySelector('[data-testid="quality-review-tab"]')`,
      )
      checks.push('question tabs share the store, and native draft review resolves its linked gap')
      checks.push(
        'native miss resolution persists through real IPC, gives feedback, removes open record, exposes resolved/ignored history, and reopens without leaking another shop',
      )
      fs.writeFileSync(
        path.join(output, 'misses-report.json'),
        JSON.stringify(
          {
            checkedAt: new Date().toISOString(),
            checks,
            modelRequests: calls.length,
            visibleWindows: false,
          },
          null,
          2,
        ),
      )
      manager.dispose()
      return
    }

    if (process.argv.includes('--inline-progress-only')) {
      const binding = repo
        .listBindings()
        .find((item) => item.storeId === a && item.productId === 'product-1' && !item.skuId)!
      let job = repo.createJob({ kind: 'learn', storeId: a, payload: { bindingIds: [binding.id] } })
      job = repo.updateJob(job.id, {
        expectedRevision: job.revision,
        status: 'running',
        checkpoint: {},
        progress: { completed: 2, total: 8 },
      })
      await click('商品 8')
      await until("document.querySelectorAll('.knowledgeCard .progressSpinner').length===1")
      assert.equal(
        await evaluate(
          "[...document.querySelectorAll('nav button')].some(button=>button.textContent.includes('任务'))",
        ),
        false,
      )
      assert.equal(await evaluate("document.querySelectorAll('.knowledgeCard progress').length"), 1)
      assert.equal(await evaluate("document.querySelector('.knowledgeCard progress').value"), 2)
      assert(
        await evaluate(`(() => {
        const progress = document.querySelector('.knowledgeCardMedia .knowledgeJobProgress');
        const stats = progress?.previousElementSibling;
        if (!progress || !stats) return false;
        const p = progress.getBoundingClientRect(), s = stats.getBoundingClientRect();
        return p.height <= 26 && p.left >= s.right && Math.abs((p.top + p.bottom) / 2 - (s.top + s.bottom) / 2) <= 2;
      })()`),
        'progress stays small on the same row as review counts',
      )
      await screenshot('inline-learning-running.png')
      job = repo.updateJob(job.id, {
        expectedRevision: job.revision,
        status: 'running',
        progress: { completed: 5, total: 8 },
      })
      await until("document.querySelector('.knowledgeCard progress')?.value===5")
      assert.equal(await evaluate("document.querySelectorAll('.knowledgeCard').length"), 8)
      job = repo.updateJob(job.id, {
        expectedRevision: job.revision,
        status: 'succeeded',
        progress: { completed: 8, total: 8 },
      })
      await until(
        "document.querySelector('.knowledgeCard .knowledgeJobProgress')?.getAttribute('data-status')==='succeeded'",
      )
      assert.equal(await evaluate("document.querySelectorAll('.progressSpinner').length"), 0)
      assert(
        await evaluate(
          "document.querySelector('.knowledgeJobProgress').textContent.includes('待审核')",
        ),
      )
      await screenshot('inline-learning-complete.png')
      repo.updateJob(job.id, {
        expectedRevision: job.revision,
        status: 'failed',
        checkpoint: { state: 'received' },
        error: '合成验收：模型依据不匹配',
        progress: { completed: 5, total: 8 },
      })
      await click('商品 8')
      await until(
        "document.querySelector('.knowledgeCard .knowledgeJobProgress')?.getAttribute('data-status')==='failed'",
      )
      assert(
        await evaluate(
          "document.querySelector('.knowledgeJobProgress').textContent.includes('重试（计费）')",
        ),
      )
      await screenshot('inline-learning-failed.png')
      fs.writeFileSync(
        path.join(output, 'inline-progress-report.json'),
        JSON.stringify(
          {
            passed: true,
            checks: [
              'no task navigation',
              'one product owns progress',
              'running progress polls without navigation',
              'completion prompts review',
              'failure and paid recovery remain inline',
            ],
            isolated: true,
            realModelCalls: 0,
          },
          null,
          2,
        ),
      )
      manager.dispose()
      console.log('Inline product learning native checks passed')
      return
    }

    await unlockExpertisePreference()
    await until(`Boolean(document.querySelector('.knowledgeSettings input[type="number"]'))`)
    assert.equal(repo.getSettings().dailyCheckEnabled, false)
    await input('.knowledgeSettings input[type="number"][max="10080"]', '90')
    await evaluate(`document.querySelector('.knowledgeSettings').requestSubmit()`)
    await until(`document.body.innerText.includes('知识库设置已保存')`)
    assert.equal(repo.getSettings().dynamicTtlMinutes, 90)
    assert.equal(repo.getSettings().dailyCheckEnabled, false)
    await input('.knowledgeSettings input[type="number"][max="10080"]', '60')
    await evaluate(`document.querySelector('.knowledgeSettings').requestSubmit()`)
    for (let i = 0; i < 100 && repo.getSettings().dynamicTtlMinutes !== 60; i++) await lag(20)
    assert.equal(repo.getSettings().dynamicTtlMinutes, 60)
    checks.push(
      'native reactive settings save crosses preload IPC and persists with daily checking default off',
    )
    await click('商品 8')
    await screenshot('manager-1280.png')
    await manager.open({ workspaceId: w, storeId: b })
    await until(
      `document.querySelector('[data-testid="knowledge-store"]').dataset.storeId===${JSON.stringify(b)}`,
    )
    assert.equal(creations, 1)
    assert.equal(runtime.snapshot().selection.storeId, a)
    checks.push('single manager window carries explicit shop without reception selection mutation')
    await manager.open({ workspaceId: w, storeId: a })
    await until(`document.querySelectorAll('.knowledgeCard').length===8`)
    await until(`!document.querySelector('[data-testid="custom-tab"]')`)
    await click('对话记录')
    const waitingLeaf = `document.querySelector('[data-testid="quality-review-tab"]:enabled')`
    await until(`Boolean(${waitingLeaf})`)
    const writeOne = `document.querySelector('[data-testid="write-one"]')`
    await evaluate(`${waitingLeaf}.click()`)
    await until(`${writeOne}&&!${writeOne}.disabled`)
    await evaluate(`${writeOne}.click()`)
    await until(`Boolean(document.querySelector('${addQuestionEntry}'))`)
    await addQuestion('隔离发货问题')
    await input('[data-testid="draft-answer"]', '仅限测试：48小时发货')
    await lag(850)
    const draft = repo.listEntries({ storeId: a, search: '隔离发货问题' }).items[0]
    assert(draft)
    assert.equal(draft.approved, null)
    checks.push('native editing autosaves SQLite draft without publication')
    // A shop-wide answer can be applied explicitly from its editor. Use the pending
    // list to review the autosaved draft through the full confirmation flow.
    await evaluate(`${waitingLeaf}.click()`)
    const assessButton = `[...document.querySelectorAll('.knowledgeContent .knowledgeCard')].find(card=>card.querySelector('b')?.textContent==='隔离发货问题')?.querySelector('.knowledgeCardActions button.primary')`
    // The cards can render before the view-change operation releases its busy guard.
    const waitingPrimed = `Boolean(document.querySelector('.knowledgeSelection input[type="checkbox"]:enabled'))`
    await until(
      `(${waitingPrimed})&&Boolean(${assessButton})&&!document.querySelector('[aria-label="知识编辑与审核"]')`,
    )
    await evaluate(`${assessButton}.click()`)
    await until(`Boolean(document.querySelector('[aria-label="审核发布"]'))`)
    const assessWordingText = await evaluate<string>(
      `document.querySelector('[aria-label="审核发布"]').innerText`,
    )
    assert(assessWordingText.includes('隔离验收甲店') && assessWordingText.includes('隔离发货问题'))
    assert.equal(repo.getEntry(draft.id)?.approved, null)
    await screenshot('manager-review.png')
    await click('明确审核并发布所选条目')
    await until(`!document.querySelector('[aria-label="审核发布"]')`)
    assert.equal(repo.getEntry(draft.id)?.status, 'approved')
    await evaluate(`document.querySelector('[aria-label="批量审核结果"] footer button').click()`)
    await until(`${writeOne}&&!${writeOne}.disabled`)
    await evaluate(`${writeOne}.click()`)
    await until(`Boolean(document.querySelector('[aria-label="知识编辑与审核"]'))`)
    await click('试问')
    await input('.knowledgeTrial>input', '隔离发货问题')
    await click('试问当前模型')
    await until(`document.querySelector('.knowledgeTrial')?.textContent.includes('隔离模型')`)
    assert(calls.length >= 2)
    assert.equal(repo.listMisses({}).total, 0)
    checks.push('trial uses existing local model transport and produces zero real misses')
    await command('start-training', { question: '隔离发货问题', history: [] }, a)
    assert(JSON.stringify(calls.at(-1)).includes('reviewed-knowledge'))
    assert(JSON.stringify(calls.at(-1)).includes('48小时发货'))
    checks.push('existing training AiClient serializes reviewed knowledge through same resolver')
    win!.setSize(1366, 768)
    win!.webContents.setZoomFactor(1.5)
    await screenshot('manager-150-percent.png')
    assert(await evaluate<boolean>('document.documentElement.scrollWidth<=window.innerWidth+1'))
    checks.push('1366x768 at 150 percent has no document horizontal overflow')
    await click('保存并关闭')
    await manager.open({ workspaceId: w, storeId: a })
    const hidesBeforeShut = hides
    win!.close()
    for (let attempt = 0; attempt < 100 && hides === hidesBeforeShut; attempt++) await lag(20)
    assert.equal(hides, hidesBeforeShut + 1, '关闭请求应通过知识库保存流程隐藏窗口')
    assert(!win!.isDestroyed())
    checks.push('close request retains native window and persists draft before hide')
    assert(!fs.existsSync(path.join(runtime.dataDirectory(), 'product-knowledge.json')))
    assert(!fs.existsSync(path.join(runtime.dataDirectory(), 'intent-knowledge.json')))
    checks.push('old JSON constructors performed zero writes')
    // Exact trace evidence through actual AiClient serialization, followed by the existing ReviewConsole gate.
    const legacy = await command(
      'save-product',
      {
        productId: 'legacy-test',
        title: '旧兼容测试',
        description: '未经审核不会使用',
        specifications: '',
        price: '',
        enabled: true,
      },
      a,
    )
    const entry = repo.listEntries({ storeId: a, search: '旧兼容测试' }).items[0]
    assert(entry)
    assert.equal((legacy.data as { enabled: boolean }).enabled, false)
    const knowledge = await runtime.knowledge().context({
      thread: [{ from: 'buyer', content: '隔离发货问题' }],
      reviewContext: { storeId: a, uid: 'real-check', purpose: 'reply' },
    })
    runtime.knowledge().captureTrace('exact-native-trace', knowledge)
    assert(runtime.knowledge().citationsCurrent('exact-native-trace'))
    repo.withdraw(draft.id, repo.getEntry(draft.id)!.revision)
    assert(!runtime.knowledge().citationsCurrent('exact-native-trace'))
    checks.push('compat save stays draft, exact evidence invalidates on withdrawal')
    // Actual simulator → existing collector/worker → configured loopback AiClient → review console.
    const live = repo.saveDraft({
      scope: { kind: 'store', storeId: a },
      question: '模拟验收售后',
      answer: '模拟验收售后可七天退换',
    })
    repo.publish({
      entryId: live.id,
      expectedDraftRevision: live.revision,
      expectedSourceRevisions: {},
    })
    assert((await runtime.openSimulatorPage()).ok)
    const base = new URL(runtime.simulatorStatus().url)
    const sim = async (route: string, body?: Record<string, string>) => {
      const url = new URL(route, base)
      url.searchParams.set('token', base.searchParams.get('token')!)
      url.searchParams.set('storeId', a)
      const response = await fetch(
        url,
        body
          ? {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {},
      )
      assert(response.ok)
      return response.json()
    }
    const state = (await sim('/api/state')) as { personas: { uid: string }[] },
      uid = state.personas[0]!.uid
    await command('set-ai', { enabled: true }, a)
    await sim('/api/send', { storeId: a, uid, text: '模拟验收售后' })
    for (
      let i = 0;
      i < 200 &&
      !runtime.snapshot().review.replies.some((r) => r.uid === uid && r.status === 'pending');
      i++
    )
      await lag(100)
    const pending = runtime
      .snapshot()
      .review.replies.find((r) => r.uid === uid && r.status === 'pending')
    assert(pending, JSON.stringify(runtime.snapshot().review))
    assert(JSON.stringify(calls.at(-1)).includes('模拟验收售后可七天退换'))
    repo.withdraw(live.id, repo.getEntry(live.id)!.revision)
    await assert.rejects(
      command('review-reply', { id: pending.id, approve: true }),
      /知识|失效|变化|过期/,
    )
    const thread = (await sim(`/api/thread?uid=${encodeURIComponent(uid)}`)) as {
      messages: { from: string }[]
    }
    assert.equal(thread.messages.filter((m) => m.from === 'seller').length, 0)
    await command('set-ai', { enabled: false }, a)
    checks.push(
      'actual simulator worker/model/review pipeline retrieves approved knowledge; withdrawal blocks approval and produces zero simulated sends',
    )
    await expertiseTypingAudit(path.join(root, 'typing'))
    checks.push(
      'real offline PDD DOM adapter: expiry/withdraw/source/override invalidate during typing and immediately before click; eight cases zero clicks',
    )
    // One thousand products, SQL page bounds and renderer lazy thumbnails.
    const started = performance.now()
    repo.transaction(() => {
      for (let i = 8; i < 1000; i++) {
        const c = repo.saveCanonical({ title: `容量商品${i + 1}` })
        repo.bindProduct({ canonicalId: c.id, storeId: a, productId: `capacity-${i + 1}` })
      }
    })
    const pagingBegun = performance.now(),
      page = repo.listProducts({ storeId: a, offset: 980, limit: 20 })
    assert.equal(page.total, 1001)
    assert.equal(page.items.length, 20)
    const sheetMs = performance.now() - pagingBegun
    assert(sheetMs < 2000)
    win!.webContents.setZoomFactor(1)
    await manager.open({ workspaceId: w, storeId: a })
    await until(`document.querySelectorAll('.knowledgeContent > .knowledgeCard').length===20`)
    assert(
      await evaluate<boolean>(
        `document.querySelectorAll('.knowledgeContent > .knowledgeCard img').length<=20`,
      ),
    )
    for (const [width, height, zoom, name] of [
      [1366, 768, 1, 'final-1366'],
      [1920, 1080, 1, 'final-1920'],
      [1350, 1050, 1.5, 'final-900-logical'],
      [1366, 768, 1.5, 'final-1366-150'],
    ] as const) {
      win!.setSize(width, height)
      win!.webContents.setZoomFactor(zoom)
      await screenshot(`${name}.png`)
      assert(await evaluate<boolean>('document.documentElement.scrollWidth<=window.innerWidth+1'))
    }
    checks.push(
      `1001 products (including legacy fixture), bounded20 cards/lazy images; page980=${Math.round(sheetMs)}ms; seed=${Math.round(performance.now() - started)}ms; 1366/1920/900logical/150% native captures`,
    )
    win!.webContents.setZoomFactor(1)
    const family = repo.listProducts({ storeId: a, limit: 1 }).items[0]!.canonical
    const backup = repo.createBackup(path.join(root, 'restore-backup'), { canonicalId: family.id })
    repo.saveCanonical({
      id: family.id,
      expectedRevision: family.revision,
      title: '临时修改待恢复',
    })
    const originalPicker = dialog.showOpenDialog
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [path.join(backup.directory, 'manifest.json')],
    })) as typeof dialog.showOpenDialog
    try {
      // Full restoration moved from the toolbar menu to Settings → advanced. Expand it
      // explicitly so this native check still exercises the original full/family archive.
      await unlockExpertisePreference()
      await until(`!!document.querySelector('.knowledgeAdvancedSettings')`)
      await evaluate(
        `(()=>{const details=document.querySelector('.knowledgeAdvancedSettings');if(!details.open)details.querySelector('summary').click()})()`,
      )
      await until(`document.querySelector('.knowledgeAdvancedSettings').open`)
      await click('恢复备份')
      await until(`document.body.innerText.includes('确认恢复范围')`)
      await screenshot('final-restore-preview.png')
      await click('停止服务并恢复上述范围')
      await until(`document.body.innerText.includes('知识库已恢复')`)
      repo = runtime.knowledge().repository
      assert.equal(repo.getCanonical(family.id)?.title, family.title)
      assert.notEqual(runtime.snapshot().workspaceId, w)
      assert(runtime.snapshot().stores.every((s) => s.aiEnabled === false))
      assert.equal(repo.listProducts({ storeId: a }).total, 1001)
      checks.push(
        'settings-advanced native picker/opaque preview/IPC owner closes writer and restores family, new manager context survives; unrelated1000 retained and AI startup defaults respected',
      )
    } finally {
      dialog.showOpenDialog = originalPicker
    }
    const bBefore = repo.listProducts({ storeId: b }).total
    const beforeWipeWorkspace = runtime.snapshot().workspaceId
    await unlockExpertisePreference()
    await until(`!!document.querySelector('.knowledgeClearSettings select')`)
    assert.equal(
      await evaluate<string>(`document.querySelector('.knowledgeClearSettings select').value`),
      'store',
    )
    await screenshot('final-clear-settings.png')
    await click('预览清除范围')
    await until(`!!document.querySelector('[aria-label="确认清除知识库"]')`)
    assert(
      await evaluate<boolean>(
        `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='备份并清除').disabled`,
      ),
    )
    await input('[aria-label="清除确认文字"]', '清除当前店铺')
    await screenshot('final-clear-preview.png')
    await click('备份并清除')
    await until(`document.body.innerText.includes('知识库已清除')`)
    repo = runtime.knowledge().repository
    assert.notEqual(runtime.snapshot().workspaceId, beforeWipeWorkspace)
    assert.equal(repo.listProducts({ storeId: a }).total, 0)
    await until(`!!document.querySelector('[data-testid="knowledge-first-import"]')`)
    assert(
      !(await evaluate<boolean>(
        `document.body.innerText.includes('账号工作区已改变，请从目标店铺重新打开知识库')`,
      )),
    )
    await screenshot('final-first-import-after-clear.png')
    const errandBeforeSkim = repo.rows('jobs').length
    await click('从店铺后台读取')
    await until(`!!document.querySelector('[role="alert"]')`)
    assert.equal(repo.rows('jobs').length, errandBeforeSkim)
    assert(
      await evaluate<boolean>(`!!document.querySelector('[data-testid="knowledge-first-import"]')`),
    )
    assert(await evaluate<boolean>('document.documentElement.scrollWidth<=window.innerWidth+1'))
    checks.push(
      'empty shop after clear returns to first-import panel; backend-read action reaches real capability checks, reports unsupported fixture honestly and creates no collection or learning job',
    )
    assert.equal(repo.listProducts({ storeId: b }).total, bBefore)
    const recoveryRoute = repo.getLastBackupDirectory()
    assert(recoveryRoute && fs.existsSync(path.join(recoveryRoute, 'manifest.json')))
    assert(
      runtime.snapshot().stores.length === 2 &&
        runtime.snapshot().stores.every((s) => !s.aiEnabled),
    )
    checks.push(
      'native Settings defaults to current shop; typed confirmation/full auto backup/owner IPC rebuild clears A and preserves B, store registry and AI startup off',
    )
    await unlockExpertisePreference()
    await until(`!!document.querySelector('.knowledgeClearSettings select')`)
    await evaluate(
      `(()=>{const n=document.querySelector('.knowledgeClearSettings select');n.value='account';n.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    )
    await click('预览清除范围')
    await until(
      `document.body.innerText.includes('当前账号的全部店铺知识库') && !!document.querySelector('[aria-label="清除确认文字"]')`,
    )
    await input('[aria-label="清除确认文字"]', '清空当前账号')
    await click('备份并清除')
    await until(
      `document.body.innerText.includes('知识库已清除') && !document.querySelector('[aria-label="确认清除知识库"]')`,
    )
    repo = runtime.knowledge().repository
    assert.equal(repo.rows('entries').length, 0)
    assert.equal(repo.rows('bindings').length, 0)
    assert.equal(runtime.snapshot().stores.length, 2)
    assert.equal(repo.getSettings().dynamicTtlMinutes, 60)
    checks.push(
      'native account-wide clear passes real preload/IPC and empties knowledge while preserving settings and both shops',
    )
    await lag(250)
    manager.dispose()
    await expertiseHostedWipeAudit(root, parent!)
    checks.push(
      'managed encrypted-session fixture: current-shop and account clear initialize authentication first, retain logged-in account/store/configuration, rebuild successfully and leave AI off',
    )
    fs.writeFileSync(
      path.join(output, 'report.json'),
      JSON.stringify(
        {
          completedAt: new Date().toISOString(),
          checks,
          modelRequests: calls.length,
          visibleWindows: false,
        },
        null,
        2,
      ),
    )
    console.log(JSON.stringify({ checks, output }, null, 2))
  })
  .then(async () => {
    // 先终止界面轮询，再拆IPC；避免验收已完成后轮询命中已移除的handler。
    if (win && !win.isDestroyed()) win.destroy()
    if (parent && !parent.isDestroyed()) parent.destroy()
    await lag(50)
    for (const discard2 of disposals.reverse()) discard2()
    await runtime?.dispose()
    model.close()
    clearTimeout(deadline)
    app.exit(0)
  })
  .catch(async (error) => {
    console.error(error)
    fs.writeFileSync(
      path.join(output, 'failure.txt'),
      error instanceof Error ? `${error.stack}\nCause: ${String(error.cause)}` : String(error),
    )
    if (win && !win.isDestroyed()) win.destroy()
    if (parent && !parent.isDestroyed()) parent.destroy()
    await lag(50)
    for (const discard2 of disposals.reverse()) discard2()
    await runtime?.dispose().catch(() => {})
    model.close()
    clearTimeout(deadline)
    app.exit(1)
  })
