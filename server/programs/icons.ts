// What a project or import looks like from afar: the first picture that was put in it, until someone chooses another (or none).
import { readers, SYSTEM, visibleToAll } from '../../ray/Access.ts'
import { ref } from '../../ray/Ray.ts'
import { isImage } from '../../nexus/notes.ts'
import { quiet, store } from '../programs.ts'
import { players } from './people.ts'
import { value } from './search.ts'

const { graph } = store
const VAULT = /^@[^/]+\/notes\/[^/]+$/, OF = /^(?:(.*\/projects\/[^/]+)\/items\/[^/]+|(@[^/]+\/notes\/[^/]+)\/pages\/[^/]+)(?:\/|$)/
const to = (at: string) => (graph.at(at).one?.value as any)?.['@'] as string | undefined
const isPicture = (at: string) => { const f = graph.at(at).one?.value as any; return !!f?.file && (/^image\/(?!vnd)/.test(String(f.type)) || isImage(String(f.name))) }
/** In what was brought in, what is called a logo comes first, then what lies least deep. */
function inImport(at: string, seen: (x: string) => boolean): string | undefined {
  let best: [number, string, string] | undefined
  for (const x of graph.children(at + '/pages')) {
    const path = value(`${at}/pages/${x}/path`)[0] ?? ''; if (!isImage(path)) continue
    const file = `${at}/pages/${x}/content/file`, rank = (/(^|[^a-z])(logo|icon)([^a-z]|$)/i.test(path.split('/').pop()!) ? 0 : 100) + path.split('/').length
    if ((!best || rank < best[0] || rank === best[0] && path < best[1]) && isPicture(file) && seen(file)) best = [rank, path, file]
  }
  return best?.[2]
}
function first(at: string) {
  // Never one that not everybody who sees the project may see.
  const all = readers(graph, at + '/title'), seen = (x: string) => visibleToAll(graph, x, all)
  if (VAULT.test(at)) { const x = inImport(at, seen); return x && ref(x) }
  const items = graph.children(at + '/items').map(x => `${at}/items/${x}`).map(x => ({ x, when: graph.at(x + '/kind').one?.when ?? Infinity })).sort((a, b) => a.when - b.when || (a.x < b.x ? -1 : 1))
  for (const { x } of items) {
    const kind = value(x + '/kind')[0], of = to(x + '/of')
    if (kind === 'image') { if (isPicture(x + '/file')) { if (seen(x + '/file')) return ref(x + '/file') } else { const url = value(x + '/url')[0]; if (url && seen(x + '/url')) return url } }
    else if (kind === 'space' && of && VAULT.test(of)) { const got = inImport(of, seen); if (got) return ref(got) }
  }
}
function decide(at: string) {
  if (!graph.has(at + '/title') && !graph.has(at + '/kind')) return
  const now = graph.at(at + '/icon').one, chosen = (now?.value as any)?.['@']
  // What someone chose stays, for as long as it is there.
  if (now && now.who !== SYSTEM && (!chosen || graph.has(chosen))) return
  const next = first(at); if (JSON.stringify(next) === JSON.stringify(now?.value)) return
  if (next) store.commit(graph.set(at + '/icon', next)); else if (now) store.commit(graph.drop(at + '/icon'))
}
const soon = (at: string) => quiet('icon ' + at, 400, () => decide(at))
const everyOf = (p: string) => { for (const x of graph.children(p + '/notes')) decide(`${p}/notes/${x}`); const walk = (at: string) => { for (const x of graph.children(at + '/projects')) { const here = `${at}/projects/${x}`; decide(here); walk(here) } }; walk(p) }
store.follow(c => {
  // Who sees what decides which picture can stand for it.
  if (c.at.endsWith('/.who')) { const p = c.at.split('/')[0]; return quiet('icons ' + p, 400, () => everyOf(p)) }
  if (c.who === SYSTEM && c.at.endsWith('/icon')) return
  const m = OF.exec(c.at), at = m?.[1] ?? m?.[2] ?? /^(.*)\/icon$/.exec(c.at)?.[1]
  if (!at || !c.drop && !/\/(kind|file|url|of|icon)$/.test(c.at)) return
  soon(at); const on = to(at + '/on'); if (on) soon(on)
})
// Those that were here before there were any.
setTimeout(() => { for (const p of players()) everyOf(p) }, 3000)
