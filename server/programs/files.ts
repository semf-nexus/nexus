// What is in files: their words, so that they are found and sorted like anything written here, how many pages they have and
// what those look like. Read once for every file, wherever it lies; what is read is kept below it.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { Worker } from 'node:worker_threads'
import { parent } from '../../ray/Location.ts'
import { typeOf } from '../../nexus/files.ts'
import type { Got } from '../reader.ts'
import type { File, FileAbout } from '../../nexus/Nexus.ts'
import { config, log } from '../config.ts'
import { get } from '../net.ts'
import { inLine, store } from '../programs.ts'

const { graph } = store, run = promisify(execFile)
const fileAt = (at: string) => { const x = graph.at(at).one?.value as File | undefined; return x && typeof x === 'object' && store.has(String(x.file)) ? x : undefined }

// ---- Pages as pictures, when the server has poppler's tools. Without, a browser shows a PDF its own way. ----
const folder = join(config.data, 'pages'), STEPS = [200, 480, 1000, 2000, 3200]
let tool: Promise<boolean> | undefined
const drawing = () => tool ??= run('pdftoppm', ['-v'], { timeout: 5000 }).then(() => true, () => { log('PDFs: install poppler-utils (apt install poppler-utils) and start again to see their pages. Until then a computer shows them its own way, and a phone only their words'); return false })
/** A page of a PDF as a picture about so wide. Made once, by a program of its own that is stopped when it takes long. */
export async function page(hash: string, n: number, wide: number): Promise<string | undefined> {
  if (!store.has(hash) || !(n >= 1 && n <= 20000) || !await drawing()) return
  const w = STEPS.find(x => x >= wide) ?? STEPS.at(-1)!, name = `${hash}-${Math.floor(n)}-${w}`, to = join(folder, name + '.jpg'); if (existsSync(to)) return to
  return inLine('pages ' + n % 3, async () => {
    if (existsSync(to)) return to
    mkdirSync(folder, { recursive: true }); const half = join(folder, '~' + name)
    try { await run('pdftoppm', ['-jpeg', '-jpegopt', 'quality=86', '-f', String(Math.floor(n)), '-l', String(Math.floor(n)), '-singlefile', '-scale-to-x', String(w), '-scale-to-y', '-1', join(config.data, 'files', hash), half], { timeout: 30_000, killSignal: 'SIGKILL' }); renameSync(half + '.jpg', to); return to }
    catch { rmSync(half + '.jpg', { force: true }); return undefined }
  })
}

/** A piece of a page that is larger than a picture of all of it can be: which one across and down, of a page so wide. */
const PIECE = 1024, WIDER = [6400, 12800, 25600]; let pieces = 0
export async function piece(hash: string, n: number, w: number, x: number, y: number): Promise<string | undefined> {
  if (!store.has(hash) || ![n, x, y].every(Number.isInteger) || n < 1 || n > 20000 || !WIDER.includes(w) || x < 0 || x * PIECE >= w || y < 0 || y > 400 || !await drawing()) return
  const dir = join(config.data, 'pages', 'pieces'), name = `${hash}-${n}-${w}-${x}-${y}`, to = join(dir, name + '.jpg'); if (existsSync(to)) return to
  return inLine('pieces ' + (x + y * 2) % 4, async () => {
    if (existsSync(to)) return to
    mkdirSync(dir, { recursive: true }); const half = join(dir, '~' + name)
    // They are quickly made again: only the latest are kept.
    if (pieces++ % 500 === 0) { const all = readdirSync(dir); if (all.length > 3000) for (const [f] of all.map(f => [f, statSync(join(dir, f)).mtimeMs] as const).sort((a, b) => a[1] - b[1]).slice(0, all.length - 2000)) rmSync(join(dir, f), { force: true }) }
    try { await run('pdftoppm', ['-jpeg', '-jpegopt', 'quality=88', '-f', String(n), '-l', String(n), '-singlefile', '-scale-to-x', String(w), '-scale-to-y', '-1', '-x', String(x * PIECE), '-y', String(y * PIECE), '-W', String(PIECE), '-H', String(PIECE), join(config.data, 'files', hash), half], { timeout: 30_000, killSignal: 'SIGKILL' }); renameSync(half + '.jpg', to); return to }
    catch { rmSync(half + '.jpg', { force: true }); return undefined }
  })
}

