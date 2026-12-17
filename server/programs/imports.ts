// Bringing in what people already have. Every source ends as the same thing: an import with pages. Files on someone's own
// computer (an Obsidian vault, exports) are read by their page, which writes the same; that ends with `indexed`.
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync, rmSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { allows, mayCommit } from '../../ray/Access.ts'
import { commits, ref } from '../../ray/Ray.ts'
import type { Commit } from '../../ray/Graph.ts'
import { uuid, valid } from '../../ray/Location.ts'
import { entries } from '../../nexus/archive.ts'
import { finder } from '../../nexus/links.ts'
import { fromHtml, htmlNote, isHidden, isImage, isNote, isPage, isPart, mark, parse, picturesIn } from '../../nexus/notes.ts'
import { isDocument, typeOf } from '../../nexus/files.ts'
import type { From as Was } from '../../nexus/Nexus.ts'
import { config, log } from '../config.ts'
import { get } from '../net.ts'
import { can, inLine, quiet, ray, store, text } from '../programs.ts'
import { organise } from './topics.ts'
import { read } from './files.ts'
import { value } from './search.ts'

const { graph } = store
/** `same`: it is there, and didn't change since the stamp it had. */
export type Page = { path: string, stamp?: string, same?: boolean, title?: string, text?: string, tags?: string[], url?: string, when?: number, folder?: string, links?: string[], file?: { bytes: Uint8Array, name: string, type: string } }
export const pageId = (path: string) => createHash('sha1').update(path).digest('hex').slice(0, 16)
const wait = (ms: number) => new Promise(f => setTimeout(f, ms))
/** When what is seen in an import becomes more, those that are there are read again. */
const READS = 2
/** So many files of a program are still shown one by one, as those of a folder are. */
const CODE = 4000
const LARGEST = 100e6, UNPACKED = 8e9, NOTEBOOK = /\.(nb|cdf|ipynb|tldr|excalidraw|canvas)$/i, named = (path: string) => path.split('/').pop()!

type Source = {
  pages: AsyncIterable<Page> | Iterable<Page>, title: string, revision?: string
  /** Not all there is: what isn't in it may still exist. */
  partial?: boolean
  /** All paths there are, when that is known beforehand: something new that is the same as what is gone was moved. */
  paths?: string[]
  /** Whether something that wasn't in it really is gone. */
  gone?: (path: string) => Promise<boolean>
}
type From = (source: string, token: string | undefined, before: string | undefined, stamp: (path: string) => string | undefined, say: (doing: string) => void) => Promise<Source | undefined>

