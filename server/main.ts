import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import net from 'node:net'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, createReadStream } from 'node:fs'
import { join, normalize, extname } from 'node:path'
import { allows, mayCommit } from '../ray/Access.ts'
import { valid } from '../ray/Location.ts'
import type { File } from '../nexus/Nexus.ts'
import { config, log } from './config.ts'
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
    const parts: Buffer[] = []; let size = 0
    for await (const part of request) { size += part.length; if (size > 100e6) { end(response, 413, 'Files can be up to 100 MB'); request.destroy(); return } parts.push(part) }
    const type = String(request.headers['content-type'] ?? '').split(';')[0] || 'application/octet-stream'
    const value: File = { file: store.save(Buffer.concat(parts)), name: decodeURIComponent(String(request.headers['x-name'] ?? 'file')).slice(0, 200), type, size }
    store.commit({ ...store.graph.set(at, value), who: caller.me })
    return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  }
  const value = store.graph.at(at).one?.value as File | undefined
  if (!value?.file || !allows(store.graph, caller, at) || !store.has(String(value.file))) return end(response, 404)
  const type = String(value.type), shown = SHOWN.test(type), tag = `"${value.file}"`
  const name = encodeURIComponent(String(value.name))
  response.setHeader('content-security-policy', `sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:`)
  if (type === 'application/pdf') response.setHeader('content-security-policy', `default-src 'none'; object-src 'self'; plugin-types application/pdf; frame-ancestors 'self'`)
  response.setHeader('cache-control', 'private, no-cache')
  response.setHeader('etag', tag)
  if (request.headers['if-none-match'] === tag) { response.writeHead(304).end(); return }
  response.writeHead(200, { 'content-type': shown ? type : 'application/octet-stream', 'content-length': Number(value.size), 'content-disposition': `${shown ? 'inline' : 'attachment'}; filename*=UTF-8''${name}` })
  store.read(String(value.file)).pipe(response)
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
function pass(request: IncomingMessage, response: ServerResponse, url: URL) {
  const asset = url.pathname.startsWith('/_next') || url.pathname.startsWith('/__next') || (!url.pathname.startsWith('/@') && extname(url.pathname))
  const to = http.request(`http://localhost:${config.next}${asset ? request.url : '/'}`, { method: request.method, headers: { ...request.headers, host: `localhost:${config.next}` } }, from => { response.writeHead(from.statusCode!, from.headers); from.pipe(response) })
  to.on('error', () => end(response, 502, 'Next is still starting')); request.pipe(to)
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', config.url)
    guard(response)
    if (url.pathname.startsWith('/file/')) return await file(request, response, url)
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
  if (!config.dev) return void stream.destroy()
  const to = net.connect(config.next, 'localhost', () => {
    to.write(`GET ${request.url} HTTP/1.1\r\n` + request.rawHeaders.reduce((all, x, i) => i % 2 ? all + x + '\r\n' : all + x + ': ', '') + '\r\n')
    to.write(head); stream.pipe(to).pipe(stream)
  })
  to.on('error', () => stream.destroy()); stream.on('error', () => to.destroy())
})
server.listen(config.port, config.host, () => log(`${config.url}${config.dev ? ' (development)' : ''}`))
process.on('uncaughtException', e => log('uncaught:', e))
process.on('unhandledRejection', e => log('unhandled:', e))
