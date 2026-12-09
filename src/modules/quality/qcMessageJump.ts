import type { TurnNotice } from '../../shared/contracts/qcTurns'

/** Older messages may share a timestamp and have no platform message ID. */
export function indexQcMessageJumps<T extends TurnNotice>(messages: readonly T[]) {
  const occurrences = new Map<string, number>()
  return messages.map((message) => {
    const identity = message.msgId
      ? JSON.stringify([message.msgId])
      : JSON.stringify([message.from, message.ts, message.content])
    const number = (occurrences.get(identity) ?? 0) + 1
    occurrences.set(identity, number)
    return { message, jumpKey: JSON.stringify([identity, number]) }
  })
}
