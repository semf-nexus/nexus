'use client'
// Ways of seeing many things at once. Each takes the same things (notes, projects, whatever lies in a Space) and says where
// they lie and what they lie in; nothing is moved by it, it is only how one looks. From far away one sees what they are
// about, nearer what they are called, and near enough the things themselves.
import type { Graph } from '../../ray/Graph.ts'
import { isImage, isPart } from '../../nexus/notes.ts'
import { folderOf } from '../../nexus/links.ts'
import { ending, typeOf } from '../../nexus/files.ts'
import { fileUrl } from '../../nexus/Nexus.ts'
import type { Box, Point, View } from './geometry.ts'

export const WAYS = { map: ['map', 'Map', 'What is alike lies together'], graph: ['graph', 'Graph', 'What links to what'], time: ['history', 'Timeline', 'When it is of'], folders: ['folder', 'Folders', 'As it was kept'], placed: ['hand', 'Placed', 'Where it was put'] } as const
export type Way = keyof typeof WAYS
/** Something to be shown: what it is like, whatever it is. */
export type Thing = { id: string, title: string, w: number, h: number, group?: string, folder: string, when: number, rank: number, links: string[], kind: string, up?: string, /** What it looks like from afar: the picture of its first page, */ page?: string, /** or one it shows, */ picture?: string, /** which can be all it is. */ only?: boolean }
export type Topic = { id: string, title: string, about: string, up?: string, n: number, kind?: string }
export type Region = Box & { id: string, title: string, about: string, level: number, hue: number, round: boolean, count: number, leaf: boolean }
export type Laid = { way: Way, spots: Map<string, Point>, regions: Region[], things: Thing[], hue: Map<string, number>, weight: Map<string, number>, near: Map<string, string[]>, box: Box, scale: Map<string, number> }

const CELL = { x: 322, y: 244 }, WIDE = 1.36, GREY = -1
const one = (g: Graph, at: string) => g.at(at).one?.value, str = (x: unknown) => typeof x === 'string' ? x : ''
/** The address of the picture a note is known by, and whether it is nothing else. */
export function pictureOf(g: Graph, note: string): { picture?: string, only?: boolean } {
  if (isImage(str(one(g, note + '/path')))) return { picture: fileUrl(note + '/content/file'), only: true }
  const x = one(g, note + '/picture') as any; return typeof x === 'string' ? { picture: x } : typeof x?.['@'] === 'string' ? { picture: fileUrl(x['@']) } : {}
}
/** The notes of an import. */
export function notes(g: Graph, at: string): { things: Thing[], topics: Topic[] } {
  const things: Thing[] = []
  for (const id of g.children(at + '/pages')) {
    const here = `${at}/pages/${id}`, path = str(one(g, here + '/path')), title = str(one(g, here + '/title')); if (!title || isPart(path, one(g, here + '/loose'))) continue; const sheet = ['pdf', 'epub', 'djvu', 'mobi', 'azw3', 'ps'].includes(ending(path))
    things.push({ id, title, up: str((one(g, here + '/up') as any)?.['@']).split('/').pop() || undefined, page: ending(path) === 'pdf' ? fileUrl(here + '/content/file') + '?page=1&w=200' : undefined, ...pictureOf(g, here), ...sheet ? { w: 200, h: 270 } : { w: 280, h: 200 }, kind: 'note', group: str((one(g, here + '/in') as any)?.['@']).split('/').pop() || undefined, folder: folderOf(path, str(one(g, here + '/folder'))), when: Number(one(g, here + '/when')) || 0, rank: Number(one(g, here + '/n') ?? 1e3), links: g.at(here + '/links').map(e => str((e.value as any)?.['@']).split('/').pop()!).values.slice() })
  }
  const topics = g.children(at + '/topics').map(id => { const t = `${at}/topics/${id}`; return { id, title: str(one(g, t + '/title')), about: str(one(g, t + '/about')), up: str((one(g, t + '/in') as any)?.['@']).split('/').pop() || undefined, n: Number(one(g, t + '/n')) || 0, kind: str(one(g, t + '/kind')) || undefined } }).filter(t => t.title)
  return { things, topics }
}
/** Things of any kind, lying in a Space. */
export function anything(g: Graph, all: View[], title: (v: View) => string): { things: Thing[], topics: Topic[] } {
  const some = all.filter(v => v.kind !== 'line' && v.kind !== 'arrow' && v.kind !== 'frame'), byOf = new Map(some.filter(v => v.of).map(v => [v.of!, v.id])), links = new Map<string, string[]>(some.map(v => [v.id, []]))
  for (const v of all) if ((v.kind === 'line' || v.kind === 'arrow') && v.from.item && v.to.item && links.has(v.to.item)) links.get(v.from.item)?.push(v.to.item)
  for (const v of some) if (v.of) for (const e of g.at(v.of + '/links')) { const to = byOf.get(str((e.value as any)?.['@'])); if (to) links.get(v.id)!.push(to) }
  const frames = all.filter(v => v.kind === 'frame'), frame = (v: View) => frames.find(f => v.x + v.w / 2 > f.x && v.x + v.w / 2 < f.x + f.w && v.y + v.h / 2 > f.y && v.y + v.h / 2 < f.y + f.h)?.id
  return {
    things: some.map(v => { const when = (v.of && Number(one(g, v.of + '/made') ?? one(g, v.of + '/when') ?? g.at(v.of + '/title').one?.when)) || g.at(v.at + '/kind').one?.when || 0; return { id: v.id, title: title(v), w: v.w, h: v.h, kind: v.kind, page: v.file && ending(v.file.name) === 'pdf' ? fileUrl(v.at + '/file') + '?page=1&w=200' : v.of && ending(str(one(g, v.of + '/path'))) === 'pdf' ? fileUrl(v.of + '/content/file') + '?page=1&w=200' : undefined, ...v.kind !== 'image' ? v.of ? pictureOf(g, v.of) : {} : v.file ? /^image\/(?!vnd)/.test(typeOf(v.file.name, v.file.type)) ? { picture: fileUrl(v.at + '/file'), only: true } : {} : /^https?:/.test(v.url) ? { picture: v.url, only: true } : {}, group: frame(v), folder: '', when, rank: 0, links: links.get(v.id)! } }),
    topics: frames.map((f, n) => ({ id: f.id, title: f.text, about: '', n })),
  }
}

