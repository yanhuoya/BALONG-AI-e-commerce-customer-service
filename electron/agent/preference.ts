import { createHash } from 'node:crypto'
import type {
  BackendCommand,
  BackendOutcome,
  BackendStill,
  AnswerCadence,
} from '../../src/shared/contracts/backend'
import {
  fallbackDefaultAnswerCadence,
  answerCadenceSchema,
} from '../../src/shared/contracts/backend'
import { tidyGreetingPreference } from '../../src/shared/contracts/greeting'
import {
  agentConfigDescription,
  answerCadenceConfigPatchSchema,
  sightConfigPatchSchema,
  greetingConfigPatchSchema,
  type AgentConfigGroup,
} from '../../src/shared/contracts/agentPreference'

export type ReplyPacingSettings = AnswerCadence
export interface GreetingPreference2 {
  text: string
  enabled: boolean
}
export interface SightPreference {
  enabled: boolean
}
export type AgentConfigPreference = ReplyPacingSettings | GreetingPreference2 | SightPreference

export type AgentConfigTarget =
  | { workspaceId: string; group: 'reply-pacing'; storeId: string }
  | { workspaceId: string; group: 'welcome'; storeId: string }
  | { workspaceId: string; group: 'vision'; storeId: string }

export interface AgentConfigScreen {
  group: AgentConfigGroup
  scope: 'global' | 'store'
  workspaceId: string
  storeId?: string
  version: string
  settings: AgentConfigPreference
}

interface AgentConfigMode {
  view: AgentConfigScreen
  /** Native record version used only for the vendor CAS field, never as a credential. */
  recordVersion: number
  settings: Record<string, unknown>
}

export const agentConfigSchemaDescription = agentConfigDescription

function revisionOf(
  group: AgentConfigGroup,
  storeId: string | undefined,
  memoRevision: number,
  settings: object,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({ group, storeId: storeId ?? '', recordVersion: memoRevision, settings }),
    )
    .digest('hex')
}

function skimMode2(snapshot: BackendStill, target: AgentConfigTarget): AgentConfigMode {
  if (snapshot.workspaceId !== target.workspaceId) throw Error('账号工作区已改变，请重新获取状态')
  if (target.group === 'reply-pacing') {
    const settings: ReplyPacingSettings = {
      ...(snapshot.pacingByStore[target.storeId] ?? fallbackDefaultAnswerCadence),
    }
    const memoRevision = 0
    return {
      view: {
        group: target.group,
        scope: 'store',
        storeId: target.storeId,
        workspaceId: target.workspaceId,
        version: revisionOf(target.group, target.storeId, memoRevision, settings),
        settings,
      },
      recordVersion: memoRevision,
      settings: { ...settings },
    }
  }
  if (target.group === 'welcome') {
    const raw = tidyGreetingPreference(snapshot.welcomeByStore[target.storeId])
    const settings: GreetingPreference2 = {
      text: raw.text,
      enabled: raw.enabled,
    }
    return {
      view: {
        group: target.group,
        scope: 'store',
        workspaceId: target.workspaceId,
        storeId: target.storeId,
        version: revisionOf(target.group, target.storeId, raw.version, settings),
        settings,
      },
      recordVersion: raw.version,
      settings: { ...settings },
    }
  }
  const raw = snapshot.visionByStore[target.storeId] ?? { enabled: true, version: 0 }
  const settings: SightPreference = { enabled: raw.enabled }
  return {
    view: {
      group: target.group,
      scope: 'store',
      workspaceId: target.workspaceId,
      storeId: target.storeId,
      version: revisionOf(target.group, target.storeId, raw.version, settings),
      settings,
    },
    recordVersion: raw.version,
    settings: { ...settings },
  }
}

export function getAgentConfig(
  snapshot: BackendStill,
  target: AgentConfigTarget,
): AgentConfigScreen {
  return skimMode2(snapshot, target).view
}

