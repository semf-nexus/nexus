// Reading .zip and .tar, the same on a page and the server.
export type Unpacked = { path: string, bytes: () => Promise<Uint8Array<ArrayBuffer>> }
const LIMIT = 200e6

async function inflate(bytes: Uint8Array<ArrayBuffer>, format: 'deflate-raw' | 'gzip', limit = LIMIT): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader()
  const parts: Uint8Array[] = []; let size = 0
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { void reader.cancel(); throw new Error('That archive is too large') } parts.push(value) }
  const all = new Uint8Array(size); let i = 0
  for (const x of parts) { all.set(x, i); i += x.length }
  return all
}
export function unzip(all: Uint8Array<ArrayBuffer>): Unpacked[] {
  const v = new DataView(all.buffer, all.byteOffset, all.byteLength), out: Unpacked[] = []
  let end = all.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('That is not a zip file')
  let at = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0 && at + 46 <= all.length && v.getUint32(at, true) === 0x02014b50; n--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLength = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true)
    const path = new TextDecoder().decode(all.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    if (path.endsWith('/')) continue
    out.push({ path, bytes: async () => {
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), data = all.slice(from, from + size)
      if (method === 0) return data
      if (method === 8) return inflate(data, 'deflate-raw')
      throw new Error(`${path} is packed in a way that can't be read`)
    } })
  }
  return out
}
export async function untar(gz: Uint8Array<ArrayBuffer>): Promise<Unpacked[]> {
  const all = gz[0] === 0x1f && gz[1] === 0x8b ? await inflate(gz, 'gzip', LIMIT * 2) : gz
  const word = (i: number, n: number) => { const x = new TextDecoder().decode(all.subarray(i, i + n)); const z = x.indexOf('\0'); return z < 0 ? x : x.slice(0, z) }
  const out: Unpacked[] = []; let long = ''
  for (let i = 0; i + 512 <= all.length && all[i];) {
    const size = parseInt(word(i + 124, 12).trim() || '0', 8) || 0, kind = String.fromCharCode(all[i + 156]), from = i + 512
    const prefix = word(i + 345, 155), path = long || (prefix ? prefix + '/' : '') + word(i, 100)
    long = ''
    if (kind === 'L') long = word(from, size)
    else if (kind === 'x') long = /\d+ path=([^\n]+)\n/.exec(new TextDecoder().decode(all.subarray(from, from + size)))?.[1] ?? ''
    else if (kind === '0' || kind === '\0') out.push({ path, bytes: async () => all.slice(from, from + size) })
    i = from + Math.ceil(size / 512) * 512
  }
  return out
}
