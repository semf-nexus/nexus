'use client'
// There is one canvas. Every place on it is a Space that holds others: the outermost holds people and projects, a person
// holds what is theirs, an import holds its notes, a project whatever was put on it. What nobody placed has a place of its
// own accord (here), until someone moves it: then that is written like any other item.
import type { Graph } from '../../ray/Graph.ts'
import { NAME, type MapLink, type Programs } from '../../nexus/Nexus.ts'
import { nexus } from '../client.ts'
import { made } from './projects.tsx'
import { boundary, views } from './geometry.ts'
import type { Box, Camera, View } from './geometry.ts'

export const isPlayer = (at: string) => /^@[^/]+$/.test(at), isVault = (at: string) => /^@[^/]+\/notes\/[^/]+$/.test(at), isProject = (at: string) => /\/projects\/[^/]+$/.test(at) || isBio(at)
/** What someone says about themselves is a Space like any project. Who they are is always in it. */
export const isBio = (at: string) => /^@[^/]+\/about$/.test(at)
/** Parts of someone that can be put anywhere, as many as one likes. */
export const PIECES = ['words', 'sites', 'similar', 'projects', 'reading']
/** Where who may see what one puts there oneself is said. */
export const own = (at: string) => isPlayer(at) ? at + '/items' : at
export const above = (at: string): string | undefined => at === '' ? undefined : isPlayer(at) ? '' : isVault(at) || isBio(at) ? at.split('/')[0] : at.split('/').slice(0, -2).join('/')
export const titleOf = (g: Graph, at: string) => at === '' ? NAME : isBio(at) ? g.has(at.split('/')[0] + '/name') ? 'About' : '' : String(g.at(at + '/title').one?.value ?? g.at(at + '/name').one?.value ?? '')

/** An address, as a Space and what to look at in it. */
export function route(path: string): { board: string, open?: string } | undefined {
  const url = new URL(path, 'http://x'), p = url.pathname.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x) } catch { return x } }), [first, kind] = p
  if (!first || first === 'welcome' || first === 'search') return { board: '' }
  if (first === 'reading') return { board: '', open: 'everyone' }
  if (first === 'settings') return { board: nexus.me ?? '' }
  if (first === '@semf') return { board: '', open: 'discord' }
  if (!first.startsWith('@')) return undefined
  if (kind === 'about') return { board: `${first}/about`, open: url.searchParams.get('at') ?? undefined }
  if (kind === 'projects' && p.length >= 3) return { board: p.slice(0, p.length - (p.length % 2 ? 0 : 1)).join('/'), open: url.searchParams.get('at') ?? undefined }
  if (kind === 'notes' && p[2]) return { board: p.slice(0, 3).join('/'), open: p[3] === 'pages' ? p[4] : url.searchParams.get('at') ?? undefined }
  return { board: first, open: ['notes', 'import', 'settings'].includes(kind) ? undefined : kind ?? url.searchParams.get('at') ?? undefined }
}

