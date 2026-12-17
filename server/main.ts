import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import net from 'node:net'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, createReadStream } from 'node:fs'
import { join, normalize, extname } from 'node:path'
import { allows, mayCommit } from '../ray/Access.ts'
import { valid } from '../ray/Location.ts'
import type { File } from '../nexus/Nexus.ts'
import { typeOf } from '../nexus/files.ts'
import { zip } from './zip.ts'
import { page as page_, piece } from './programs/files.ts'
import { config, exposed, log } from './config.ts'
import { store } from './programs.ts'
import { sessionOf, open, login, forget } from './Auth.ts'
import { Socket } from './Socket.ts'
import { Connection } from './Connection.ts'
import './programs/index.ts'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json' }
/** Shown by a browser as what they are; anything else is only downloaded. */
const SHOWN = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml)|application\/pdf|audio\/[\w.+-]+|video\/[\w.+-]+|text\/plain)$/

const page = !config.dev && existsSync('out/index.html') ? readFileSync('out/index.html', 'utf8') : ''
const inline = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => `'sha256-${createHash('sha256').update(x[1]).digest('base64')}'`)
const POLICY = [
  `default-src 'self'`, `script-src 'self' ${config.dev ? `'unsafe-inline' 'unsafe-eval'` : inline.join(' ')}`, `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' https: data: blob:`, `media-src 'self' https:`, `frame-src 'self' https:`,
  // A page may ask a model on its visitor's own machine.
  `connect-src 'self' ${config.url.replace(/^http/, 'ws')} http://localhost:* http://127.0.0.1:*`,
  `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`,
].join('; ')
const guard = (response: ServerResponse) => {
  response.setHeader('content-security-policy', POLICY)
  response.setHeader('x-content-type-options', 'nosniff')
  response.setHeader('referrer-policy', 'strict-origin-when-cross-origin')
  if (config.url.startsWith('https:')) response.setHeader('strict-transport-security', 'max-age=31536000')
}
const ours = (request: IncomingMessage) => request.headers.origin === config.url
const end = (response: ServerResponse, status: number, text = '') => { response.writeHead(status, { 'content-type': 'text/plain' }).end(text) }