const HOSTS: Record<string, (path: string) => string> = {
  'github.com': p => `https://api.github.com/repos/${p}/tarball`,
  'gitlab.com': p => `https://gitlab.com/api/v4/projects/${encodeURIComponent(p)}/repository/archive.tar.gz`,
  'codeberg.org': p => `https://codeberg.org/${p}/archive/HEAD.tar.gz`,
}
/** What a repository is at now, asked the way git does: the same everywhere, and little when nothing changed. */
async function head(host: string, path: string, token?: string): Promise<string | undefined> {
  const name = host === 'gitlab.com' ? 'oauth2' : 'x-access-token'
  const got = await get(`https://${host}/${path}.git/info/refs?service=git-upload-pack`, { max: 30e6, headers: token ? { authorization: 'Basic ' + Buffer.from(`${name}:${token}`).toString('base64') } : {} }).catch(() => undefined)
  return got && got.status < 400 ? /\b([0-9a-f]{40,64}) HEAD\b/.exec(got.text.slice(0, 2000))?.[1] : undefined
}
/** Notion, as one of its integrations sees it. */
const notion = (token: string) => {
  const call = async (path: string, body?: object): Promise<any> => {
    await wait(350)
    const data = body && JSON.stringify(body)
    const got = await get('https://api.notion.com/v1' + path, { method: data ? 'POST' : 'GET', body: data, timeout: 30_000, max: 20e6, headers: { authorization: `Bearer ${token}`, 'notion-version': '2022-06-28', ...data ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) } : {} } })
    if (got.status === 429) { await wait(1000 * Math.min(60, Number(got.headers['retry-after']) || 5)); return call(path, body) }
    if (got.status >= 400) throw Object.assign(new Error(got.status === 401 ? 'Notion doesn\'t accept that token' : `Notion answered ${got.status}`), { status: got.status })
    return JSON.parse(got.text)
  }
  const pages = async (most = Infinity) => {
    const all: any[] = []; let cursor: string | undefined
    do { const got = await call('/search', { filter: { property: 'object', value: 'page' }, page_size: 100, ...cursor ? { start_cursor: cursor } : {} }); all.push(...got.results); cursor = got.has_more ? got.next_cursor : undefined } while (cursor && all.length < most)
    return { all: all.filter(p => !p.archived && !p.in_trash), more: !!cursor }
  }
  /** Where each page was: the pages and databases it is in, by name. */
  const folders = async (all: any[]) => {
    const held: any[] = []; let cursor: string | undefined; do { const got = await call('/search', { filter: { property: 'object', value: 'database' }, page_size: 100, ...cursor ? { start_cursor: cursor } : {} }); held.push(...got.results); cursor = got.has_more ? got.next_cursor : undefined } while (cursor)
    const name = (x: any) => ((x.object === 'database' ? x.title : (Object.values(x.properties ?? {}) as any[]).find(p => p.type === 'title')?.title) ?? []).map((t: any) => t.plain_text).join('').replaceAll('/', ' ').trim() || 'Untitled'
    const byId = new Map([...all, ...held].map(x => [x.id, x])), up = (x: any) => byId.get(x.parent?.page_id ?? x.parent?.database_id)
    return (p: any) => { const out: string[] = []; for (let x = up(p); x && out.length < 8; x = up(x)) out.unshift(name(x)); return out.join('/') }
  }
  return { call, pages, folders }
}
const sources: Record<string, From> = {
  async repository(source, token, before, _, say) {
    const url = new URL(/^[\w.-]+\/[\w.-]+$/.test(source) ? `https://github.com/${source}` : source)
    const path = url.pathname.split('/').filter(Boolean).slice(0, url.hostname === 'gitlab.com' ? 9 : 2).join('/').replace(/\.git$/, '')
    const archive = Object.hasOwn(HOSTS, url.hostname) && HOSTS[url.hostname]
    if (!archive || !path.includes('/')) throw new Error(`Repositories on ${Object.keys(HOSTS).join(', ')} can be imported`)
    const now = await head(url.hostname, path, token), same = now && 'git:' + now
    if (same && same === before) return
    // Through the disk: a repository may be far larger than what there is of memory.
    const half = join(config.data, 'files', '~' + randomBytes(12).toString('hex')), room = await statfs(config.data).then(x => x.bavail * x.bsize, () => Infinity); let told = Date.now(), open: number | undefined
    const close = () => { if (open !== undefined) closeSync(open); open = undefined; rmSync(half, { force: true }) }
    try {
      const got = await get(archive(path), { to: half, unpacked: true, max: Math.min(UNPACKED, room * 0.6), timeout: 60_000, headers: token ? { authorization: `Bearer ${token}` } : {}, says: n => { if (Date.now() - told > 1500) { told = Date.now(); say(`${Math.round(n / 1e6)} MB downloaded`) } } })
      if (got.status >= 400) throw new Error(got.status === 404 ? 'There is no such repository, or it is private: give a token that can read it' : `${url.hostname} answered ${got.status}`)
      const tar = open = openSync(half, 'r')
      const files = entries((from, size) => { const x = new Uint8Array(size); for (let n = 0; n < size;) { const more = readSync(tar, x, n, size - n, from + n); if (!more) break; n += more } return x }, fstatSync(tar).size).map(x => ({ ...x, path: x.path.split('/').slice(1).join('/') })).filter(x => !isHidden(x.path))
      // The same as a folder on someone's computer would be, unless it is a very large program.
      const kept = (p: string) => isPage(p) || isImage(p) || isDocument(p) || NOTEBOOK.test(p), all = files.filter(f => !kept(f.path)).length <= CODE
      let revision = same
      if (!revision) { const hash = createHash('sha1'); for (const f of files) hash.update(f.path).update(await f.bytes()); revision = hash.digest('hex'); if (revision === before) return void close() }
      return { title: path, revision, paths: files.map(f => f.path), pages: (async function* () {
        try {
          for (const f of files) {
            if (isNote(f.path)) { if (f.size < LARGEST) yield { path: f.path, text: new TextDecoder().decode(await f.bytes()) } }
            else if (isPage(f.path)) { if (f.size < 5e6) yield { path: f.path, ...htmlNote(f.path, new TextDecoder().decode(await f.bytes())) } }
            else if ((all || kept(f.path)) && f.size < LARGEST) yield { path: f.path, file: { bytes: await f.bytes(), type: typeOf(f.path), name: named(f.path) } }
          }
        } finally { close() }
      })() }
    } catch (e) { close(); throw e }
  },
  async website(source, _token, _before, stamp) {
    const start = new URL(/^https?:\/\//.test(source) ? source : `https://${source}`)
    const robots = await get(start.origin + '/robots.txt').then(x => x.status === 200 ? x.text : '', () => '')
    const closed = /user-agent:\s*\*([\s\S]*?)(?=user-agent:|$)/i.exec(robots)?.[1].match(/^\s*disallow:\s*\S+/gim)?.map(x => x.split(/:\s*/)[1].trim()) ?? []
    const first = await get(start.href, { accept: /html/ })
    if (first.status >= 400 || !first.text) throw new Error(`${start.hostname} ${first.status >= 400 ? `answered ${first.status}` : 'is not a page'}`)
    const origin = new URL(first.url).origin
    return { title: fromHtml(first.text, first.url).title || start.hostname, gone: async path => [404, 410].includes((await get(path).catch(() => undefined))?.status ?? 0), pages: (async function* () {
      const queue = [first.url], seen = new Set(queue), files: string[] = []
      const sitemap = await get(origin + '/sitemap.xml').then(x => x.status === 200 ? x.text : '', () => '')
      const add = (x: string) => { try { const u = new URL(x); u.hash = ''; if (u.origin === origin && isDocument(u.pathname) && !isImage(u.pathname)) { if (!files.includes(u.href) && files.length < 200 && !closed.some(c => u.pathname.startsWith(c))) files.push(u.href); return } if (u.origin === origin && !seen.has(u.href) && seen.size < 1500 && !closed.some(c => u.pathname.startsWith(c)) && !/\.(png|jpe?g|gif|svg|webp|zip|pdf|mp[34]|css|js|xml|ico)$/i.test(u.pathname)) { seen.add(u.href); queue.push(u.href) } } catch {} }
      for (const m of sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) add(m[1])
      for (let n = 0, at = 0; at < queue.length && n < 200; at++) {
        try {
          const got = at === 0 ? first : await get(queue[at], { accept: /html/ })
          if (got.status >= 400 || !got.text) continue
          const page = fromHtml(got.text, got.url); page.links.forEach(add); n++
          yield { path: new URL(got.url).pathname, title: page.title, text: page.text, url: got.url, ...at === 0 ? { links: [...new Set(page.links)].filter(x => x.startsWith(origin)).slice(0, 300) } : {} }
        } catch (e) { log('website:', queue[at], (e as Error).message) }
        await wait(150)
      }
      // The papers, books and other files its pages lead to.
      for (const url of files) {
        const path = new URL(url).pathname, name = decodeURIComponent(named(path)), had = stamp(path)
        try {
          const got = await get(url, { max: LARGEST, timeout: 30_000, headers: had ? had.startsWith('"') || had.startsWith('W/') ? { 'if-none-match': had } : { 'if-modified-since': had } : {} })
          if (got.status === 304) yield { path, same: true }
          else if (got.status < 400 && !/html/.test(got.headers['content-type'] ?? '')) yield { path, url, stamp: String(got.headers.etag ?? got.headers['last-modified'] ?? '').slice(0, 100), file: { bytes: got.body, type: typeOf(name, (got.headers['content-type'] ?? '').split(';')[0]), name } }
        } catch (e) { log('website:', url, (e as Error).message); if (had) yield { path, same: true } }
        await wait(150)
      }
    })() }
  },
  async feed(source) {
    let got = await get(/^https?:\/\//.test(source) ? source : `https://${source}`)
    if (!/<(rss|feed|rdf)/i.test(got.text.slice(0, 2000))) {
      const link = /<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i.exec(got.text)?.[0], to = link && /href=["']([^"']+)/.exec(link)?.[1]
      if (!to) throw new Error('There is no feed there')
      got = await get(new URL(to, got.url).href)
    }
    const part = (x: string, name: string) => (new RegExp(`<${name}\\b[^>]*>(?:\\s*<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>\\s*)?</${name}>`, 'i').exec(x)?.[1] ?? '').trim()
    return { title: fromHtml(`<title>${part(got.text, 'title')}</title>`).title, partial: true, pages: [...got.text.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map(([x]) => {
      const url = part(x, 'link') || /<link[^>]+href=["']([^"']+)/.exec(x)?.[1] || '', html = part(x, 'content:encoded') || part(x, 'content') || part(x, 'description') || part(x, 'summary')
      return { path: url || part(x, 'title'), url, when: Date.parse(part(x, 'pubDate') || part(x, 'published') || part(x, 'updated')), title: fromHtml(`<title>${part(x, 'title')}</title>`).title, text: fromHtml(/&lt;/.test(html) ? fromHtml(html).text : html, url).text }
    }) }
  },
  async notion(_, token, _before, stamp) {
    if (!token) throw new Error('Notion needs the token of an integration your pages are shared with')
    const { call, pages, folders } = notion(token)
    const rich = (x: any[] = []) => x.map(t => { let s = t.plain_text ?? ''; const a = t.annotations ?? {}; if (a.code) s = `\`${s}\``; if (a.bold) s = `**${s}**`; if (a.italic) s = `*${s}*`; return t.href ? `[${s}](${t.href})` : s }).join('')
    // Files that lie at Notion itself have an address for an hour: they are brought along.
    type Held = { path: string, name: string, url: string }
    const blocks = async (page: string, held: Held[], id = page, level = 0): Promise<string> => {
      const out: string[] = []; let cursor = ''
      do {
        const got = await call(`/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`)
        for (const b of got.results) {
          const x = b[b.type] ?? {}, t = rich(x.rich_text), pad = '  '.repeat(level)
          if (['image', 'file', 'pdf', 'video', 'audio'].includes(b.type)) {
            const url = String(x.file?.url ?? x.external?.url ?? ''), name = String(x.name || (() => { try { return decodeURIComponent(named(new URL(url).pathname)) } catch { return '' } })() || b.type).replace(/[\[\]|#\/]/g, ' '), said = rich(x.caption)
            if (x.type === 'file' && url) { const path = `${page}/${b.id}/${name}`; held.push({ path, name, url }); out.push(`![[${path}]]`) } else if (url) out.push(b.type === 'image' ? `![](${url})` : `[${name}](${url})`)
            if (said) out.push(`*${said}*`); continue
          }
          const line = ({ heading_1: `# ${t}`, heading_2: `## ${t}`, heading_3: `### ${t}`, bulleted_list_item: `${pad}- ${t}`, numbered_list_item: `${pad}1. ${t}`, to_do: `${pad}- [${x.checked ? 'x' : ' '}] ${t}`, quote: `> ${t}`, callout: `> ${t}`, code: `\`\`\`${x.language ?? ''}\n${t}\n\`\`\``, divider: '---', child_page: `[[${b.id}|${String(x.title).replace(/[\[\]|]/g, ' ')}]]`, child_database: `**${x.title}**`, equation: `$$${x.expression}$$`, bookmark: x.url, embed: x.url } as Record<string, string>)[b.type] ?? t
          if (line && !line.endsWith('()')) out.push(line)
          if (b.has_children && b.type !== 'child_page' && level < 4) out.push(await blocks(page, held, b.id, level + 1))
        }
        cursor = got.has_more ? got.next_cursor : ''
      } while (cursor)
      return out.join(level ? '\n' : '\n\n')
    }
    const { all, more } = await pages(20_000), who = await call('/users/me').catch(() => undefined)
    if (!all.length) throw new Error('That integration sees no pages: in Notion, share pages with it first')
    const folder = await folders(all).catch(() => () => '')
    return { title: who?.bot?.workspace_name || 'Notion', partial: more, pages: (async function* () {
      for (const p of all) {
        // Notion says when in whole minutes: what changed just now may change again without it showing.
        const edited = String(p.last_edited_time ?? ''), settled = Date.now() - Date.parse(edited) > 120_000
        if (edited && stamp(p.id) === edited) { yield { path: p.id, same: true, folder: folder(p) }; continue }
        const properties = Object.values(p.properties ?? {}) as any[], title = rich(properties.find(x => x.type === 'title')?.title) || 'Untitled', held: Held[] = [], body = await blocks(p.id, held)
        for (const x of properties) if (x.type === 'files') for (const f of x.files ?? []) if (f.file?.url) held.push({ path: `${p.id}/${x.id}/${f.name}`, name: f.name, url: f.file.url })
        yield { path: p.id, title, url: p.url, folder: folder(p), when: Date.parse(p.created_time), stamp: settled ? edited : '', text: body + held.filter(h => !body.includes(h.path)).map(h => `\n\n![[${h.path}]]`).join(''), tags: properties.filter(x => x.type === 'multi_select').flatMap(x => x.multi_select.map((t: any) => t.name)) }
        for (const h of held) try { const got = await get(h.url, { max: LARGEST, timeout: 30_000 }); if (got.status < 400) yield { path: h.path, folder: [folder(p), title.replaceAll('/', ' ')].filter(Boolean).join('/'), when: Date.parse(p.created_time), file: { bytes: got.body, type: typeOf(h.name, (got.headers['content-type'] ?? '').split(';')[0]), name: h.name } } } catch (e) { log('notion:', (e as Error).message); yield { path: h.path, same: true } }
      }
    })(), gone: async path => { if (path.includes('/')) return true; try { const p = await call('/pages/' + path); return !!(p.archived || p.in_trash) } catch (e) { return (e as any).status === 404 } } }
  },
}

/** Which page is which, while a source is gone through. Something that was moved stays what it was. */
class Pages {
  private ids = new Map<string, string>()
  private texts = new Map<string, string[]>()
  readonly at: string
  readonly paths: Set<string> | undefined
  constructor(at: string, paths?: Iterable<string>) {
    this.at = at; this.paths = paths && new Set(paths)
    for (const id of graph.children(at + '/pages')) {
      const path = value(`${at}/pages/${id}/path`)[0], text = was(`${at}/pages/${id}`).text
      if (path === undefined) continue
      this.ids.set(path, id); if (text) this.texts.set(text, [...this.texts.get(text) ?? [], path])
    }
  }
  below(path: string) { return [...this.ids.keys()].filter(x => x.startsWith(path + '/')) }
  known(path: string) { return this.ids.get(path) }
  stamp(path: string) { const id = this.ids.get(path); return id && was(`${this.at}/pages/${id}`).stamp }
  id(path: string, text = ''): string {
    const had = this.ids.get(path); if (had) return had
    const from = this.paths && text.length > 20 ? this.texts.get(mark(text))?.find(x => !this.paths!.has(x) && this.ids.has(x)) : undefined
    let id = from && this.ids.get(from)!
    if (from) this.ids.delete(from)
    for (let n = 0; !id || (!from && graph.has(`${this.at}/pages/${id}/path`)); n++) id = pageId(n ? `${path}\n${n}` : path)
    this.ids.set(path, id); return id
  }
  /** What is here and isn't in these. */
  without(seen: Set<string>) { return [...this.ids].filter(([path]) => !seen.has(path)) }
}
const was = (here: string) => (graph.at(here + '/from').one?.value ?? {}) as Was
/** Written here, since it came from elsewhere. */
const edited = (here: string) => { const from = was(here).text; return from !== undefined && graph.at(here + '/content/text').some(e => mark(text(e.value)) !== from) }

/** When a note is of: what it says itself, or else when it was made or last changed. */
function dated(title: string, fields: Record<string, string>, page: Page): number | undefined {
  const own = /(?:19|20)\d\d-\d\d-\d\d/.exec(fields.date ?? fields.created ?? '')?.[0] ?? /(?:19|20)\d\d-(?:0\d|1[0-2])-(?:[0-2]\d|3[01])/.exec(title)?.[0] ?? fields.date ?? fields.created, x = own ? Date.parse(own) : NaN
  return Number.isFinite(x) ? x : page.when && Number.isFinite(page.when) ? page.when : undefined
}
/** A page as it is now where it came from. What someone changed here stays: if it changed there as well, both are here. Gives whether anything did. */
export function write(pages: Pages, page: Page): boolean {
  const owner = pages.at.split('/')[0], parsed = page.file ? undefined : parse(page.path, page.text ?? ''), body = parsed?.text.slice(0, 1e6) ?? ''
  const here = `${pages.at}/pages/${pages.id(page.path, body)}`, before = was(here), list: Commit[] = []
  const title = page.file?.name || page.title || parsed!.title, titles = value(here + '/title')
  if (!titles.length || ((before.title === undefined || titles.includes(before.title)) && !titles.includes(title))) list.push(graph.set(here + '/title', title))
  list.push(...commits(graph, here, { path: page.path, url: page.url, folder: page.folder || undefined, when: parsed ? dated(title, parsed.fields, page) : page.when || undefined }))
  if (page.file) {
    list.push(...commits(graph, here + '/content', { file: { file: store.save(page.file.bytes), name: page.file.name, type: page.file.type, size: page.file.bytes.length } }), ...commits(graph, here, { from: { title, ...page.stamp ? { stamp: page.stamp } : {} } }))
    if (list.length) store.commit(...list)
    return list.length > 0
  }
  const now = mark(body), at = here + '/content/text', entries = graph.at(at), tags = [...new Set([...parsed!.tags, ...(page.tags ?? []).map(x => x.toLowerCase().replace(/\s+/g, '-'))])]
  if (now !== before.text && !entries.some(e => e.value === body)) {
    const old = before.text === undefined ? undefined : entries.where(e => mark(text(e.value)) === before.text).one
    list.push(before.text === undefined || entries.none ? graph.set(at, body) : { ...graph.add(at, body), ...old ? { remove: [old.id] } : {} })
  }
  for (const t of tags) if (!before.tags?.includes(t) && !graph.at(here + '/tags').some(e => e.value === t)) list.push({ ...graph.add(here + '/tags', t), who: owner })
  for (const t of before.tags ?? []) if (!tags.includes(t) && graph.at(here + '/tags').some(e => e.value === t)) list.push(graph.remove(here + '/tags', t))
  const changed = list.length > 0
  list.push(...commits(graph, here, { from: { text: now, title, tags, ...page.links ? { links: page.links } : {}, ...page.stamp ? { stamp: page.stamp } : {} } }))
  if (list.length) store.commit(...list)
  return changed
}
/** What is no longer where it came from goes here too, unless someone wrote in it. When most is gone at once something else is the matter: then it is asked. */
async function leave(pages: Pages, seen: Set<string>, sure: boolean, gone?: (path: string) => Promise<boolean>): Promise<boolean> {
  const it = ray(pages.at), some: string[] = []
  for (const [path, id] of pages.without(seen)) if (!edited(`${pages.at}/pages/${id}`) && (!gone || await gone(path))) some.push(id)
  if (some.length > 10 && some.length > graph.children(pages.at + '/pages').length / 2 && !sure) { it.missing.set(some.length); return false }
  if (it.missing.one !== undefined) it.missing.remove()
  if (some.length) store.commit(...some.map(id => graph.drop(`${pages.at}/pages/${id}`)))
  return some.length > 0
}
/** What leads from one page to another becomes a reference, however it was written. */
export function link(at: string) {
  const pages = graph.children(at + '/pages'), one = (id: string, k: string) => value(`${at}/pages/${id}/${k}`)[0] ?? ''
  const find = finder(pages.map(id => ({ id, path: one(id, 'path'), title: one(id, 'title'), url: one(id, 'url') })), value(at + '/kind')[0] === 'repository' ? value(at + '/url')[0] : '')
  const list: Commit[] = [], shown = new Set<string>()
  for (const id of pages) {
    const here = `${at}/pages/${id}`, want = new Set<string>()
    for (const x of [...parse('', value(here + '/content/text')[0] ?? '').links, ...was(here).links ?? []]) { const to = find(x, one(id, 'path')); if (to && to !== id) want.add(`${at}/pages/${to}`) }
    for (const x of want) shown.add(x)
    for (const e of graph.at(here + '/links')) { const to = (e.value as any)?.['@']; if (!want.delete(to)) list.push(graph.remove(here + '/links', e.value)) }
    for (const to of want) list.push(graph.add(here + '/links', ref(to)))
  }
  // An image that no note shows is something by itself.
  for (const id of pages) { const here = `${at}/pages/${id}`, loose = isImage(value(here + '/path')[0] ?? '') && !shown.has(here); if (loose !== (graph.at(here + '/loose').one?.value === true)) list.push(loose ? graph.set(here + '/loose', true) : graph.drop(here + '/loose')) }
  list.push(...pictured(at, find)); if (list.length) store.commit(...list)
}
const places = (at: string) => { const one = (id: string, k: string) => value(`${at}/pages/${id}/${k}`)[0] ?? ''; return finder(graph.children(at + '/pages').map(id => ({ id, path: one(id, 'path'), title: one(id, 'title'), url: one(id, 'url') })), source_(at)) }
const source_ = (at: string) => value(at + '/kind')[0] === 'repository' ? value(at + '/url')[0] : ''
/** The first picture of each note, where that is not so already. */
function pictured(at: string, find = places(at)): Commit[] {
  const list: Commit[] = []
  for (const id of graph.children(at + '/pages')) {
    const here = `${at}/pages/${id}`, text = value(here + '/content/text')[0], path = value(here + '/path')[0] ?? ''; let next: unknown
    for (const x of text ? picturesIn(text) : []) { const to = find(x, path); if (to && isImage(value(`${at}/pages/${to}/path`)[0] ?? '') && graph.has(`${at}/pages/${to}/content/file`)) { next = ref(`${at}/pages/${to}/content/file`); break } if (!to && /^https?:/i.test(x)) { next = x; break } }
    const now = graph.at(here + '/picture').one?.value; if (JSON.stringify(now) !== JSON.stringify(next)) list.push(next ? graph.set(here + '/picture', next as any) : graph.drop(here + '/picture'))
  }
  if (graph.at(at + '/pictured').one?.value !== true) list.push(graph.set(at + '/pictured', true))
  return list
}
const picture = (at: string) => quiet('pictures ' + at, 1500, () => { if (graph.has(at + '/kind') && !BUSY.has(value(at + '/status')[0] ?? '')) { const list = pictured(at); if (list.length) store.commit(...list) } })
store.follow(c => { const at = /^(@[^/]+\/notes\/[^/]+)\/pages\/[^/]+\/content\/text$/.exec(c.at)?.[1]; if (at) picture(at) })
// Those that were here before notes had any.
setTimeout(() => { for (const player of graph.children('')) for (const at of imports(player, () => true)) if (graph.at(at + '/pictured').one?.value !== true) picture(at) }, 4000).unref()

/** `topics` when its notes are to be put in topics; `asked` when someone waits for it, and it isn't only being kept up to date. */
async function run(at: string, topics: boolean, asked: boolean, sure = false) {
  const it = ray(at), kind = text(it.kind.one), owner = at.split('/')[0], id = at.split('/').pop()!, old = it.reads.one !== READS; let said = false
  const say = (n: number) => { if (!said) { said = true; it.status.set('importing') } it.doing.set(`${n} looked at`) }
  looked.set(at, Date.now()); if (asked) { said = true; it.status.set('importing') }
  try {
    let pages = new Pages(at), changed = 0
    const got = await sources[kind](text(it.url.one), graph.at(`${owner}/secret/${id}`).one?.value as string | undefined, old ? '' : text(it.revision.one), path => pages.stamp(path), x => { if (graph.has(at + '/kind')) it.doing.set(x) })
    if (got) {
      if (!it.title.one) it.title.set(got.title)
      if (got.paths) pages = new Pages(at, got.paths)
      const seen = new Set<string>(); let n = 0
      for await (const page of got.pages) {
        if (!graph.has(at + '/kind')) return // removed meanwhile
        seen.add(page.path); n++; if (page.same) for (const x of pages.below(page.path)) seen.add(x)
        const had = page.same && page.folder && pages.known(page.path); if (had && value(`${at}/pages/${had}/folder`)[0] !== page.folder) { store.commit(graph.set(`${at}/pages/${had}/folder`, page.folder!)); changed++ }
         if (!page.same && write(pages, page)) { changed++; if (!said) say(n) }
        if (n % 10 === 0) { if (said) say(n); await new Promise(f => setImmediate(f)) }
      }
      if (!got.partial && seen.size && await leave(pages, seen, sure, got.gone)) changed++
      if (got.revision && it.revision.one !== got.revision) it.revision.set(got.revision)
    }
    if (it.error.one !== undefined) it.error.remove()
    if (changed || topics || old) await finish(at, topics, old); else if (said || Date.now() - Number(it.synced.one ?? 0) > 36e5) done(at)
  } catch (e) { if (!graph.has(at + '/kind')) return; it.status.set('failed'); it.error.set((e as Error).message); it.doing.remove() }
}
const done = (at: string) => { const it = ray(at); if (it.status.one !== 'done') it.status.set('done'); if (it.doing.one !== undefined) it.doing.remove(); it.synced.set(Date.now()) }
async function finish(at: string, topics: boolean, anew = false) {
  const it = ray(at)
  it.status.set('linking'); link(at); if (it.reads.one !== READS) it.reads.set(READS)
  it.count.set(graph.children(at + '/pages').filter(id => !isPart(value(`${at}/pages/${id}/path`)[0] ?? '', graph.at(`${at}/pages/${id}/loose`).one?.value)).length)
  // New notes go where they belong in the topics there are.
  if (topics || graph.children(at + '/topics').length) { it.status.set('thinking'); it.doing.set('Reading the files'); await read(); await organise(at, false, x => it.doing.set(x), anew) }
  done(at)
}

/** The same place, however it was written. */
const place = (kind: string, source: string) => {
  if (kind === 'notion') return ''
  if (kind === 'repository' && /^[\w.-]+\/[\w.-]+$/.test(source)) source = 'https://github.com/' + source
  try { const u = new URL(/^https?:/.test(source) ? source : 'https://' + source); return (u.hostname.replace(/^www\./, '') + (kind === 'repository' ? u.pathname.toLowerCase().replace(/\.git\/?$/, '') : u.pathname)).replace(/\/+$/, '') } catch { return source }
}
const imports = (who: string, kinds: (kind: string) => boolean) => graph.children(who + '/notes').map(x => `${who}/notes/${x}`).filter(at => kinds(value(at + '/kind')[0] ?? ''))
const paths = (at: string) => graph.children(at + '/pages').flatMap(id => value(`${at}/pages/${id}/path`).slice(0, 1))
/** The import these files were before: most of them are in it, or it has its name. */
function before(who: string, kind: string, title: string, files: Set<string>): string | undefined {
  let best: string | undefined, most = 0
  for (const at of imports(who, x => LOCAL.has(x))) {
    const all = paths(at), both = all.filter(x => files.has(x)).length, named = value(at + '/kind')[0] === kind && value(at + '/title')[0] === title
    const score = both >= 3 && both >= 0.6 * Math.min(all.length, files.size) ? 1 + both : named && (both || !all.length || kind === 'files') ? 1 + both / 1e6 : 0
    if (score > most) { most = score; best = at }
  }
  return best
}
const LOCAL = new Set(['obsidian', 'files', 'notion-export'])
/** Files being read from someone's computer: which there are, and which page each is. */
const reading = new Map<string, { pages: Pages, files: Set<string>, whole: boolean, changed: number }>()
const onOf = (at: string) => (graph.at(at + '/on').one?.value as any)?.['@'] as string | undefined
const shownOn = (project: string, at: string) => graph.children(project + '/items').map(x => `${project}/items/${x}`).filter(x => (graph.at(x + '/of').one?.value as any)?.['@'] === at)
// Its card is what says where it is: put in a project it is there, and taken away from there it is on one's own place again.
store.follow(c => {
  const m = /^(.*\/projects\/[^/]+)\/items\/[^/]+\/of$/.exec(c.at), of = (c.add?.[0]?.value as any)?.['@'] as string | undefined
  if (m && of && /^@[^/]+\/notes\/[^/]+$/.test(of) && of.startsWith(c.who + '/') && graph.has(of + '/kind') && !graph.has(of + '/on')) return void store.commit(graph.set(of + '/on', ref(m[1])))
  if (!c.at.includes('/projects/') || !c.drop && !(c.remove?.length && /\/(title|of|kind)$/.test(c.at))) return
  for (const who of graph.children('')) for (const at of imports(who, () => true)) { const on = onOf(at); if (on && (on === c.at || on.startsWith(c.at + '/') || c.at.startsWith(on + '/')) && (!graph.has(on + '/title') || !shownOn(on, at).length)) store.commit(graph.drop(at + '/on')) }
})
const mine = (caller: { me?: string }, at: string) => /^@[^/]+\/notes\/[^/]+$/.test(at) && allows(graph, caller as any, at, '=')
can({
  import: async ({ caller }, a) => {
    const kind = text(a.kind), source = text(a.source, 2000).trim(), token = text(a.token, 500).trim()
    if (!Object.hasOwn(sources, kind)) throw new Error('That can\'t be imported')
    if (!caller.me) throw new Error('Log in first')
    let had = imports(caller.me, x => x === kind)
    if (kind !== 'notion') had = had.filter(at => place(kind, value(at + '/url')[0] ?? '') === place(kind, source))
    else {
      if (!token) throw new Error('Notion needs the token of an integration your pages are shared with')
      // Another integration of the same workspace sees the same pages.
      const { all } = await notion(token).pages(1), ids = new Set(all.map(p => p.id)); had = had.filter(at => paths(at).some(x => ids.has(x)))
    }
    const at = had[0] ?? `${caller.me}/notes/${uuid().slice(0, 12)}`
    store.commit(...commits(graph, at, { kind, url: source, status: 'importing', ...kind === 'repository' && !had[0] ? { title: source.replace(/^https?:\/\/[^/]+\//, '') } : {} }).map(c => ({ ...c, who: caller.me })))
    if (token) store.commit({ ...graph.set(`${caller.me}/secret/${at.split('/').pop()}`, token), who: caller.me })
    void inLine('import ' + caller.me, () => run(at, a.topics !== false, true))
    return { at }
  },
  into: ({ at, caller }, a) => {
    if (!mine(caller, at) || !graph.has(at + '/kind')) throw new Error('That isn\'t yours')
    const to = text(a.into, 1500), was = onOf(at), list: Commit[] = []; if (to === (was ?? '') && (!to || shownOn(to, at).length)) return null
    if (to && (!valid(to) || !/\/projects\/[^/]+$/.test(to) || !graph.has(to + '/title'))) throw new Error('There is no such project')
    if (to) {
      // Beside what is there already.
      const all = graph.children(to + '/items').map(x => `${to}/items/${x}`).filter(x => graph.has(x + '/kind')), n = (x: string, k: string) => Number(graph.at(`${x}/${k}`).one?.value) || 0
      const right = Math.max(...all.map(x => n(x, 'x') + n(x, 'w'))), top = Math.min(...all.map(x => n(x, 'y'))), item = `${to}/items/${uuid().slice(0, 12)}`
      list.push(...commits(graph, item, { kind: 'space', of: ref(at), x: all.length ? right + 60 : -260, y: all.length ? top : -175, w: 520, h: 350, z: Math.max(0, ...all.map(x => n(x, 'z'))) + 1 }))
    }
    if (list.some(c => !mayCommit(graph, caller, c))) throw new Error('You can\'t change that project')
    if (was) list.push(...shownOn(was, at).map(x => graph.drop(x)).filter(c => mayCommit(graph, caller, c)))
    list.push(to ? graph.set(at + '/on', ref(to)) : graph.drop(at + '/on'))
    store.commit(...list.map(c => ({ ...c, who: caller.me }))); return null
  },
  sync: ({ caller }, a) => {
    if (!caller.me) throw new Error('Log in first')
    const kind = LOCAL.has(a.kind) ? a.kind : 'files', title = text(a.title, 200) || 'Files', files = new Map((Array.isArray(a.files) ? a.files : []).slice(0, 200_000).map(x => [text(x[0], 1000), text(x[1], 100)]))
    if (a.at && (!mine(caller, a.at) || !graph.has(a.at + '/kind'))) return { at: '', want: [], gone: 0, had: false }
    const had = a.at || before(caller.me, kind, title, new Set(files.keys())), at = had ?? `${caller.me}/notes/${uuid().slice(0, 12)}`
    const pages = new Pages(at, a.whole ? files.keys() : undefined), want = [...files].filter(([path, stamp]) => isPage(path) && (!stamp || pages.stamp(path) !== stamp)).map(x => x[0])
    const list = commits(graph, at, { kind: had ? undefined : kind, title: had ? undefined : title, folder: text(a.folder, 200) || undefined, ...had ? {} : { status: 'importing' } })
    if (list.length) store.commit(...list.map(c => ({ ...c, who: caller.me })))
    reading.set(at, { pages, files: new Set(files.keys()), whole: !!a.whole, changed: 0 })
    return { at, want, gone: a.whole ? pages.without(new Set(files.keys())).filter(([, id]) => !edited(`${at}/pages/${id}`)).length : 0, had: !!had }
  },
  take: async ({ at, caller }, a) => {
    const now = reading.get(at); if (!mine(caller, at) || !now) throw new Error('Start again')
    let n = 0
    for (const x of (Array.isArray(a.pages) ? a.pages : []).slice(0, 2000)) {
      const path = text(x.path, 1000), stamp = text(x.stamp, 100); if (!now.files.has(path)) continue
      const html = !isNote(path) && isPage(path) ? htmlNote(path, text(x.text, 5e6)) : undefined
      if (!isPage(path)) { const here = `${at}/pages/${now.pages.id(path)}`, name = path.split('/').pop()!; store.commit(...commits(graph, here, { title: name, path, when: Number(stamp.split(':')[0]) || undefined, from: { title: name, stamp } })); now.changed++ }
      else if (write(now.pages, { path, stamp, title: html?.title || undefined, when: Number(stamp.split(':')[0]) || undefined, text: html?.text ?? text(x.text, 5e6) })) now.changed++
      if (++n % 50 === 0) await new Promise(f => setImmediate(f))
    }
    if (now.changed && !BUSY.has(text(ray(at).status.one))) ray(at).status.set('importing')
    return null
  },
  pictures: ({ at, caller }, a) => {
    const now = reading.get(at); if (!mine(caller, at) || !now) throw new Error('Start again')
    return (Array.isArray(a.files) ? a.files : []).filter(([path, stamp]) => now.files.has(path) && !isPage(path) && (now.pages.stamp(path) !== stamp || !graph.has(`${at}/pages/${now.pages.id(path)}/content/file`))).map(([path]) => [path, now.pages.id(path)] as [string, string])
  },
  indexed: ({ at, caller }, a) => {
    if (!allows(graph, caller, at, '=')) throw new Error('You can\'t change this')
    const kind = value(at + '/kind')[0], now = reading.get(at)
    if (!kind) throw new Error('There is nothing to import here')
    void inLine('import ' + at.split('/')[0], async () => {
      if (!LOCAL.has(kind)) return run(at, a.topics === true, true, a.sure === true)
      reading.delete(at)
      const left = now?.whole && await leave(now.pages, now.files, a.sure === true)
      if (!now || now.changed || left || a.topics) await finish(at, a.topics ?? !now); else done(at)
    }).catch(e => { log('import', at, 'failed:', e); ray(at).status.set('failed'); ray(at).error.set(e.message) })
    return null
  },
})
const BUSY = new Set(['importing', 'linking', 'thinking'])

/** What lives elsewhere is looked at again, as often as that costs little. */
const EVERY: Record<string, number> = { notion: 10 * 6e4, repository: 36e5, feed: 3 * 36e5, website: 864e5 }, looked = new Map<string, number>()
const look = () => {
  for (const player of graph.children('')) for (const at of imports(player, kind => Object.hasOwn(sources, kind))) {
    const old = graph.at(at + '/reads').one?.value !== READS, kind = value(at + '/kind')[0], failed = value(at + '/status')[0] === 'failed', last = looked.get(at) ?? (failed ? 0 : Number(graph.at(at + '/synced').one?.value ?? 0))
    if (old && !looked.has(at) || Date.now() - last > Math.max(EVERY[kind], failed ? 6 * 36e5 : 0)) { looked.set(at, Date.now()); void inLine('import ' + player, () => run(at, false, false)) }
  }
  // What is on someone's own computer can't be read from here: only what links to what.
  for (const player of graph.children('')) for (const at of imports(player, kind => LOCAL.has(kind))) if (graph.at(at + '/reads').one?.value !== READS && value(at + '/status')[0] === 'done' && !reading.has(at)) void inLine('import ' + player, async () => { if (graph.has(at + '/kind')) { link(at); ray(at).reads.set(READS) } })
}
setTimeout(look, 5000).unref(); setInterval(look, 60_000).unref()