// ---- What is only here: where one looks from, how tall things turned out, what is unfolded ----
export const cameras = new Map<string, Camera>(), parents = new Map<string, { board: string, item: string }>(), arriving = new Map<string, 'exact' | 'settle'>()
const heights = new Map<string, number>(), kept = new Map<string, View>()
let layout = 0
export const unfolded = { at: '' }
export function unfold(at: string) { if (unfolded.at !== at) { unfolded.at = at; layout++; nexus.tell('layout') } }
export function measured(at: string, h: number) { if (h > 0 && Math.abs((heights.get(at) ?? 0) - h) > 1) { heights.set(at, h); layout++; nexus.tell('layout') } }
/** The same object for as long as it is the same, so that what didn't change isn't drawn again. */
function same(key: string, v: View): View { const had = kept.get(key); if (had && (Object.keys(v) as (keyof View)[]).every(k => had[k] === v[k])) return had; kept.set(key, v); return v }
const NONE: number[] = [], END = { x: 0, y: 0 }
const item = (board: string, id: string, f: Partial<View> & Box): View => same(`${board}|${id}`, { id, at: `${board}/items/${id}`, kind: 'panel', z: 1, text: '', versions: 0, color: 'white', fill: 'none', size: 'm', dash: 'solid', locked: false, group: '', points: NONE, from: END, to: END, url: '', standing: false, made: false, ...f })
const TALL: Record<string, number> = { face: 130, words: 90, sites: 90, similar: 160, projects: 160, reading: 260, info: 260, everyone: 440, discord: 440, page: 900, bring: 150, logo: 3300 }
/** As it is drawn: as tall as what is in it, and a note that is being read unfolded where it is. */
export function dress(v: View): View {
  if (v.kind === 'note' && v.of && unfolded.at === v.at) return same('~' + v.at, { ...v, kind: 'panel', text: 'page', w: Math.max(v.w, 700), h: heights.get(v.at + '~') ?? TALL.page, z: 1e6, locked: false })
  if (v.kind === 'panel' && v.text !== 'bring' && v.text !== 'logo' && v.text !== 'page') return same('~' + v.at, { ...v, h: Math.max(v.text === 'everyone' || v.text === 'discord' ? 440 : 80, heights.get(v.at) ?? TALL[v.text] ?? 300) })
  return v
}

// ---- What has a place of its own accord ----
const known = new Map<string, { version: string, out: View[] }>()
export function derived(g: Graph, at: string): View[] {
  if (at !== '' && !isPlayer(at) && !isVault(at) && !isBio(at)) return []
  const version = [at ? g.version(at) : home.version, layout, nexus.me].join(), had = known.get(at); if (had?.version === version) return had.out
  const out = at === '' ? home.views : isPlayer(at) ? player(g, at) : isBio(at) ? bio(g, at) : vault(g, at); known.set(at, { version, out }); return out
}
/** How tall it is from outside: as all that is in it, at that width. */
export function tallOf(g: Graph, at: string, w: number) { const b = boundary(views(g, at)); return Math.round(Math.min(900, Math.max(150, b.h * w / b.w + 38))) }
function bio(g: Graph, at: string): View[] {
  const who = at.split('/')[0], mine = nexus.me === who, out: View[] = []; if (!g.has(who + '/name')) return out
  let y = 0
  const add = (text: string) => { const v = item(at, text, { text, of: who, x: 0, y, w: 400, h: 0 }); out.push(v); y += (heights.get(v.at) ?? TALL[text]) + 16 }
  add('face'); if (mine || g.has(at)) add('words'); if (mine || g.has(who + '/sites')) add('sites')
  if (['projects', 'reading', 'notes'].some(x => g.children(`${who}/${x}`).some(y => y !== '.who'))) add('similar')
  return out
}
const CARD = { w: 440, h: 310 }, STEP = { x: 480, y: 350 }
function player(g: Graph, at: string): View[] {
  if (!g.has(at + '/name')) return []
  const mine = nexus.me === at, bio = at + '/about', high = tallOf(g, bio, 420), out = [item(at, 'about', { kind: 'space', of: bio, x: 0, y: 0, w: 420, h: high })]
  // In the order they began, and as wide whatever their number: one that is kept, renamed or added moves none of the others.
  const projects = g.children(at + '/projects').map(x => `${at}/projects/${x}`).filter(x => g.has(x + '/title')).sort((a, b) => made(g, a) - made(g, b) || (a < b ? -1 : 1)), n = projects.length, across = Math.min(4, n)
  const spot = (i: number) => ({ x: 460 + i % across * STEP.x, y: Math.floor(i / across) * STEP.y, ...CARD })
  projects.forEach((p, i) => out.push(item(at, 'p-' + p.split('/').pop(), { kind: 'space', of: p, ...spot(i) })))
  const imports = g.children(at + '/notes').map(x => `${at}/notes/${x}`).filter(x => g.has(x + '/kind')), reads = g.children(at + '/reading').some(x => g.has(`${at}/reading/${x}/title`))
  // With nothing here yet but who one is: where to begin.
  if (mine && !n && !imports.length && !reads && !g.children(at + '/items').some(x => x !== 'about' && g.has(`${at}/items/${x}/kind`))) return [...out, item(at, 'bring', { text: 'bring', x: 0, y: high + 24, w: 420, h: 150, locked: true })]
  if (mine || reads) out.push(item(at, 'reading', { text: 'reading', x: 460 + across * STEP.x, y: 0, w: 500, h: 0 }))
  // What was imported lies to the left.
  imports.forEach((x, i) => out.push(item(at, 'n-' + x.split('/').pop(), { kind: 'space', of: x, x: -620, y: i * 390, w: 520, h: 350 })))
  return out
}
/** Notes lie in the folders they came in. */
function vault(g: Graph, at: string): View[] {
  if (!g.has(at + '/kind')) return []
  const out = [item(at, 'info', { text: 'info', x: -540, y: 0, w: 480, h: 0 })], folders = new Map<string, string[]>()
  for (const id of g.children(at + '/pages')) {
    const path = String(g.at(`${at}/pages/${id}/path`).one?.value ?? ''); if (!g.has(`${at}/pages/${id}/title`) || /\.(png|jpe?g|gif|webp|svg|pdf)$/i.test(path)) continue
    const folder = path.includes('/') ? path.split('/')[0] : ''; folders.get(folder)?.push(id) ?? folders.set(folder, [id])
  }
  const all = [...folders].sort((a, b) => b[1].length - a[1].length), total = all.reduce((s, x) => s + x[1].length, 0), wide = Math.max(1100, Math.sqrt(total) * 420); let x = 0, y = 0, row = 0
  for (const [folder, ids] of all) {
    const name = (id: string) => String(g.at(`${at}/pages/${id}/path`).one?.value ?? g.at(`${at}/pages/${id}/title`).one?.value ?? '').toLowerCase(), across = Math.min(ids.length, Math.max(2, Math.ceil(Math.sqrt(ids.length * 0.9)))), w = across * 310 + 30, h = Math.ceil(ids.length / across) * 230 + 30
    if (x && x + w > wide) { x = 0; y += row + 90; row = 0 }
    out.push(item(at, 'f-' + folder, { kind: 'frame', text: folder || 'Notes', x, y, w, h, z: 0, locked: true }))
    const sorted = ids.map(id => [name(id), id]).sort((a, b) => a[0] < b[0] ? -1 : 1)
    sorted.forEach(([, id], i) => out.push(item(at, id, { kind: 'note', of: `${at}/pages/${id}`, x: x + 30 + i % across * 310, y: y + 30 + Math.floor(i / across) * 230, w: 280, h: 200 })))
    x += w + 60; row = Math.max(row, h)
  }
  return out
}

