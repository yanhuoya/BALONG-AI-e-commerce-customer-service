import { closeSync, fstatSync, mkdirSync, openSync, readSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * 知识库备份的 ZIP 容器。
 *
 * 备份内容是一张 SQLite 数据库和按 sha256 命名的原图，本身没有可压缩空间，
 * 因此只用 STORE（method 0）写入：体积与直接堆放字节相当，格式却是通用 ZIP，
 * 用户可以拿任何解压软件查看 manifest.json、knowledge.sqlite 和 assets/。
 *
 * 备份在 4GB 以下、条目少于 65535 个，因此不实现 ZIP64；越界直接报错而不是写出半成品。
 */

const localFileHeaderSignature = 0x04034b50
const centralFileHeaderSignature = 0x02014b50
const endOfCentralDirectorySignature = 0x06054b50
const utf8NameFlag = 0x0800
const storeMethod = 0
const versionNeeded = 20
const ceilingEntries = 65_000

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

function crc32Of(buffer: Buffer, seed = 0): number {
  let crc = (seed ^ -1) >>> 0
  for (let index = 0; index < buffer.length; index++)
    crc = (crc >>> 8) ^ crcTable[(crc ^ buffer[index]) & 0xff]
  return (crc ^ -1) >>> 0
}

function readAt(fd: number, buffer: Buffer, position: number) {
  for (let offset = 0; offset < buffer.length; ) {
    const count = readSync(fd, buffer, offset, buffer.length - offset, position + offset)
    if (!count) throw Error('备份文件不完整')
    offset += count
  }
}

function writeAll(fd: number, buffer: Buffer) {
  for (let offset = 0; offset < buffer.length; ) {
    const count = writeSync(fd, buffer, offset, buffer.length - offset)
    if (!count) throw Error('备份写入中断')
    offset += count
  }
}

/** 备份条目：内容来自内存或磁盘文件，二选一。 */
export interface ReserveZipEntry {
  name: string
  data?: Buffer
  source?: string
}

function measuresOf(entry: ReserveZipEntry): { size: number; crc: number } {
  if (entry.data) return { size: entry.data.length, crc: crc32Of(entry.data) }
  if (!entry.source) throw Error('备份条目缺少内容')
  const fd = openSync(entry.source, 'r')
  try {
    const size = fstatSync(fd).size
    const buffer = Buffer.allocUnsafe(Math.min(1 << 20, Math.max(size, 1)))
    let crc = 0
    let total = 0
    while (total < size) {
      const read = readSync(fd, buffer, 0, Math.min(buffer.length, size - total), null)
      if (!read) throw Error('备份源文件读取不完整')
      crc = crc32Of(buffer.subarray(0, read), crc)
      total += read
    }
    return { size, crc }
  } finally {
    closeSync(fd)
  }
}

function copyInto(fd: number, entry: ReserveZipEntry, expected: number, expectCrc: number) {
  if (entry.data) {
    if (entry.data.length !== expected) throw Error('备份内容在写入过程中发生变化')
    writeAll(fd, entry.data)
    return
  }
  const source = openSync(entry.source!, 'r')
  try {
    const buffer = Buffer.allocUnsafe(Math.min(1 << 20, Math.max(expected, 1)))
    let crc = 0
    let total = 0
    while (total < expected) {
      const read = readSync(source, buffer, 0, Math.min(buffer.length, expected - total), null)
      if (!read) throw Error('备份源文件读取不完整')
      crc = crc32Of(buffer.subarray(0, read), crc)
      writeAll(fd, buffer.subarray(0, read))
      total += read
    }
    if (crc !== expectCrc) throw Error('备份源文件在写入过程中发生变化')
  } finally {
    closeSync(source)
  }
}

/** 写入通用 ZIP 备份；destination 由调用方保证不存在（wx 语义）。 */
export function writeReserveZip(destination: string, entries: ReserveZipEntry[]) {
  if (!entries.length) throw Error('备份内容为空')
  if (entries.length > ceilingEntries) throw Error('备份文件数量超出 ZIP 上限')
  const now = new Date()
  const dosTime =
    ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff
  const dosDate =
    (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff
  const fd = openSync(destination, 'wx', 0o600)
  try {
    const central: Buffer[] = []
    let offset = 0
    for (const entry of entries) {
      const name = Buffer.from(entry.name, 'utf8')
      const { size, crc } = measuresOf(entry)
      if (size > 0xffffffff) throw Error('单个备份文件超出 4GB，暂不支持')
      const header = Buffer.alloc(30)
      header.writeUInt32LE(localFileHeaderSignature, 0)
      header.writeUInt16LE(versionNeeded, 4)
      header.writeUInt16LE(utf8NameFlag, 6)
      header.writeUInt16LE(storeMethod, 8)
      header.writeUInt16LE(dosTime, 10)
      header.writeUInt16LE(dosDate, 12)
      header.writeUInt32LE(crc, 14)
      header.writeUInt32LE(size, 18)
      header.writeUInt32LE(size, 22)
      header.writeUInt16LE(name.length, 26)
      header.writeUInt16LE(0, 28)
      writeAll(fd, header)
      writeAll(fd, name)
      copyInto(fd, entry, size, crc)
      const record = Buffer.alloc(46)
      record.writeUInt32LE(centralFileHeaderSignature, 0)
      record.writeUInt16LE(versionNeeded, 4)
      record.writeUInt16LE(versionNeeded, 6)
      record.writeUInt16LE(utf8NameFlag, 8)
      record.writeUInt16LE(storeMethod, 10)
      record.writeUInt16LE(dosTime, 12)
      record.writeUInt16LE(dosDate, 14)
      record.writeUInt32LE(crc, 16)
      record.writeUInt32LE(size, 20)
      record.writeUInt32LE(size, 24)
      record.writeUInt16LE(name.length, 28)
      record.writeUInt16LE(0, 30)
      record.writeUInt16LE(0, 32)
      record.writeUInt16LE(0, 34)
      record.writeUInt16LE(0, 36)
      record.writeUInt32LE(0, 38)
      record.writeUInt32LE(offset, 42)
      central.push(Buffer.concat([record, name]))
      offset += 30 + name.length + size
    }
    const centralOffset = offset
    for (const block of central) {
      writeAll(fd, block)
      offset += block.length
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(endOfCentralDirectorySignature, 0)
    end.writeUInt16LE(0, 4)
    end.writeUInt16LE(0, 6)
    end.writeUInt16LE(central.length, 8)
    end.writeUInt16LE(central.length, 10)
    end.writeUInt32LE(offset - centralOffset, 12)
    end.writeUInt32LE(centralOffset, 16)
    end.writeUInt16LE(0, 20)
    writeAll(fd, end)
  } finally {
    closeSync(fd)
  }
}

/**
 * 解出 ZIP 备份到 target。accept 决定允许的条目名，拦截目录穿越和多余文件；
 * 逐条校验 crc32，任何不一致都不留下半个备份。
 */
export function extractReserveZip(
  filename: string,
  target: string,
  accept: (name: string) => boolean,
) {
  const fd = openSync(filename, 'r')
  try {
    const size = fstatSync(fd).size
    if (size < 22) throw Error('不是有效的 ZIP 备份文件')
    const tailLength = Math.min(size, 22 + 0xffff)
    const tail = Buffer.alloc(tailLength)
    readAt(fd, tail, size - tailLength)
    let end = -1
    for (let index = tailLength - 22; index >= 0; index--) {
      if (tail.readUInt32LE(index) === endOfCentralDirectorySignature) {
        end = index
        break
      }
    }
    if (end < 0) throw Error('不是有效的 ZIP 备份文件')
    const total = tail.readUInt16LE(end + 10)
    const centralSize = tail.readUInt32LE(end + 12)
    const centralOffset = tail.readUInt32LE(end + 16)
    if (!total || centralOffset + centralSize > size) throw Error('备份目录不完整')
    const central = Buffer.alloc(centralSize)
    readAt(fd, central, centralOffset)
    const seen = new Set<string>()
    let cursor = 0
    for (let index = 0; index < total; index++) {
      if (
        cursor + 46 > central.length ||
        central.readUInt32LE(cursor) !== centralFileHeaderSignature
      )
        throw Error('备份目录损坏')
      const method = central.readUInt16LE(cursor + 10)
      const crc = central.readUInt32LE(cursor + 16)
      const compressed = central.readUInt32LE(cursor + 20)
      const plain = central.readUInt32LE(cursor + 24)
      const nameLength = central.readUInt16LE(cursor + 28)
      const extraLength = central.readUInt16LE(cursor + 30)
      const commentLength = central.readUInt16LE(cursor + 32)
      const localOffset = central.readUInt32LE(cursor + 42)
      if (method !== storeMethod || compressed !== plain) throw Error('备份包含不支持的压缩条目')
      const name = central.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
      cursor += 46 + nameLength + extraLength + commentLength
      if (seen.has(name)) throw Error('备份包含重复条目')
      seen.add(name)
      if (!accept(name)) throw Error('备份包含不允许的路径')
      const local = Buffer.alloc(30)
      readAt(fd, local, localOffset)
      if (local.readUInt32LE(0) !== localFileHeaderSignature) throw Error('备份条目头损坏')
      const dataOffset = localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
      if (dataOffset + compressed > size) throw Error('备份文件不完整')
      const destination = join(target, name)
      mkdirSync(dirname(destination), { recursive: true })
      const output = openSync(destination, 'wx', 0o600)
      try {
        const buffer = Buffer.allocUnsafe(Math.min(1 << 20, Math.max(compressed, 1)))
        let crcRunning = 0
        let copied = 0
        while (copied < compressed) {
          const want = Math.min(buffer.length, compressed - copied)
          const read = readSync(fd, buffer, 0, want, dataOffset + copied)
          if (!read) throw Error('备份文件不完整')
          crcRunning = crc32Of(buffer.subarray(0, read), crcRunning)
          writeAll(output, buffer.subarray(0, read))
          copied += read
        }
        if (crcRunning !== crc) throw Error('备份条目校验失败')
      } finally {
        closeSync(output)
      }
    }
  } finally {
    closeSync(fd)
  }
}
