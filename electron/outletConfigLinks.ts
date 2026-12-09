import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

const shopId = z.string().min(1).max(64)
const linkSchema = z.record(shopId, shopId)

export class OutletConfigLinks {
  private file: string
  private links: Map<string, string>

  constructor(directory: string) {
    this.file = path.join(directory, 'shop-config-links.json')
    let saved: Record<string, string> = {}
    try {
      saved = linkSchema.parse(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch (error) {
      if (!(error instanceof Error) || Reflect.get(error, 'code') !== 'ENOENT') throw error
    }
    this.links = new Map(Object.entries(saved))
    for (const [target, source] of this.links) {
      if (this.links.has(source)) throw Error('店铺配置复用关系损坏，请恢复备份')
      shopId.parse(target)
    }
  }

  source(id: string) {
    return this.links.get(id)
  }

  owner(id: string) {
    return this.source(id) ?? id
  }

  followers(id: string) {
    return [...this.links].filter(([, source]) => source === id).map(([target]) => target)
  }

  snapshot() {
    return Object.fromEntries(this.links)
  }

  attach(target: string, source: string) {
    if (
      target === source ||
      this.source(target) ||
      this.source(source) ||
      this.followers(target).length
    )
      throw Error('请先解除现有的复用关系，再选择独立配置的店铺')
    this.save(new Map(this.links).set(target, source))
  }

  detach(target: string) {
    if (!this.links.has(target)) return
    const next = new Map(this.links)
    next.delete(target)
    this.save(next)
  }

  private save(next: Map<string, string>) {
    const temporary = this.file + '.tmp'
    try {
      writeFileSync(temporary, JSON.stringify(linkSchema.parse(Object.fromEntries(next))), {
        encoding: 'utf8',
        mode: 0o600,
        flush: true,
      })
      renameSync(temporary, this.file)
    } finally {
      rmSync(temporary, { force: true })
    }
    this.links = next
  }
}