// ---- The outermost ----
type Map_ = ReturnType<Programs['map']>
const UNIT = 10
export const LINES: Record<MapLink['why'], [string, string]> = { by: ['#18A8BA', 'made by'], together: ['#4fd0df', 'works on'], follows: ['#ffffff88', 'follows'], reading: ['#e6ba34', 'read the same'] }
export const home = { version: 0, map: undefined as Map_ | undefined, views: [] as View[], index: new Map<string, number>() }
export async function loadHome() {
  const [map, channels] = await Promise.all([nexus.run('@public', 'map', {}), nexus.run('@public', 'channels', {}).catch(() => [])]), wide = innerWidth / innerHeight
  const places = place(map.nodes.length, map.near, map.links.filter(l => l.why === 'by').map(l => [l.from, l.to]), wide), id = (at: string) => at.replaceAll('/', '-')
  home.map = map; home.index = new Map(map.nodes.map((n, i) => [id(n.at), i]))
  const nodes = map.nodes.map((n, i) => item('', id(n.at), { kind: 'space', of: n.at, x: places[i].x * UNIT - 330, y: places[i].y * UNIT - 220, w: 660, h: 440 }))
  const low = Math.max(2400, ...nodes.map(v => v.y + v.h)) + 600, both = channels.length > 0
  home.views = [item('', 'logo', { text: 'logo', x: -1350, y: -1650, w: 2700, h: 3300, z: 0, locked: true }), ...nodes,
    item('', 'everyone', { text: 'everyone', x: both ? -1000 : -380, y: low, w: 760, h: 440 }), ...both ? [item('', 'discord', { text: 'discord', x: 240, y: low, w: 760, h: 440 })] : []]
  home.version++; nexus.tell('home')
}
/** Everything around the middle: alike things pull, all things push, nothing overlaps. The same every time. */
function place(n: number, near: [number, number, number][], by: [number, number][], wide: number) {
  // As wide or as tall as what it is looked at on, and around the middle instead of to one side of it.
  const HOLE = wide < 0.8 ? 190 : 215, kx = Math.min(1.25, Math.max(0.75, wide)), gx = Math.min(3, Math.max(1, 1 / wide)), gy = Math.min(2, Math.max(1, wide))
  const at = Array.from({ length: n }, (_, i) => { const a = i * 2.39996, r = HOLE + 40 + 34 * Math.sqrt(i); return { x: Math.cos(a) * r * kx, y: Math.sin(a) * r } }), rounds = n > 250 ? 140 : 320
  for (let k = 0; k < rounds; k++) {
    const heat = 1 - k / rounds
    const pull = (i: number, j: number, s: number, rest: number) => { const dx = at[j].x - at[i].x, dy = at[j].y - at[i].y, d = Math.hypot(dx, dy) || 1, f = (d - rest) / d * s * 0.12 * heat; at[i].x += dx * f; at[i].y += dy * f; at[j].x -= dx * f; at[j].y -= dy * f }
    for (const [i, j, s] of near) pull(i, j, Math.min(1, s * 1.5), 110)
    for (const [i, j] of by) pull(i, j, 0.12, 130)
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const dx = at[j].x - at[i].x, dy = (at[j].y - at[i].y) * 1.15, d2 = dx * dx + dy * dy || 1, d = Math.sqrt(d2); if (d < 118) { const f = (118 - d) / d / 2; at[i].x -= dx * f; at[i].y -= dy * f; at[j].x += dx * f; at[j].y += dy * f } else if (d < 420) { const f = 260 * heat / d2 / d * 3; at[i].x -= dx * f; at[i].y -= dy * f; at[j].x += dx * f; at[j].y += dy * f } }
    const mx = at.reduce((s, p) => s + p.x, 0) / n * 0.2, my = at.reduce((s, p) => s + p.y, 0) / n * 0.2
    for (const p of at) { p.x -= mx; p.y -= my; const d = Math.hypot(p.x / (wide < 0.8 ? 0.95 : 1.1), p.y) || 1; if (d < HOLE) { p.x *= HOLE / d; p.y *= HOLE / d } else { p.x *= 1 - 0.006 * gx * heat; p.y *= 1 - 0.006 * gy * heat } }
  }
  return at
}
/** What the thing pointed at has to do with the others here. A line only for that: all of them would be a hairball. */
export function relations(g: Graph, board: string, id: string): { from: string, to: string, why: string, color: string, dash?: string }[] {
  if (board === '') { const i = home.index.get(id), m = home.map; if (i === undefined || !m) return []; const ids = [...home.index.keys()]; return m.links.filter(l => l.from === i || l.to === i).map(l => ({ from: ids[l.from], to: ids[l.to], why: LINES[l.why][1], color: LINES[l.why][0], dash: l.why === 'follows' ? '3 5' : undefined })) }
  if (!isVault(board)) return []
  const to = (a: string) => g.at(`${board}/pages/${a}/links`).map(e => String((e.value as any)?.['@'] ?? '').split('/').pop()!).values
  return [...to(id).map(x => ({ from: id, to: x, why: 'links to', color: '#18A8BA' })), ...g.children(board + '/pages').filter(x => x !== id && to(x).includes(id)).map(x => ({ from: x, to: id, why: 'linked from', color: '#e6ba34' }))]
}