// ---- Reading them ----
/** As much as could be read of it in a minute. */
const inside = (path: string, name: string, type: string) => new Promise<Got | undefined>(done => {
  let got: Got | undefined; const w = new Worker(new URL('../reader.ts', import.meta.url), { workerData: { path, name, type }, resourceLimits: { maxOldGenerationSizeMb: 1024 } }), limit = setTimeout(() => void w.terminate(), 60_000)
  w.on('message', x => { got = x }).on('error', e => log('reading', type, 'failed:', (e as Error).message)).on('exit', () => { clearTimeout(limit); done(got) })
})
async function look(at: string) {
  const f = fileAt(at); if (!f) return
  const type = typeOf(String(f.name), String(f.type)), about: FileAbout = { of: f.file }; let words = '', cover: File | undefined
  if (/^(image|audio|video)\//.test(type) && type !== 'image/vnd.djvu' || f.size > 250e6) { }
  else {
    const path = join(config.data, 'files', f.file), got = await inside(path, f.name, type)
    Object.assign(about, got?.about); words = got?.words ?? ''
    if (got?.cover) cover = { file: store.save(got.cover.bytes), name: got.cover.name, type: got.cover.type, size: got.cover.bytes.length }
    if (type === 'application/pdf' && await drawing()) about.tried = true
    if (type === 'application/pdf' && await page(f.file, 1, 480)) { about.drawn = true; if (!about.pages) about.pages = Number(/Pages:\s+(\d+)/.exec((await run('pdfinfo', [path], { timeout: 10_000 }).catch(() => ({ stdout: '' }))).stdout)?.[1]) || undefined }
  }
  if (fileAt(at)?.file !== f.file) return // Another one by now.
  about.words = words.length
  store.commit(graph.set(at + '/about', JSON.parse(JSON.stringify(about))), ...cover ? [graph.set(at + '/cover', cover)] : graph.has(at + '/cover') ? [graph.drop(at + '/cover')] : [], ...words ? [graph.set(at + '/in/words', words)] : graph.has(at + '/in/words') ? [graph.drop(at + '/in')] : [])
}
let last: Promise<unknown> = Promise.resolve()
const queue = new Set<string>()
const soon = (at: string) => { if (queue.has(at)) return; queue.add(at); last = inLine('files', async () => { queue.delete(at); await look(at); await new Promise(f => setImmediate(f)) }).catch(e => log('file', at, 'failed:', e)) }
/** When every file there is now has been read. */
export const read = async () => { for (let now; now !== last;) { now = last; await now } }
const known = (at: string) => (graph.at(at + '/about').one?.value as FileAbout | undefined)?.of
store.follow(c => { if (c.at.endsWith('/file') && c.add?.some(x => (x.value as any)?.file)) { const f = fileAt(c.at); if (f && known(c.at) !== f.file) soon(c.at) } })
// Those that were here before anything read them.
const undrawn = (at: string) => { const x = graph.at(at + '/about').one?.value as FileAbout | undefined, f = fileAt(at); return !!x && !x.drawn && !x.tried && !!f && typeOf(String(f.name), String(f.type)) === 'application/pdf' }
setTimeout(async () => { const can_ = await drawing(); const walk = (at: string) => { for (const x of graph.children(at)) { const here = at ? `${at}/${x}` : x; if (x === 'file' && fileAt(here)) { if (!known(here) || undrawn(here) && can_) soon(here) } else if (x !== 'secret' && x !== 'discord') walk(here) } }; walk('') }, 4000).unref()

// ---- Papers one reads ----
const PDF = 60e6
/** Where a paper can be had by everyone: what its address leads to, arXiv, or an open copy that OpenAlex knows of. */
async function copies(url: string, doi?: string): Promise<string[]> {
  const out: string[] = [], arxiv = /arxiv\.org\/(?:abs|pdf|html)\/([\w.\/-]+?)(?:\.pdf|v\d+)?(?:[?#]|$)/i.exec(url)?.[1] ?? /10\.48550\/arxiv\.([\w.\/-]+)/i.exec(doi ?? url)?.[1]
  if (arxiv) out.push(`https://arxiv.org/pdf/${arxiv}`)
  if (/\.pdf(?:[?#]|$)/i.test(url)) out.push(url)
  if (doi && !arxiv) try {
    const x = JSON.parse((await get(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`)).text), places = [x.best_oa_location, ...x.locations ?? []].filter(p => p?.is_oa)
    for (const p of places) { const a = /arxiv\.org\/abs\/([\w.\/-]+)/.exec(p.landing_page_url ?? '')?.[1]; for (const u of [p.pdf_url, a && `https://arxiv.org/pdf/${a}`]) if (u && !out.includes(u)) out.push(u) }
  } catch {}
  return out.slice(0, 5)
}
/** The paper itself goes with what someone reads, when it is open to everyone. */
export async function paper(at: string, url: string, doi?: string) {
  if (graph.has(at + '/file') || !url) return
  for (const from of await copies(url, doi)) try {
    const got = await get(from, { max: PDF, timeout: 30_000 }); if (got.status >= 400 || got.body.subarray(0, 1024).indexOf('%PDF') < 0) continue
    if (!graph.has(at + '/title') || graph.has(at + '/file')) return
    const name = (String((graph.at(at + '/title').one?.value) ?? 'paper').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) || 'paper') + '.pdf'
    store.commit(graph.set(at + '/file', { file: store.save(got.body), name, type: 'application/pdf', size: got.body.length, from })); return
  } catch {}
}
// How many pages one has to go is how many there are.
store.follow(c => { const m = /^(@[^/]+\/reading\/[^/]+)\/file\/about$/.exec(c.at), n = (c.add?.[0]?.value as FileAbout | undefined)?.pages, type = m && fileAt(parent(c.at))?.type; if (m && n && type === 'application/pdf' && !graph.has(m[1] + '/of')) store.commit(graph.set(m[1] + '/of', n)) })
