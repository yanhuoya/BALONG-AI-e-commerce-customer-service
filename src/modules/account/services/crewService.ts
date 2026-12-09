import { z } from 'zod'
import type { InjectionKey } from 'vue'

const id = z.number().int().positive().max(4294967295)
const userId = z.number().int().positive().max(2147483647)
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const crewRankSchema = z.enum(['owner', 'admin', 'agent', 'auditor'])
const mutableRank = z.enum(['admin', 'agent', 'auditor'])
export const crewSchema = z.object({
  id,
  ownerId: userId,
  name: z.string().min(1).max(80),
  revision,
})
export const crewMemberSchema = z.object({
  teamId: id,
  userId,
  role: crewRankSchema,
  state: z.enum(['active', 'invited', 'disabled']),
})
const outletSchema = z.object({
  teamId: id,
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
})
const grantSchema = z.object({ teamId: id, userId, shopId: z.string().min(1).max(128) })
const ticketSchema = z.object({
  id,
  teamId: id,
  shopId: z.string().min(1).max(128),
  text: z.string().max(4000),
  status: z.enum(['pending', 'working', 'waiting', 'done']),
  assignee: z.number().int().nonnegative(),
  createdBy: userId,
})
const noteSchema = z.object({
  id,
  teamId: id,
  ticketId: id,
  userId,
  text: z.string().max(2000),
  at: z.number().int().nonnegative(),
})
const auditSchema = z.object({
  id,
  teamId: id,
  actor: userId,
  action: z.string().max(40),
  userId: z.number().int().nonnegative(),
  shopId: z.string().max(128),
  ticketId: z.number().int().nonnegative(),
  role: z.string().max(16).default(''),
  active: z.boolean().default(false),
  allowed: z.boolean().default(false),
  status: z.string().max(16).default(''),
  at: z.number().int().nonnegative(),
})
export const crewStillSchema = z.object({
  team: crewSchema,
  self: crewMemberSchema,
  members: z.array(crewMemberSchema),
  shops: z.array(outletSchema),
  grants: z.array(grantSchema),
  tickets: z.array(ticketSchema).max(200),
  notes: z.array(noteSchema).max(500),
  audits: z.array(auditSchema).max(100),
})
const shopId = z.string().trim().min(1).max(128)
export const crewCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite'), revision, userId, role: mutableRank }).strict(),
  z
    .object({
      action: z.literal('member'),
      revision,
      userId,
      role: mutableRank,
      active: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('register-shop'),
      revision,
      shopId,
      name: z.string().trim().min(1).max(80),
    })
    .strict(),
  z.object({ action: z.literal('grant'), revision, userId, shopId, allowed: z.boolean() }).strict(),
  z
    .object({
      action: z.literal('create-ticket'),
      revision,
      shopId,
      text: z.string().trim().min(1).max(4000),
    })
    .strict(),
  z
    .object({
      action: z.literal('assign'),
      revision,
      ticketId: id,
      userId: z.number().int().nonnegative().max(2147483647),
    })
    .strict(),
  z
    .object({
      action: z.literal('status'),
      revision,
      ticketId: id,
      status: ticketSchema.shape.status,
    })
    .strict(),
  z
    .object({
      action: z.literal('note'),
      revision,
      ticketId: id,
      text: z.string().trim().min(1).max(2000),
    })
    .strict(),
])
export type CrewCommand = z.infer<typeof crewCommandSchema>
export type CrewAction = CrewCommand extends infer T
  ? T extends { revision: number }
    ? Omit<T, 'revision'>
    : never
  : never
export type CrewStill = z.infer<typeof crewStillSchema>
export type CrewMember = z.infer<typeof crewMemberSchema>
export type CrewTicket = z.infer<typeof ticketSchema>
export const crewRosterSchema = z.object({
  teams: z.array(z.object({ team: crewSchema, member: crewMemberSchema })),
})
export type CrewMembership = z.infer<typeof crewRosterSchema>['teams'][number]

/** App injects a main-process authenticated allowlisted transport. Never expose
 * bearer tokens or a general URL/method proxy to a component or renderer. */
export interface CrewAsk {
  method: 'GET' | 'POST'
  path: string
  body?: { name: string } | CrewCommand | Record<string, never>
}
export type CrewTransport = (request: CrewAsk) => Promise<unknown>
export interface CrewService {
  available: boolean
  list(): Promise<CrewMembership[]>
  create(name: string): Promise<z.infer<typeof crewSchema>>
  snapshot(crewIdent: number): Promise<CrewStill>
  accept(crewIdent: number): Promise<void>
  execute(crewIdent: number, command: CrewCommand): Promise<void>
}
export const crewServiceTokenKey: InjectionKey<CrewService> = Symbol('team-service')
const acknowledgement = z.object({ ok: z.literal(true) })
export function buildCrewService(transport: CrewTransport): CrewService {
  return {
    available: true,
    async list() {
      return crewRosterSchema.parse(await transport({ method: 'GET', path: '/teams' })).teams
    },
    async create(name) {
      const body = z.object({ name: z.string().trim().min(1).max(80) }).parse({ name })
      return crewSchema.parse(await transport({ method: 'POST', path: '/teams', body }))
    },
    async snapshot(crewIdent) {
      return crewStillSchema.parse(
        await transport({ method: 'GET', path: `/teams/${id.parse(crewIdent)}` }),
      )
    },
    async accept(crewIdent) {
      acknowledgement.parse(
        await transport({ method: 'POST', path: `/teams/${id.parse(crewIdent)}/accept`, body: {} }),
      )
    },
    async execute(crewIdent, command) {
      const path = `/teams/${id.parse(crewIdent)}/actions`
      const body = crewCommandSchema.parse(command)
      acknowledgement.parse(await transport({ method: 'POST', path, body }))
    },
  }
}
const unavailable = async (): Promise<never> => {
  throw new Error('团队服务尚未接通，请完成托管团队接口接入后重试')
}
export const unavailableCrewService: CrewService = {
  available: false,
  list: unavailable,
  create: unavailable,
  snapshot: unavailable,
  accept: unavailable,
  execute: unavailable,
}
