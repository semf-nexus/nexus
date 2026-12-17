// Files as one .zip, part by part, so that however much there is, little of it is held at once. Nothing is made smaller:
// what is large in it (PDFs, images, books) already is.
import { crc32 } from 'node:zlib'

export function* zip(files: Iterable<{ path: string, when?: number, bytes: () => Buffer }>): Generator<Buffer> {
  const list: Buffer[] = []; let at = 0, n = 0
  for (const f of files) {
    const bytes = f.bytes(), name = Buffer.from(f.path), d = new Date(f.when ?? Date.now()), year = Math.min(127, Math.max(0, d.getFullYear() - 1980)), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = year << 9 | (d.getMonth() + 1) << 5 | d.getDate()
    // The form that was made first counts to 65 535 files and 4 GB: what is more than that stays out rather than break it.
    if (n >= 65_000 || at + bytes.length + name.length + 30 > 0xfffffff0) break
    const same = Buffer.alloc(26); same.writeUInt16LE(20, 0); same.writeUInt16LE(0x800, 2); same.writeUInt16LE(time, 6); same.writeUInt16LE(day, 8); same.writeUInt32LE(crc32(bytes), 10); same.writeUInt32LE(bytes.length, 14); same.writeUInt32LE(bytes.length, 18); same.writeUInt16LE(name.length, 22)
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); same.copy(entry, 6); entry.writeUInt32LE(at, 42)
    yield Buffer.concat([Buffer.from('PK\x03\x04'), same, name]); yield bytes; list.push(entry, name); at += 30 + name.length + bytes.length; n++
  }
  const all = Buffer.concat(list), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(at, 16)
  yield all; yield end
}
