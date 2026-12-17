// Bringing in what people already have. Every source ends as the same thing: an import with pages. Files on someone's own
// computer (an Obsidian vault, exports) are read by their page, which writes the same; that ends with `indexed`.
import { createHash } from 'node:crypto'
import { allows } from '../../ray/Access.ts'
import { commits, ref } from '../../ray/Ray.ts'
import type { Commit } from '../../ray/Graph.ts'
import { uuid } from '../../ray/Location.ts'
import { untar } from '../../nexus/archive.ts'
import { fromHtml, isNote, parse } from '../../nexus/notes.ts'
import { log } from '../config.ts'
import { get, json } from '../net.ts'
import { can, inLine, ray, store, text } from '../programs.ts'
import { boardsFrom } from './boards.ts'
import { value } from './search.ts'

const { graph } = store
export type Page = { path: string, title?: string, text?: string, tags?: string[], url?: string, file?: { bytes: Uint8Array, name: string, type: string } }
export const pageId = (path: string) => createHash('sha1').update(path).digest('hex').slice(0, 16)
const wait = (ms: number) => new Promise(f => setTimeout(f, ms))
const IMAGES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf' }

type Source = { pages: AsyncIterable<Page> | Iterable<Page>, title: string, revision?: string, partial?: boolean }
type From = (source: string, token: string | undefined, before: string | undefined) => Promise<Source | undefined>