async function file(request: IncomingMessage, response: ServerResponse, url: URL) {
  const at = url.pathname.slice('/file/'.length).split('/').map(decodeURIComponent).join('/')
  const session = sessionOf(request)
  if (!valid(at)) return end(response, 404)
  const caller = session?.caller ?? { names: new Set(['@public']) }
  if (request.method === 'POST') {
    if (!ours(request)) return end(response, 403, 'Not from here')
    const commit = store.graph.set(at, null)
    if (!mayCommit(store.graph, caller, commit)) return end(response, 403, 'You can\'t change this')
    const got = await store.receive(request, 500e6); if (!got) { end(response, 413, 'Files can be up to 500 MB'); request.destroy(); return }
    const name = decodeURIComponent(String(request.headers['x-name'] ?? 'file')).slice(0, 200), type = typeOf(name, String(request.headers['content-type'] ?? '').split(';')[0])
    const value: File = { file: got.file, name, type, size: got.size }
    store.commit({ ...store.graph.set(at, value), who: caller.me })
    return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  }
  const value = store.graph.at(at).one?.value as File | undefined
  if (!value?.file || !allows(store.graph, caller, at) || !store.has(String(value.file))) return end(response, 404)
  const type = String(value.type), shown = SHOWN.test(type) && !url.searchParams.has('download'), tag = `"${value.file}"`
  const name = encodeURIComponent(String(value.name))
  response.setHeader('content-security-policy', `sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:`)
  if (type === 'application/pdf') response.setHeader('content-security-policy', `default-src 'none'; object-src 'self'; plugin-types application/pdf; frame-ancestors 'self'`)
  response.setHeader('cache-control', 'private, no-cache')
  // One page of it, as a picture.
  const n = Number(url.searchParams.get('page'))
  if (n) { const q = (k: string) => Number(url.searchParams.get(k)), at = type !== 'application/pdf' ? undefined : url.searchParams.has('x') ? await piece(String(value.file), n, q('w'), q('x'), q('y')) : await page_(String(value.file), n, q('w') || 1000); if (!at) return end(response, 404); response.setHeader('cache-control', 'private, max-age=86400'); response.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': statSync(at).size }); return void createReadStream(at).pipe(response) }
  response.setHeader('etag', tag)
  if (request.headers['if-none-match'] === tag) { response.writeHead(304).end(); return }
  response.setHeader('accept-ranges', 'bytes')
  // Part of it: what plays sound and video asks for where one goes to.
  const part = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? ''), size = Number(value.size); let start = 0, last = size - 1
  if (part && (part[1] || part[2])) { if (part[1]) { start = +part[1]; if (part[2]) last = Math.min(last, +part[2]) } else start = Math.max(0, size - +part[2]); if (start > last) { response.setHeader('content-range', `bytes */${size}`); return end(response, 416) } response.setHeader('content-range', `bytes ${start}-${last}/${size}`) }
  response.writeHead(part ? 206 : 200, { 'content-type': shown ? type : 'application/octet-stream', 'content-length': last - start + 1, 'content-disposition': `${shown ? 'inline' : 'attachment'}; filename*=UTF-8''${name}` })
  if (!size) return void response.end()
  store.read(String(value.file), { start, end: last }).pipe(response)
}
/** Everything in an import as files in folders again, the way it came: notes as they are here now, and the files as they were. */
async function archive(request: IncomingMessage, response: ServerResponse, url: URL) {
  const at = url.pathname.slice('/zip/'.length).split('/').map(decodeURIComponent).join('/'), caller = sessionOf(request)?.caller ?? { names: new Set(['@public']) }
  if (!valid(at) || !/^@[^/]+\/notes\/[^/]+$/.test(at) || !allows(store.graph, caller, at + '/title')) return end(response, 404)
  const { graph } = store, one = (x: string) => graph.at(x).one?.value, used = new Set<string>(), name = String(one(at + '/title') ?? 'Notes').replace(/[\\/:*?"<>|]+/g, ' ')
  response.writeHead(200, { 'content-type': 'application/zip', 'cache-control': 'no-store', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}.zip` })
  const all = function* () {
    for (const id of graph.children(at + '/pages')) {
      const here = `${at}/pages/${id}`; if (!allows(graph, caller, here + '/content/text')) continue
      const file = one(here + '/content/file') as File | undefined, text = graph.at(here + '/content/text').map(e => String(e.value)).values.join('\n\n'), own = String(one(here + '/path') ?? ''), title = String(one(here + '/title') ?? id)
      // What came from a site or from Notion has no file name of its own.
      let path = (/^[\w-]+:|^\/|^[0-9a-f-]{32,36}(\/|$)/.test(own) || !own ? title.replace(/[\\/:*?"<>|]+/g, ' ') : own).split('/').filter(x => x && x !== '..' && x !== '.').join('/').slice(0, 400) || id
      if (!file && !/\.(md|markdown|mdx|txt|org|rst)$/i.test(path)) path = path.replace(/\.html?$/i, '') + '.md'
      for (let n = 2, was = path; used.has(path.toLowerCase()); n++) path = was.replace(/(\.\w+)?$/, x => ` ${n}${x}`)
      used.add(path.toLowerCase()); const when = Number(one(here + '/when')) || undefined
      if (file) { if (store.has(String(file.file))) yield { path, when, bytes: () => store.bytes(String(file.file)) } } else yield { path, when, bytes: () => Buffer.from(text) }
    }
  }
  for (const part of zip(all())) if (!response.write(part)) { if (response.destroyed) return; await Promise.race([once(response, 'drain'), once(response, 'close')]); if (response.destroyed) return }
  response.end()
}

function still(request: IncomingMessage, response: ServerResponse, url: URL) {
  const path = normalize(decodeURIComponent(url.pathname)), at = join('out', path)
  if (path !== '/' && !path.includes('..') && !path.startsWith('/@') && extname(path) && existsSync(at) && statSync(at).isFile()) {
    response.writeHead(200, { 'content-type': TYPES[extname(at)] ?? 'application/octet-stream', 'cache-control': path.startsWith('/_next/static/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600' })
    return void createReadStream(at).pipe(response)
  }
  if (path.startsWith('/_next/')) return end(response, 404)
  if (!page) return end(response, 503, 'Run `npm run build` first, or `npm run dev`')
  // One compiled page; what it shows is read from its address.
  response.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' }).end(page)
}
/** In development pages come from Next, through here, so that everything has one origin. */
const tool = (path: string) => { try { path = decodeURIComponent(path) } catch { return true } return /\/(_next\/+mcp|__next(?!js_font\/))/.test(path) }
/** Next only talks to pages of its own address: what is from here is, to it. */
const asNext = (request: IncomingMessage) => { const { referer, ...rest } = request.headers; return { ...rest, host: `localhost:${config.next}`, ...ours(request) && { origin: `http://localhost:${config.next}` } } }
function pass(request: IncomingMessage, response: ServerResponse, url: URL) {
  // Its tools (opening an editor, restarting) are not for others.
  if (exposed && (tool(url.pathname) || !/^(GET|HEAD)$/.test(request.method!))) return end(response, 404)
  const asset = url.pathname.startsWith('/_next') || url.pathname.startsWith('/__next') || (!url.pathname.startsWith('/@') && extname(url.pathname))
  const to = http.request(`http://localhost:${config.next}${asset ? url.pathname + url.search : '/'}`, { method: request.method, headers: asNext(request) }, from => { response.writeHead(from.statusCode!, from.headers); from.pipe(response) })
  to.on('error', () => end(response, 502, 'Next is still starting')); request.pipe(to)
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', config.url)
    guard(response)
    if (url.pathname.startsWith('/file/')) return await file(request, response, url)
    if (url.pathname.startsWith('/zip/')) return await archive(request, response, url)
    if (url.pathname === '/session') { if (!sessionOf(request)) open(response); return void response.writeHead(204, { 'cache-control': 'no-store' }).end() }
    if (url.pathname.startsWith('/login/')) return await login(request, response, url)
    if (url.pathname === '/logout' && request.method === 'POST' && ours(request)) {
      const session = sessionOf(request); if (session) { forget(session); for (const c of [...open_]) if (c.session === session) c.close() }
      open(response); return void response.writeHead(204).end()
    }
    config.dev ? pass(request, response, url) : still(request, response, url)
  } catch (e) { log('request failed:', e); if (!response.headersSent) end(response, e instanceof URIError ? 400 : 500) }
})
const open_ = new Set<{ session: unknown, close(): void }>()
server.on('upgrade', (request, stream, head) => {
  if (request.url === '/ray') {
    const session = sessionOf(request)
    // Another site's page can't speak as whoever visits it.
    if (!ours(request) || !session || !request.headers['sec-websocket-key']) return void stream.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const socket = new Socket(request, stream, head), connection = new Connection(socket, session)
    const entry = { session, close: () => socket.close() }; open_.add(entry)
    const closed = socket.onclose; socket.onclose = () => { open_.delete(entry); closed() }
    return void connection
  }
  if (!config.dev || exposed && (!ours(request) || !/^\/_next\/hmr(\?|$)/.test(request.url ?? ''))) return void stream.destroy()
  const to = net.connect(config.next, 'localhost', () => {
    to.write(`GET ${request.url} HTTP/1.1\r\n` + Object.entries(asNext(request)).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n')
    to.write(head); stream.pipe(to).pipe(stream)
  })
  to.on('error', () => stream.destroy()); stream.on('error', () => to.destroy())
})
server.on('error', (e: NodeJS.ErrnoException) => { log(e.code === 'EADDRINUSE' ? `Port ${config.port} is already used by something else: stop that, or set another PORT` : e.code === 'EACCES' ? `Port ${config.port} is not allowed: below 1024 is only for root` : e); process.exit(1) })
server.listen(config.port, config.host, () => log(config.dev ? `Open ${config.url} (development)` : `Open ${config.url} (listening on ${config.host}:${config.port})`))
process.on('uncaughtException', e => log('uncaught:', e))
process.on('unhandledRejection', e => log('unhandled:', e))
if (exposed) {
  log('Others can reach this, and log in as anyone: nothing in it is private')
  if (/^https?:\/\/(localhost|127\.)/.test(config.url)) log('PUBLIC_URL has to be the address in the browser, or nothing can connect')
}
