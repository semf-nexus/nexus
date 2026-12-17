// Fetching what someone gave the address of. It never reaches this machine's own network: the address a name resolves to
// is checked, and it is that same address which is connected to; every redirect again.
import { createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { lookup } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import http from 'node:http'
import https from 'node:https'
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib'

const blocked = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(net, bits)
export const outside = (ip: string) => {
  const kind = isIP(ip)
  if (kind === 4) return !blocked.check(ip)
  // Only global unicast, without the ranges that carry an IPv4 address or are for documentation.
  if (kind === 6) { const x = ip.toLowerCase(); return /^[23][0-9a-f]{3}:/.test(x) && !/^(2002:|2001:(0{0,4}:|0?db8:))/.test(x) }
  return false
}

export type Got = { url: string, status: number, headers: http.IncomingHttpHeaders, body: Buffer, text: string }
type Options = { headers?: Record<string, string>, max?: number, timeout?: number, method?: string, body?: string, redirects?: number, accept?: RegExp
  /** Written there as it comes, unpacked as `gzip` says, instead of kept in memory. Then it may take long, as long as something comes. */
  to?: string, unpacked?: boolean, says?: (size: number) => void }

export async function get(address: string, o: Options = {}): Promise<Got> {
  const url = new URL(address)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || (url.port && !['80', '443', '8080', '8443'].includes(url.port))) throw new Error('Only web addresses can be fetched')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && !outside(host)) throw new Error('That address is not on the public web')
  const got = await new Promise<Got & { to?: string }>((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: o.method ?? 'GET', timeout: o.timeout ?? 15_000,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; NexusBot/1.0)', 'accept-encoding': 'gzip, deflate, br', accept: '*/*', ...o.headers },
      lookup: (name, options, done: any) => lookup(name, { ...options, all: true }, (error, all) => {
        if (error) return done(error)
        const ok = all.filter(x => outside(x.address))
        if (!ok.length) return done(new Error('That address is not on the public web'))
        options.all ? done(null, ok) : done(null, ok[0].address, ok[0].family)
      }),
    }, response => {
      const { statusCode: status = 0, headers } = response
      if (status >= 300 && status < 400 && headers.location) { response.destroy(); return resolve({ url: address, status, headers, body: Buffer.alloc(0), text: '', to: new URL(headers.location, url).href }) }
      if (o.accept && !o.accept.test(headers['content-type'] ?? '')) { response.destroy(); return resolve({ url: url.href, status, headers, body: Buffer.alloc(0), text: '' }) }
      const coding = headers['content-encoding']
      const unpack = coding === 'gzip' ? createGunzip() : coding === 'deflate' ? createInflate() : coding === 'br' ? createBrotliDecompress() : undefined
      const stream = unpack ? response.pipe(unpack) : response
      if (o.to && status < 400) {
        let size = 0, came = 0; response.on('data', (x: Buffer) => { came += x.length; o.says?.(came) })
        const count = new Transform({ transform(x: Buffer, _, done) { size += x.length; done(size > (o.max ?? 5e6) ? new Error(`That is too large: more than ${Math.round((o.max ?? 5e6) / 1e9)} GB`) : null, x) } })
        return void pipeline([response, ...unpack ? [unpack] : [], ...o.unpacked ? [createGunzip()] : [], count, createWriteStream(o.to)] as any).then(() => resolve({ url: url.href, status, headers, body: Buffer.alloc(0), text: '' }), reject)
      }
      const parts: Buffer[] = []; let size = 0
      stream.on('data', (x: Buffer) => { size += x.length; if (size > (o.max ?? 5e6)) { request.destroy(); reject(new Error('That is too large')) } else parts.push(x) })
      stream.on('end', () => { const body = Buffer.concat(parts); resolve({ url: url.href, status, headers, body, get text() { return body.toString('utf8') } }) })
      stream.on('error', reject); response.on('error', reject)
    })
    request.setTimeout(o.timeout ?? 15_000)
    const limit = setTimeout(() => request.destroy(new Error('That took too long')), o.to ? 36e5 : (o.timeout ?? 15_000) * 4)
    request.on('timeout', () => request.destroy(new Error('That took too long'))).on('error', reject).on('close', () => clearTimeout(limit))
    request.end(o.body)
  })
  if (!got.to) return got
  if ((o.redirects ?? 0) >= 5) throw new Error('Too many redirects')
  const same = new URL(got.to).origin === url.origin
  return get(got.to, { ...o, headers: same ? o.headers : without(o.headers), redirects: (o.redirects ?? 0) + 1 })
}
/** A token is for who it was given to, not for where they redirect. */
const without = (headers: Record<string, string> = {}) => Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'authorization'))
export const json = async <T = any>(url: string, o: Options = {}): Promise<T> => {
  const got = await get(url, o)
  if (got.status >= 400) throw new Error(`${new URL(url).hostname} answered ${got.status}`)
  return JSON.parse(got.text)
}