const HOSTS: Record<string, (path: string) => string> = {
  'github.com': p => `https://api.github.com/repos/${p}/tarball`,
  'gitlab.com': p => `https://gitlab.com/api/v4/projects/${encodeURIComponent(p)}/repository/archive.tar.gz`,
  'codeberg.org': p => `https://codeberg.org/${p}/archive/HEAD.tar.gz`,
}
const sources: Record<string, From> = {
  async repository(source, token, before) {
    const url = new URL(/^[\w.-]+\/[\w.-]+$/.test(source) ? `https://github.com/${source}` : source)
    const path = url.pathname.split('/').filter(Boolean).slice(0, url.hostname === 'gitlab.com' ? 9 : 2).join('/').replace(/\.git$/, '')
    const archive = Object.hasOwn(HOSTS, url.hostname) && HOSTS[url.hostname]
    if (!archive || !path.includes('/')) throw new Error(`Repositories on ${Object.keys(HOSTS).join(', ')} can be imported`)
    const got = await get(archive(path), { max: 200e6, timeout: 60_000, headers: token ? { authorization: `Bearer ${token}` } : {} })
    if (got.status >= 400) throw new Error(got.status === 404 ? 'There is no such repository, or it is private: give a token that can read it' : `${url.hostname} answered ${got.status}`)
    const files = (await untar(new Uint8Array(got.body))).map(x => ({ ...x, path: x.path.split('/').slice(1).join('/') }))
    const hash = createHash('sha1'); for (const f of files) hash.update(f.path).update(await f.bytes())
    const revision = hash.digest('hex')
    if (revision === before) return
    return { title: path, revision, pages: (async function* () {
      for (const f of files) {
        const type = IMAGES[f.path.split('.').pop()!.toLowerCase()]
        if (isNote(f.path)) yield { path: f.path, text: new TextDecoder().decode(await f.bytes()) }
        else if (type && !f.path.startsWith('.')) { const bytes = await f.bytes(); if (bytes.length < 10e6) yield { path: f.path, file: { bytes, type, name: f.path.split('/').pop()! } } }
      }
    })() }
  },
  async website(source) {
    const start = new URL(/^https?:\/\//.test(source) ? source : `https://${source}`)
    const robots = await get(start.origin + '/robots.txt').then(x => x.status === 200 ? x.text : '', () => '')
    const closed = /user-agent:\s*\*([\s\S]*?)(?=user-agent:|$)/i.exec(robots)?.[1].match(/^\s*disallow:\s*\S+/gim)?.map(x => x.split(/:\s*/)[1].trim()) ?? []
    const first = await get(start.href, { accept: /html/ })
    if (first.status >= 400 || !first.text) throw new Error(`${start.hostname} ${first.status >= 400 ? `answered ${first.status}` : 'is not a page'}`)
    const origin = new URL(first.url).origin
    return { title: fromHtml(first.text, first.url).title || start.hostname, pages: (async function* () {
      const queue = [first.url], seen = new Set(queue)
      const sitemap = await get(origin + '/sitemap.xml').then(x => x.status === 200 ? x.text : '', () => '')
      const add = (x: string) => { try { const u = new URL(x); u.hash = ''; if (u.origin === origin && !seen.has(u.href) && seen.size < 1500 && !closed.some(c => u.pathname.startsWith(c)) && !/\.(png|jpe?g|gif|svg|webp|zip|pdf|mp[34]|css|js|xml|ico)$/i.test(u.pathname)) { seen.add(u.href); queue.push(u.href) } } catch {} }
      for (const m of sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) add(m[1])
      for (let n = 0, at = 0; at < queue.length && n < 200; at++) {
        try {
          const got = at === 0 ? first : await get(queue[at], { accept: /html/ })
          if (got.status >= 400 || !got.text) continue
          const page = fromHtml(got.text, got.url); page.links.forEach(add); n++
          yield { path: new URL(got.url).pathname, title: page.title, text: page.text, url: got.url }
        } catch (e) { log('website:', queue[at], (e as Error).message) }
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
      return { path: url || part(x, 'title'), url, title: fromHtml(`<title>${part(x, 'title')}</title>`).title, text: fromHtml(/&lt;/.test(html) ? fromHtml(html).text : html, url).text }
    }) }
  },
  async notion(_, token) {
    if (!token) throw new Error('Notion needs the token of an integration your pages are shared with')
    const call = async (path: string, body?: object): Promise<any> => {
      await wait(350)
      const data = body && JSON.stringify(body)
      return json('https://api.notion.com/v1' + path, { method: data ? 'POST' : 'GET', body: data, timeout: 30_000, headers: { authorization: `Bearer ${token}`, 'notion-version': '2022-06-28', ...data ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) } : {} } })
    }
    const rich = (x: any[] = []) => x.map(t => { let s = t.plain_text ?? ''; const a = t.annotations ?? {}; if (a.code) s = `\`${s}\``; if (a.bold) s = `**${s}**`; if (a.italic) s = `*${s}*`; return t.href ? `[${s}](${t.href})` : s }).join('')
    const blocks = async (id: string, level = 0): Promise<string> => {
      const out: string[] = []; let cursor = ''
      do {
        const got = await call(`/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`)
        for (const b of got.results) {
          const x = b[b.type] ?? {}, t = rich(x.rich_text), pad = '  '.repeat(level)
          const line = ({ heading_1: `# ${t}`, heading_2: `## ${t}`, heading_3: `### ${t}`, bulleted_list_item: `${pad}- ${t}`, numbered_list_item: `${pad}1. ${t}`, to_do: `${pad}- [${x.checked ? 'x' : ' '}] ${t}`, quote: `> ${t}`, callout: `> ${t}`, code: `\`\`\`${x.language ?? ''}\n${t}\n\`\`\``, divider: '---', child_page: `[[${x.title}]]`, equation: `$$${x.expression}$$`, bookmark: x.url, embed: x.url, image: `![](${x.external?.url ?? ''})` } as Record<string, string>)[b.type] ?? t
          if (line && !line.endsWith('()')) out.push(line)
          if (b.has_children && b.type !== 'child_page' && level < 4) out.push(await blocks(b.id, level + 1))
        }
        cursor = got.has_more ? got.next_cursor : ''
      } while (cursor)
      return out.join(level ? '\n' : '\n\n')
    }
    const pages: any[] = []; let cursor: string | undefined
    do { const got = await call('/search', { filter: { property: 'object', value: 'page' }, page_size: 100, ...cursor ? { start_cursor: cursor } : {} }); pages.push(...got.results); cursor = got.has_more ? got.next_cursor : undefined } while (cursor && pages.length < 3000)
    if (!pages.length) throw new Error('That integration sees no pages: in Notion, share pages with it first')
    return { title: 'Notion', pages: (async function* () {
      for (const p of pages) {
        const properties = Object.values(p.properties ?? {}) as any[], title = rich(properties.find(x => x.type === 'title')?.title) || 'Untitled'
        yield { path: p.id, title, url: p.url, text: await blocks(p.id), tags: properties.filter(x => x.type === 'multi_select').flatMap(x => x.multi_select.map((t: any) => t.name)) }
      }
    })() }
  },
}