type Tree = { topic?: Topic, kids: Tree[], own: Thing[], count: number }
function tree(things: Thing[], topics: Topic[]): Tree {
  const root: Tree = { kids: [], own: [], count: 0 }, all = new Map(topics.map(t => [t.id, { topic: t, kids: [], own: [], count: 0 } as Tree]))
  for (const t of [...topics].sort((a, b) => a.n - b.n)) { const up = t.up && t.up !== t.id ? all.get(t.up) : undefined; (up ?? root).kids.push(all.get(t.id)!) }
  for (const x of things) ((x.group && all.get(x.group)) || root).own.push(x)
  const count = (t: Tree, deep = 0): number => { if (deep > 6) return 0; t.kids = t.kids.filter(k => count(k, deep + 1)); t.own.sort((a, b) => a.rank - b.rank); return t.count = t.own.length + t.kids.reduce((s, k) => s + k.count, 0) }
  count(root); if (root.own.length && root.kids.length) { const own = root.own; root.own = []; root.kids.push({ topic: { id: '~', title: 'Not in a topic yet', about: '', n: 1e3 }, kids: [], own, count: own.length }) }
  return root
}
/** Cards around a middle, the first in it. */
function spiral(n: number, cell = CELL): { at: Point[], r: number } {
  const all: [number, Point][] = [], reach = Math.ceil(Math.sqrt(n)) + 2
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) { const x = (i + (j & 1 ? 0.5 : 0)) * cell.x, y = j * cell.y; all.push([Math.hypot(x / WIDE, y), { x, y }]) }
  const at = all.sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]); return { at, r: Math.max(...at.map(p => Math.hypot((Math.abs(p.x) + cell.x / 2) / WIDE, Math.abs(p.y) + cell.y / 2)), 190) }
}
/** Circles next to each other, as close to the middle as they go, those that follow each other near each other. */
function pack(rs: number[]): { at: Point[], r: number } {
  if (rs.length === 1) return { at: [{ x: 0, y: 0 }], r: rs[0] }
  const gap = Math.max(...rs) * 0.07, big = rs.indexOf(Math.max(...rs)), ring = rs.reduce((s, r) => s + r, 0) / Math.PI, at = rs.map((r, i) => { const a = i / rs.length * Math.PI * 2 - 2.4; return i === big && rs.length > 4 ? { x: 0, y: 0 } : { x: Math.cos(a) * (ring + r), y: Math.sin(a) * (ring + r) } })
  for (let k = 0; k < 700; k++) {
    if (k < 600) for (const p of at) { p.x *= 0.985; p.y *= 0.985 }
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) { const dx = at[j].x - at[i].x || 0.01, dy = at[j].y - at[i].y, d = Math.hypot(dx, dy), o = rs[i] + rs[j] + gap - d; if (o > 0) { const f = o / d / 2; at[i].x -= dx * f; at[i].y -= dy * f; at[j].x += dx * f; at[j].y += dy * f } }
  }
  const left = Math.min(...at.map((p, i) => p.x - rs[i])), right = Math.max(...at.map((p, i) => p.x + rs[i])), top = Math.min(...at.map((p, i) => p.y - rs[i])), low = Math.max(...at.map((p, i) => p.y + rs[i])), m = { x: (left + right) / 2, y: (top + low) / 2 }
  for (const p of at) { p.x -= m.x; p.y -= m.y }
  return { at, r: Math.max(...at.map((p, i) => Math.hypot(p.x, p.y) + rs[i])) }
}
type Put = { spots: Map<string, Point>, regions: Region[], hue: Map<string, number>, scale: Map<string, number>, r?: number }
/** Topics as places, with what is in them in them: the most telling in the middle. */
function map(root: Tree): Put {
  const put: Put = { spots: new Map(), regions: [], hue: new Map(), scale: new Map() }, { regions } = put
  type Done = { r: number, put: (c: Point, level: number, colour: number) => void }
  const lay = (t: Tree): Done => {
    if (!t.kids.length) { const s = together(within(t.own, !!t.topic?.kind)); return { r: s.r * 1.07 + 50, put: (c, _, colour) => s.put({ x: c.x, y: c.y + s.r * 0.03 }, put, colour) } }
    const own = t.own.length ? [{ topic: { id: t.topic?.id + '~', title: '', about: '', n: 0 }, kids: [], own: t.own, count: t.own.length } as Tree] : [], kids = [...t.kids, ...own], inner = kids.map(lay), p = pack(inner.map(x => x.r))
    return { r: p.r * 1.05 + 60, put: (c, level, colour) => kids.forEach((k, i) => {
      const at = { x: c.x + p.at[i].x * WIDE, y: c.y + p.at[i].y }, h = level ? colour : i, r = inner[i].r
      if (k.topic?.title) regions.push({ id: k.topic.id, title: k.topic.title, about: k.topic.about, level, hue: k.topic.id === '~' ? GREY : h, round: true, count: k.count, leaf: !k.kids.length, x: at.x - r * WIDE, y: at.y - r, w: 2 * r * WIDE, h: 2 * r })
      inner[i].put(at, level + 1, h)
    }) }
  }
  const all = lay(root); all.put({ x: 0, y: 0 }, 0, GREY); put.r = all.r; return put
}
/** A thing, and around it what is a detail of it, smaller: so from anywhere there is something large enough to read. */
type Node = { t: Thing, kids: Node[], count: number }
type Nest = { r: number, put: (c: Point, to: Put, colour?: number) => void }
/** Each as close as it fits to what it is a detail of, the largest first. */
function nest(root: Node): Nest {
  type Card = { n: Node, k: number, x: number, y: number, w: number, h: number }
  const all: Card[] = [], up = new Map<Card, Card>(), add = (n: Node, p?: Card) => { const k = n.kids.length ? Math.min(12, (1 + 1.3 * (n.count - 1)) ** 0.5) : 1, c = { n, k, x: 0, y: 0, w: (n.t.w + 34) * k / WIDE, h: (n.t.h + 34) * k }; if (p) up.set(c, p); all.push(c); n.kids.forEach(x => add(x, c)) }
  add(root); const order = [...all].sort((a, b) => b.k - a.k), cell = Math.max(...all.filter(c => c.k === 1).map(c => Math.max(c.w, c.h)), 1), grid = new Map<number, Card[]>(), put = new Set<Card>()
  const over = (c: Card, f: (key: number) => boolean) => { for (let i = Math.floor((c.x - c.w / 2) / cell); i <= Math.floor((c.x + c.w / 2) / cell); i++) for (let j = Math.floor((c.y - c.h / 2) / cell); j <= Math.floor((c.y + c.h / 2) / cell); j++) if (f((i + 5000) * 10007 + j)) return true; return false }
  const free = (c: Card) => !over(c, key => grid.get(key)?.some(o => Math.abs(o.x - c.x) < (o.w + c.w) / 2 && Math.abs(o.y - c.y) < (o.h + c.h) / 2) ?? false)
  const place = (c: Card) => {
    if (put.has(c)) return; const p = up.get(c); put.add(c)
    if (p) {
      place(p); const out = p.x || p.y ? Math.atan2(p.y, p.x) : -2.2
      search: for (let d = Math.min(p.w + c.w, p.h + c.h) / 2; ; d += Math.min(c.w, c.h) * 0.2) { const n = Math.max(16, Math.ceil(d / Math.min(c.w, c.h) * 14)); for (let a = 0; a < n; a++) { const t = out + (a & 1 ? -1 : 1) * Math.ceil(a / 2) / n * Math.PI * 2; c.x = p.x + Math.cos(t) * d; c.y = p.y + Math.sin(t) * d; if (free(c)) break search } }
    }
    over(c, key => { grid.get(key)?.push(c) ?? grid.set(key, [c]); return false })
  }
  order.forEach(place)
  // Around the middle of all of it, not of the one it is about.
  const side = (f: (c: Card) => number) => all.reduce((m, c) => Math.max(m, f(c)), -Infinity), m = { x: (side(c => c.x + c.w / 2) - side(c => c.w / 2 - c.x)) / 2, y: (side(c => c.y + c.h / 2) - side(c => c.h / 2 - c.y)) / 2 }
  return { r: side(c => Math.hypot(Math.abs(c.x - m.x) + c.w / 2, Math.abs(c.y - m.y) + c.h / 2)), put: (o, to, colour) => { for (const c of all) { to.spots.set(c.n.t.id, { x: o.x + (c.x - m.x) * WIDE, y: o.y + c.y - m.y }); to.scale.set(c.n.t.id, c.k); if (colour !== undefined) to.hue.set(c.n.t.id, colour) } } }
}
const OVERVIEW = /^(index|readme|home|overview|start( here)?|.*\bmoc\b.*|map of content.*)$/i
/** Which is a detail of which: by `first`, never in a circle and never too deep. */
function forest(things: Thing[], first: (t: Thing) => string | undefined): Node[] {
  const all = new Map(things.map(t => [t.id, { t, kids: [], count: 1 } as Node])), up = new Map<string, string | undefined>(), deep = new Map<string, number>(), busy = new Set<string>()
  const settle = (t: Thing): number => {
    const had = deep.get(t.id); if (had !== undefined) return had; if (busy.has(t.id)) return -1
    busy.add(t.id); let p = first(t); if (p === t.id || p && !all.has(p)) p = undefined
    let d = p ? settle(all.get(p)!.t) : -2; if (d === -1) { p = undefined; d = -2 }
    while (d > 3) { p = up.get(p!); d-- }
    up.set(t.id, p); deep.set(t.id, p ? d + 1 : 0); busy.delete(t.id); return deep.get(t.id)!
  }
  for (const t of things) settle(t)
  for (const t of things) { const p = up.get(t.id); if (p) all.get(p)!.kids.push(all.get(t.id)!) }
  const count = (n: Node): number => n.count = 1 + n.kids.reduce((s, k) => s + count(k), 0), roots = things.filter(t => !up.get(t.id)).map(t => all.get(t.id)!); roots.forEach(count); return roots
}
/** Some things together in one place: those with details as they are, the others next to each other. */
function together(roots: Node[]): Nest {
  const large = roots.filter(n => n.kids.length), plain = roots.filter(n => !n.kids.length).map(n => n.t), parts: Nest[] = large.map(nest)
  if (plain.length) { const s = spiral(plain.length, { x: Math.max(CELL.x, ...plain.map(x => x.w + 42)), y: Math.max(CELL.y, ...plain.map(x => x.h + 44)) }); parts.push({ r: s.r, put: (c, to, colour) => plain.forEach((x, i) => { to.spots.set(x.id, { x: c.x + s.at[i].x, y: c.y + s.at[i].y }); if (colour !== undefined) to.hue.set(x.id, colour) }) }) }
  const p = pack(parts.map(x => x.r)); return { r: p.r, put: (c, to, colour) => parts.forEach((b, i) => b.put({ x: c.x + p.at[i].x * WIDE, y: c.y + p.at[i].y }, to, colour)) }
}
/** In a topic: what it was said to be a detail of, or else each of the most telling with some of the others. */
function within(some: Thing[], flat: boolean): Node[] {
  if (flat || some.length < 4) return forest(some, () => undefined)
  const here = new Set(some.map(t => t.id)), said = some.some(t => t.up && here.has(t.up)), index = new Map(some.map((t, i) => [t.id, i]))
  return forest(some, t => { const i = index.get(t.id)!; if (t.up && here.has(t.up)) return t.up; return i && (said || t.group && t.kind === 'note') ? some[said ? 0 : Math.floor((i - 1) / 7)].id : undefined })
}
/** What links to what, whatever it is about: each lies around what it links to that matters more, and those are pulled together by what links them. */
function graph(things: Thing[], near: Map<string, string[]>, from: Put, weigh: (t: Thing) => number): Put {
  const put: Put = { spots: new Map(), regions: [], hue: from.hue, scale: new Map() }, byId = new Map(things.map(t => [t.id, t])), w = new Map(things.map(t => [t.id, weigh(t)])), more = (a: string, b: string) => w.get(a)! - w.get(b)! || (a < b ? 1 : -1)
  const roots = forest([...things].sort((a, b) => more(b.id, a.id)), t => { let best: string | undefined, most = -1; for (const x of near.get(t.id)!) if (more(x, t.id) > 0) { const s = w.get(x)! * (byId.get(x)!.group === t.group ? 1.6 : 1); if (s > most) { most = s; best = x } } return best ?? t.up })
  // What nothing links to keeps the company of its own kind.
  const loose = new Map<string, Node[]>(), bodies: { id: string, group?: string, ids: string[], nest: Nest }[] = [], ids = (n: Node): string[] => [n.t.id, ...n.kids.flatMap(ids)]
  for (const n of roots) if (n.kids.length || near.get(n.t.id)!.length || !n.t.group) bodies.push({ id: n.t.id, group: n.t.group, ids: ids(n), nest: nest(n) }); else loose.get(n.t.group)?.push(n) ?? loose.set(n.t.group, [n])
  for (const [g, some] of loose) bodies.push({ id: '~' + g, group: g, ids: some.map(n => n.t.id), nest: together(some) })
  const n = bodies.length, of = new Map(bodies.flatMap((b, i) => b.ids.map(id => [id, i] as const))), r = bodies.map(b => b.nest.r * 1.04 + 50), pull = new Map<number, number>(), x = new Float64Array(n), y = new Float64Array(n)
  for (const [id, to] of near) for (const b of to) if (id < b) { const i = of.get(id)!, j = of.get(b)!; if (i !== j) { const key = Math.min(i, j) * n + Math.max(i, j); pull.set(key, (pull.get(key) ?? 0) + 1) } }
  const ties = [...pull].map(([key, c]) => [Math.floor(key / n), key % n, Math.min(1, 0.25 + 0.15 * c)] as const), all = r.reduce((s, x) => s + x * x, 0), reach = Math.sqrt(all) * 1.15, tied = new Set(ties.flatMap(t => [t[0], t[1]])), order = bodies.map((_, i) => i).sort((a, b) => r[b] - r[a])
  // Where the map has them, to start with: what is about the same comes out next to each other.
  order.forEach((i, at) => { const p = from.spots.get(bodies[i].ids[0])!, a = Math.atan2(p.y, p.x / WIDE) || at * 2.4, d = Math.hypot(p.x / WIDE, p.y); const s = reach / Math.max(1, from.r ?? d); x[i] = Math.cos(a) * d * s + (at % 7); y[i] = Math.sin(a) * d * s + (at % 5) })
  const rounds = n > 1500 ? 90 : n > 500 ? 160 : 340, calm = Math.round(rounds * 0.25)
  for (let k = 0; k < rounds + calm; k++) {
    const heat = Math.max(0, 1 - k / rounds), middles = new Map<string, [number, number, number]>()
    if (heat) {
      for (const [a, b, s] of ties) { const dx = x[b] - x[a], dy = y[b] - y[a], d = Math.hypot(dx, dy) || 1, f = Math.max(0, d - (r[a] + r[b]) * 1.06) / d * 0.16 * s * heat, m = r[a] * r[a] + r[b] * r[b], p = r[b] * r[b] / m; x[a] += dx * f * p; y[a] += dy * f * p; x[b] -= dx * f * (1 - p); y[b] -= dy * f * (1 - p) }
      bodies.forEach((b, i) => { if (b.group) { const m = middles.get(b.group) ?? [0, 0, 0]; m[0] += x[i]; m[1] += y[i]; m[2]++; middles.set(b.group, m) } })
    }
    for (let i = 0; i < n; i++) { const m = bodies[i].group ? middles.get(bodies[i].group!) : undefined; if (m && m[2] > 1) { x[i] += (m[0] / m[2] - x[i]) * 0.05 * heat; y[i] += (m[1] / m[2] - y[i]) * 0.05 * heat } const g = tied.has(i) || r[i] > reach / 12 ? 0.035 : Math.hypot(x[i], y[i]) > reach ? 0.02 : 0.004; x[i] -= x[i] * g * (heat || 0.15); y[i] -= y[i] * g * (heat || 0.15) }
    // Sorted from left to right, only what is close enough is compared.
    const line = bodies.map((_, i) => i).sort((a, b) => x[a] - r[a] - x[b] + r[b])
    for (let a = 0; a < n; a++) { const i = line[a]; for (let b = a + 1; b < n; b++) { const j = line[b]; if (x[j] - r[j] > x[i] + r[i]) break; const dx = x[j] - x[i] || 0.01, dy = y[j] - y[i], d = Math.hypot(dx, dy) || 0.01, o = r[i] + r[j] - d; if (o > 0) { const p = r[j] * r[j] / (r[i] * r[i] + r[j] * r[j]), f = o / d * 0.6; x[i] -= dx * f * p; y[i] -= dy * f * p; x[j] += dx * f * (1 - p); y[j] += dy * f * (1 - p) } } }
  }
  bodies.forEach((b, i) => b.nest.put({ x: x[i] * WIDE, y: y[i] }, put)); return put
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** A row for every year, the latest first, and in it the months there is something of. */
function time(things: Thing[], hue: Map<string, number>): Put {
  const spots = new Map<string, Point>(), regions: Region[] = [], years = new Map<number, Map<number, Thing[]>>(), cell = { x: Math.max(CELL.x, ...things.map(t => t.w + 42)), y: Math.max(CELL.y, ...things.map(t => t.h + 44)) }
  for (const t of [...things].sort((a, b) => a.when - b.when)) { const d = new Date(t.when), y = t.when ? d.getFullYear() : 0, m = t.when ? d.getMonth() : 0, year = years.get(y) ?? years.set(y, new Map()).get(y)!; year.get(m)?.push(t) ?? year.set(m, [t]) }
  // About as wide as what one looks at.
  const tall = Math.max(2, Math.round(Math.sqrt(things.length / Math.max(1, years.size) / 3))); let y = 0
  for (const [year, months] of [...years].sort((a, b) => b[0] - a[0])) {
    let x = 0, most = 0, n = 0
    const all = [...months].sort((a, b) => a[0] - b[0]), here: Region[] = []
    for (const [m, some] of all) {
      const across = Math.ceil(some.length / Math.max(tall, Math.ceil(Math.sqrt(some.length * 0.95)))), down = Math.ceil(some.length / across), w = across * cell.x + 50, h = down * cell.y + 50
      some.forEach((t, i) => spots.set(t.id, { x: x + 25 + (Math.floor(i / down) + 0.5) * cell.x, y: y + 160 + 25 + (i % down + 0.5) * cell.y }))
      if (year) here.push({ id: `${year}-${m}`, title: MONTHS[m], about: String(year), level: 1, hue: GREY, round: false, count: some.length, leaf: true, x, y: y + 160, w, h })
      x += w + 50; most = Math.max(most, h); n += some.length
    }
    regions.push({ id: String(year), title: year ? String(year) : 'No date', about: '', level: 0, hue: GREY, round: false, count: n, leaf: !year, x: -60, y, w: x + 70, h: most + 220 }, ...here); y += most + 320
  }
  return { spots, regions, hue, scale: new Map() }
}
const DAY = /(19|20)\d\d[-_. ]?\d\d[-_. ]?\d\d/
/** Folders in folders. What gives the overview of one is large in it, and what is deeper in is smaller. */
function folders(things: Thing[], weigh: (t: Thing) => number): Put {
  type Dir = { name: string, path: string, dirs: Map<string, Dir>, own: Thing[], count: number }
  const root: Dir = { name: '', path: '', dirs: new Map(), own: [], count: 0 }, spots = new Map<string, Point>(), regions: Region[] = [], hue = new Map<string, number>(), scale = new Map<string, number>()
  for (const t of things) { let d = root; d.count++; for (const part of t.folder.split('/').filter(Boolean).slice(0, 5)) { let x = d.dirs.get(part); if (!x) d.dirs.set(part, x = { name: part, path: d.path + '/' + part, dirs: new Map(), own: [], count: 0 }); d = x; d.count++ } d.own.push(t) }
  type Done = { w: number, h: number, put: (x: number, y: number, colour: number, k: number) => void }
  const shelf = (all: Done[]): Done => {
    if (!all.length) return { w: 0, h: 0, put: () => {} }
    // Where the lowest place is for each, at the width that leaves least empty.
    const area = all.reduce((s, b) => s + b.w * b.h, 0), least = Math.max(...all.map(b => b.w)), gap = 70, order = all.map((_, i) => i).sort((a, b) => all[b].h - all[a].h); let best: { at: Point[], w: number, h: number } | undefined
    for (let f = 1; f < 2.6; f += 0.1) {
      const wide = Math.max(least, Math.sqrt(area * 1.15) * f), at: Point[] = []; let line = [{ x: 0, y: 0, w: wide }], w = 0, h = 0
      for (const i of order) {
        const b = all[i]; let x = 0, y = Infinity
        for (let s = 0; s < line.length; s++) { if (line[s].x + b.w > wide + 0.5) break; let top = 0; for (let e = s; e < line.length && line[e].x < line[s].x + b.w; e++) top = Math.max(top, line[e].y); if (top < y) { y = top; x = line[s].x } }
        at[i] = { x, y }; w = Math.max(w, x + b.w); h = Math.max(h, y + b.h); const end = x + b.w + gap
        line = [...line.flatMap(l => { const out = []; if (l.x < x) out.push({ ...l, w: Math.min(l.w, x - l.x) }); if (l.x + l.w > end) { const from = Math.max(l.x, end); out.push({ x: from, y: l.y, w: l.x + l.w - from }) } return out }), { x, y: y + b.h + gap, w: Math.min(end, wide) - x }].sort((a, b) => a.x - b.x)
      }
      if (!best || Math.max(w / 1.9, h) < Math.max(best.w / 1.9, best.h)) best = { at, w, h }
    }
    const { at, w, h } = best!
    return { w, h, put: (x, y, c, k) => all.forEach((b, i) => b.put(x + at[i].x * k, y + at[i].y * k, c, k)) }
  }
  const lay = (d: Dir, level: number): Done => {
    const named = (t: Thing) => t.title.toLowerCase() === d.name.toLowerCase() || OVERVIEW.test(t.title) ? 1e6 : 0, days = d.own.filter(t => DAY.test(t.title)).length > d.own.length / 2, order = [...d.own].sort((a, b) => days ? b.title.localeCompare(a.title) : named(b) + weigh(b) - named(a) - weigh(a)), n = order.length, spans = new Map(order.map((t, i) => [t, n < 5 ? 1 : i < Math.ceil(n / 24) ? n > 30 ? 4 : 3 : i < Math.ceil(n / 6) ? 2 : 1]))
    const own = order.sort((a, b) => spans.get(b)! - spans.get(a)! || (days ? -1 : 1) * a.title.localeCompare(b.title, undefined, { numeric: true })), across = Math.max(1, Math.max(0, ...spans.values()), Math.ceil(Math.sqrt(own.reduce((s, t) => s + spans.get(t)! ** 2, 0) * 1.15))), full = new Set<number>(), at = new Map<Thing, Point>(); let rows = 0, start = 0
    for (const t of own) { const s = spans.get(t)!; for (let i = start; ; i++) { const x = i % across, y = Math.floor(i / across); if (x + s > across) continue; let free = true; for (let a = 0; free && a < s; a++) for (let b = 0; b < s; b++) if (full.has((y + a) * across + x + b)) { free = false; break } if (!free) continue; for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) full.add((y + a) * across + x + b); at.set(t, { x, y }); rows = Math.max(rows, y + s); while (full.has(start)) start++; break } }
    const parts: Done[] = n ? [{ w: across * CELL.x, h: rows * CELL.y, put: (x, y, c, k) => own.forEach(t => { const s = spans.get(t)!, p = at.get(t)!, big = (s * CELL.x - 42) / t.w; spots.set(t.id, { x: x + (p.x + s / 2) * CELL.x * k, y: y + (p.y + s / 2) * CELL.y * k }); scale.set(t.id, Math.min(big, (s * CELL.y - 34) / t.h, s === 1 ? 1 : Infinity) * k); hue.set(t.id, c) }) }] : []
    const dirs = [...d.dirs.values()].sort((a, b) => b.count - a.count), kids = dirs.map((k, i) => { const b = lay(k, level + 1), less = level < 0 ? 1 : 0.72; return { w: b.w * less, h: b.h * less, put: (x: number, y: number, c: number, z: number) => b.put(x, y, level < 0 ? i : c, z * less) } }), inner = shelf([...parts, ...kids])
    if (level < 0) return inner
    const top = 150, pad = 46
    return { w: inner.w + 2 * pad, h: inner.h + top + pad, put: (x, y, c, k) => { regions.push({ id: d.path, title: d.name, about: '', level, hue: c, round: false, count: d.count, leaf: !d.dirs.size, x, y, w: (inner.w + 2 * pad) * k, h: (inner.h + top + pad) * k }); inner.put(x + pad * k, y + top * k, c, k) } }
  }
  lay(root, -1).put(0, 0, GREY, 1); return { spots, regions, hue, scale }
}

