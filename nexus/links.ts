// What leads where between things that were brought in together, however it was written: `[[names]]`, paths, or their
// address on the web. The same for every kind of import, on a page and the server.
import { isNote } from './notes.ts'

export type Place = { id: string, path: string, title: string, url?: string }
export type Find = (to: string, from?: string) => string | undefined

const decode = (x: string) => { try { return decodeURIComponent(x) } catch { return x } }
const HEX = /([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})/i
/** The same address, however it was written. */
const address = (x: string) => { try { const u = new URL(x); if (!/^https?:$/.test(u.protocol)) return; for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|ref$|source$)/.test(k)) u.searchParams.delete(k); return (u.hostname.replace(/^www\./, '') + decode(u.pathname).replace(/(\/index\.html?)?\/*$/, '') + u.search).toLowerCase() } catch { return } }
const join = (folder: string, to: string) => { const out = folder ? folder.split('/') : []; for (const x of to.split('/')) if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); return out.join('/') }
const folder = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
const bare = (path: string) => path.replace(/\.\w{1,8}$/, '')

/** Where in this repository an address leads, the branch left out; a branch can have slashes in its name. */
function within(source: string, to: string): string[] {
  try {
    const u = new URL(/^https?:/.test(source) ? source : 'https://github.com/' + source), own = u.pathname.replace(/^\/|(\.git)?\/*$/g, ''), x = new URL(to), path = decode(x.pathname).replace(/^\/|\/$/g, '')
    if (!path.toLowerCase().startsWith(own.toLowerCase()) || !['', '/'].includes(path.slice(own.length, own.length + 1))) return []
    const rest = path.slice(own.length + 1), raw = x.hostname === 'raw.githubusercontent.com' && u.hostname === 'github.com'
    if (!raw && x.hostname.replace(/^www\./, '') !== u.hostname.replace(/^www\./, '')) return []
    if (!rest) return ['']
    const m = raw ? rest : /^(?:-\/)?(?:blob|tree|raw|edit|src\/branch|raw\/branch)\/(.+)$/.exec(rest)?.[1]; if (!m) return []
    const parts = m.split('/'); return parts.slice(0, 4).map((_, i) => parts.slice(i + 1).join('/'))
  } catch { return [] }
}

/** Finds what is meant, from where it is said. `source` is where all of it came from. */
export function finder(all: Place[], source = ''): Find {
  const paths = new Map<string, string>(), ends = new Map<string, Place[]>(), titles = new Map<string, string>(), urls = new Map<string, string>(), say = (m: Map<string, string>, k: string | undefined, id: string) => { if (k !== undefined && !m.has(k)) m.set(k, id) }
  // Notes before other files of the same name, and what lies least deep first.
  const order = all.map(p => ({ ...p, path: p.path.replace(/^\//, '').toLowerCase(), title: p.title.toLowerCase(), note: isNote(p.path) || !/\.\w{1,8}$/.test(p.path) })).sort((a, b) => +b.note - +a.note || a.path.split('/').length - b.path.split('/').length || (a.path < b.path ? -1 : 1))
  for (const p of order) say(paths, p.path, p.id)
  for (const p of order) {
    if (bare(p.path) !== p.path) say(paths, bare(p.path), p.id)
    for (const x of new Set([p.path, bare(p.path)])) for (let i = -1; ;) { const end = x.slice(i + 1); if (end) ends.get(end)?.push(p) ?? ends.set(end, [p]); i = x.indexOf('/', i + 1); if (i < 0) break }
    if (p.title) say(titles, p.title, p.id); if (p.url) say(urls, address(p.url), p.id)
  }
  // A folder is what introduces it.
  for (const name of ['readme', 'index', '_index']) for (const p of order) if (bare(p.path).split('/').pop() === name) say(paths, folder(p.path) + '/', p.id)
  const exact = (x: string) => (x ? paths.get(x) : undefined) ?? paths.get(x + '/') ?? (/\.html?$/.test(x) ? paths.get(bare(x)) : undefined)
  return (to, from = '') => {
    to = to.trim().replace(/^<|>$/g, ''); if (!to || to[0] === '#') return
    if (/^[a-z][\w+.-]*:/i.test(to) && !/^[a-z]:\\/i.test(to)) {
      if (!/^https?:/i.test(to)) return titles.get(to.toLowerCase()) ?? ends.get(to.toLowerCase())?.[0].id
      const hit = urls.get(address(to) ?? '\n'); if (hit) return hit
      if (/^https?:\/\/([\w-]+\.)*notion\.(so|site|com)\//i.test(to)) { const m = HEX.exec(to.split('?')[0].split('-').pop() ?? '') ?? HEX.exec(to); return m ? paths.get(m.slice(1).join('-').toLowerCase()) : undefined }
      for (const x of source ? within(source, to) : []) { const id = exact(x.toLowerCase()); if (id) return id }
      return
    }
    let x = decode(to.split('#')[0]).replaceAll('\\', '/').trim().toLowerCase(), home = folder(from.replace(/^\//, '').toLowerCase()); const hex = new RegExp(`^/${HEX.source}$`, 'i').exec(x); if (hex) return paths.get(hex.slice(1).join('-'))
    const named = exact(join(home, x)) ?? exact(join('', x)); if (named && x !== '/') return named
    x = x.split('?')[0]; const plain = join('', x); if (!plain) return exact('')
    const again = x[0] === '/' ? undefined : exact(join(home, x)); if (again) return again
    // By the end of its path, as Obsidian does: the one closest by.
    const some = ends.get(plain); if (some) return (some.find(p => folder(p.path) === home) ?? some.find(p => home && p.path.startsWith(home.split('/')[0] + '/')) ?? some[0]).id
    const title = titles.get(plain) ?? titles.get(x); if (title) return title
    // It was moved since: only when nothing else is called that.
    const last = plain.includes('/') ? ends.get(plain.split('/').pop()!) : undefined; return last && new Set(last.map(p => p.id)).size === 1 ? last[0].id : undefined
  }
}
/** The folder something was kept in. Of an address it is what comes before the last part, without the dates blogs put there. */
export function folderOf(path: string, said?: string): string {
  if (said) return said
  if (new RegExp('^' + HEX.source + '(/|$)', 'i').test(path)) return ''
  if (/^(https?:|\/)/.test(path)) { try { return folder(decode(new URL(path, 'http://x').pathname).replace(/^\/|\/$/g, '')).split('/').filter(x => !/^\d*$/.test(x)).join('/') } catch { return '' } }
  return folder(path)
}