export function write(at: string, page: Page): void {
  const here = `${at}/pages/${pageId(page.path)}`
  if (page.file) return store.commit(...commits(graph, here, { title: page.file.name, path: page.path }), ...commits(graph, here + '/content', { file: { file: store.save(page.file.bytes), name: page.file.name, type: page.file.type, size: page.file.bytes.length } }))
  const parsed = parse(page.path, page.text ?? '')
  const tags = [...new Set([...parsed.tags, ...(page.tags ?? []).map(x => x.toLowerCase().replace(/\s+/g, '-'))])]
  const list: Commit[] = [...commits(graph, here, { title: page.title || parsed.title, path: page.path, url: page.url }), ...commits(graph, here + '/content', { text: parsed.text.slice(0, 1e6) })]
  for (const t of tags) if (!graph.at(here + '/tags').some(e => e.value === t)) list.push({ ...graph.add(here + '/tags', t), who: at.split('/')[0] })
  store.commit(...list)
}
/** `[[links]]` between pages become references. */
export function link(at: string) {
  const names = new Map<string, string>(), pages = graph.children(at + '/pages')
  for (const id of pages) {
    const path = value(`${at}/pages/${id}/path`)[0] ?? '', title = value(`${at}/pages/${id}/title`)[0] ?? ''
    for (const x of [title, path, path.replace(/\.\w+$/, ''), path.split('/').pop()!, path.split('/').pop()!.replace(/\.\w+$/, '')]) if (x && !names.has(x.toLowerCase())) names.set(x.toLowerCase(), id)
  }
  for (const id of pages) {
    const here = `${at}/pages/${id}`, want = new Set<string>()
    for (const x of parse('', value(here + '/content/text')[0] ?? '').links) { const to = names.get(x.toLowerCase()) ?? names.get(x.split('/').pop()!.toLowerCase()); if (to && to !== id) want.add(`${at}/pages/${to}`) }
    for (const e of graph.at(here + '/links')) { const to = (e.value as any)?.['@']; if (!want.delete(to)) store.commit(graph.remove(here + '/links', e.value)) }
    for (const to of want) store.commit(graph.add(here + '/links', ref(to)))
  }
}

async function run(at: string, boards: boolean) {
  const it = ray(at), kind = text(it.kind.one), owner = at.split('/')[0], id = at.split('/').pop()!
  it.status.set('importing'); it.error.remove()
  try {
    const got = await sources[kind](text(it.url.one), graph.at(`${owner}/secret/${id}`).one?.value as string | undefined, text(it.revision.one))
    if (got) {
      if (!it.title.one) it.title.set(got.title)
      const seen = new Set<string>(); let n = 0
      for await (const page of got.pages) {
        if (!graph.has(at + '/kind')) return // removed meanwhile
        write(at, page); seen.add(pageId(page.path))
        if (++n % 10 === 0) { it.count.set(n); await new Promise(f => setImmediate(f)) }
      }
      if (!got.partial && seen.size) for (const x of graph.children(at + '/pages')) if (!seen.has(x)) store.commit(graph.drop(`${at}/pages/${x}`))
      if (got.revision) it.revision.set(got.revision)
    }
    await finish(at, boards && !!got)
  } catch (e) { it.status.set('failed'); it.error.set((e as Error).message) }
}
async function finish(at: string, boards: boolean) {
  const it = ray(at)
  it.count.set(graph.children(at + '/pages').length); it.status.set('linking'); link(at)
  if (boards) { it.status.set('thinking'); const count = await boardsFrom(at); it.boards.set(count) }
  it.status.set('done'); it.synced.set(Date.now())
}

const LOCAL = new Set(['obsidian', 'files', 'notion-export'])
can({
  import: ({ caller }, a) => {
    const kind = text(a.kind)
    if (!Object.hasOwn(sources, kind)) throw new Error('That can\'t be imported')
    const id = uuid().slice(0, 12), at = `${caller.me}/notes/${id}`
    store.commit(...commits(graph, at, { kind, url: text(a.source, 2000), status: 'importing', ...kind === 'repository' ? { title: text(a.source, 200).replace(/^https?:\/\/[^/]+\//, '') } : {} }).map(c => ({ ...c, who: caller.me })))
    if (a.token) store.commit({ ...graph.set(`${caller.me}/secret/${id}`, text(a.token, 500)), who: caller.me })
    void inLine('import ' + caller.me, () => run(at, a.boards !== false))
    return { at }
  },
  indexed: ({ at, caller }, a) => {
    if (!allows(graph, caller, at, '=')) throw new Error('You can\'t change this')
    const kind = value(at + '/kind')[0]
    if (!kind) throw new Error('There is nothing to import here')
    void inLine('import ' + at.split('/')[0], () => LOCAL.has(kind) ? finish(at, a.boards !== false) : run(at, a.boards === true)).catch(e => { ray(at).status.set('failed'); ray(at).error.set(e.message) })
    return null
  },
})

/** What lives elsewhere is looked at again daily. Interrupted imports are picked up again. */
const day = 864e5
const look = () => {
  for (const player of graph.children('')) for (const id of graph.children(`${player}/notes`)) {
    const at = `${player}/notes/${id}`, kind = value(at + '/kind')[0], status = value(at + '/status')[0], synced = Number(graph.at(at + '/synced').one?.value ?? 0)
    if (Object.hasOwn(sources, kind ?? '') && (Date.now() - synced > day) && status !== 'failed') void inLine('import ' + player, () => run(at, false))
  }
}
setTimeout(look, 5000).unref(); setInterval(look, 3_600_000).unref()