function blendConfig(
  group: AgentConfigGroup,
  current: Record<string, unknown>,
  rawPatch: unknown,
): Record<string, unknown> {
  if (group === 'reply-pacing') {
    const patch = answerCadenceConfigPatchSchema.parse(rawPatch)
    const merged = answerCadenceSchema.safeParse({
      mode: patch.mode ?? current.mode,
      customMinSeconds: patch.customMinSeconds ?? current.customMinSeconds,
      customMaxSeconds: patch.customMaxSeconds ?? current.customMaxSeconds,
    })
    if (!merged.success) throw Error(merged.error.issues[0]?.message || '回复间隔参数无效')
    return { ...merged.data }
  }
  if (group === 'welcome') {
    const patch = greetingConfigPatchSchema.parse(rawPatch)
    const merged: GreetingPreference2 = {
      text: String(patch.text ?? current.text ?? '').trim(),
      enabled: patch.enabled ?? Boolean(current.enabled),
    }
    if (merged.text.length > 200) throw Error('欢迎文字最多200字')
    if (merged.enabled && !merged.text) throw Error('启用欢迎语前请先填写欢迎文字')
    return { ...merged }
  }
  const patch = sightConfigPatchSchema.parse(rawPatch)
  return { enabled: patch.enabled }
}

export interface AgentConfigPreview extends AgentConfigScreen {
  effective: AgentConfigPreference
  changes: Record<string, { from: unknown; to: unknown }>
}

export function previewAgentConfig(
  snapshot: BackendStill,
  target: AgentConfigTarget,
  patch: unknown,
): AgentConfigPreview {
  const state = skimMode2(snapshot, target)
  const effective = blendConfig(target.group, state.settings, patch)
  if (
    target.group === 'vision' &&
    effective.enabled === true &&
    !snapshot.capabilities.vision.supported
  )
    throw Error(snapshot.capabilities.vision.reason || '当前模型不支持图片识别')
  const changes: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of Object.keys(effective)) {
    if (state.settings[key] !== effective[key])
      changes[key] = { from: state.settings[key], to: effective[key] }
  }
  return {
    ...state.view,
    effective: effective as AgentConfigPreference,
    changes,
  }
}

export interface AgentConfigAdoptOutcome extends AgentConfigScreen {
  requestId: string
}

/**
 * Saves through the same business commands and native expected values the
 * desktop UI uses. The returned record is read back from a fresh snapshot; a
 * caller must never treat command acceptance alone as saved configuration.
 */
export async function adoptAgentConfig(
  runtime: {
    snapshot(): BackendStill
    execute(input: BackendCommand): Promise<BackendOutcome>
  },
  target: AgentConfigTarget,
  expectedVersion: string,
  patch: unknown,
  requestId: string,
): Promise<AgentConfigAdoptOutcome> {
  const snapshot = runtime.snapshot()
  const before = skimMode2(snapshot, target)
  if (before.view.version !== expectedVersion)
    throw Error('配置已更新，请重新读取后再提交；本次未写入')
  const effective = blendConfig(target.group, before.settings, patch)
  if (
    target.group === 'vision' &&
    effective.enabled === true &&
    !snapshot.capabilities.vision.supported
  )
    throw Error(snapshot.capabilities.vision.reason || '当前模型尚未支持图片识别')
  if (target.group === 'reply-pacing') {
    await runtime.execute({
      workspaceId: target.workspaceId,
      action: 'save-config',
      screenId: 'REPLY_PACING',
      storeId: target.storeId,
      values: { ...effective, expected: before.settings },
    })
  } else if (target.group === 'welcome') {
    await runtime.execute({
      workspaceId: target.workspaceId,
      action: 'save-welcome',
      storeId: target.storeId,
      values: { ...effective, version: before.recordVersion },
    })
  } else {
    await runtime.execute({
      workspaceId: target.workspaceId,
      action: 'save-vision-settings',
      storeId: target.storeId,
      values: { ...effective, version: before.recordVersion },
    })
  }
  const after = skimMode2(runtime.snapshot(), target)
  for (const key of Object.keys(effective)) {
    if (after.settings[key] !== effective[key])
      throw Error('保存后回读与提交不一致，请重新读取；不要重复提交')
  }
  return { ...after.view, requestId }
}