export function lay(way: Way, plain: Thing[], topics: Topic[]): Laid {
  let things = plain
  const here = new Set(things.map(t => t.id)), sets = new Map(things.map(t => [t.id, new Set<string>()])); for (const t of things) for (const to of t.links) if (to !== t.id && here.has(to)) { sets.get(t.id)!.add(to); sets.get(to)!.add(t.id) }
  const near = new Map([...sets].map(([id, s]) => [id, [...s]])), asked = new Map<string, number>(); for (const t of things) for (const to of t.links) if (to !== t.id) asked.set(to, (asked.get(to) ?? 0) + 1)
  /** How much something matters: what links to it, what it links to, and how telling it is. */
  const weigh = (t: Thing) => (asked.get(t.id) ?? 0) + 0.3 * near.get(t.id)!.length + 3 / (1 + t.rank) + (OVERVIEW.test(t.title) ? 5 : 0)
  const root = tree(things, topics), first = map(root), put = way === 'graph' ? graph(things, near, first, weigh) : way === 'time' ? time(things, first.hue) : way === 'folders' ? folders(things, weigh) : first
  things = things.map(t => { const k = put.scale.get(t.id) ?? 1; return k === 1 ? t : { ...t, w: t.w * k, h: t.h * k } })
  // What much links to, and what is most telling for its topic, shows first.
  const weight = new Map(things.map(t => [t.id, near.get(t.id)!.length + 2.5 / (1 + t.rank) + 8 * ((put.scale.get(t.id) ?? 1) - 1)]))
  const xs = [...things.flatMap(t => { const p = put.spots.get(t.id)!; return [{ x: p.x - t.w / 2, y: p.y - t.h / 2 }, { x: p.x + t.w / 2, y: p.y + t.h / 2 }] }), ...put.regions.flatMap(r => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }])], x1 = xs.reduce((m, p) => Math.min(m, p.x), Infinity), x2 = xs.reduce((m, p) => Math.max(m, p.x), -Infinity), y1 = xs.reduce((m, p) => Math.min(m, p.y), Infinity), y2 = xs.reduce((m, p) => Math.max(m, p.y), -Infinity), pad = put.regions.length ? 40 : 240
  return { way, ...put, regions: put.regions.sort((a, b) => a.level - b.level), things: [...things].sort((a, b) => weight.get(b.id)! - weight.get(a.id)!), weight, near, box: xs.length ? { x: x1 - pad, y: y1 - pad, w: x2 - x1 + 2 * pad, h: y2 - y1 + 2 * pad } : { x: -400, y: -300, w: 800, h: 600 } }
}
/** The one that says most about these. */
export function fitting(things: Thing[], topics: Topic[], said?: unknown): Way {
  if (!things.length) return 'map'
  if (said === 'graph' || said === 'time' || said === 'map' || said === 'folders' && things.some(t => t.folder)) return said
  const dated = things.filter(t => DAY.test(t.title)).length, links = things.reduce((s, t) => s + t.links.length, 0), tops = new Set(things.map(t => t.folder.split('/')[0]))
  if (dated > 0.6 * things.length) return 'time'
  if (topics.length > 1) return 'map'
  return tops.size > 2 ? 'folders' : links > things.length ? 'graph' : 'map'
}

/** Of what is there, what one is looking for: the rest steps back. */
export const finding: { at: string, ids?: Set<string> } = { at: '' }
