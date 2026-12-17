import type { Graph } from '../../ray/Graph.ts'
import { isRef, type Ref } from '../../ray/Ray.ts'
import { derived, dress, isBio, isPlayer, isVault, laid, tallOf, onOf } from './spaces.ts'
import { KINDS, type Answer, type End, type File, type Kind, type Preview } from '../../nexus/Nexus.ts'

export type Box = { x: number, y: number, w: number, h: number }
export type Point = { x: number, y: number }
export type Camera = { x: number, y: number, z: number }
export type View = Box & {
  id: string, at: string, kind: Kind, z: number, text: string, versions: number, color: string, fill: string, size: string, dash: string, locked: boolean, group: string
  points: number[], from: End, to: End, of?: string, chat?: { from?: string, count?: number }, url: string, file?: File, preview?: Preview, answer?: Answer, standing: boolean, made: boolean
  /** How many times as large as it is by itself: what matters more is seen from further. */
  k?: number
}
export const COLORS: Record<string, string> = { white: '#f2f2f2', grey: '#8f99a8', teal: '#18a8ba', blue: '#5b9bff', violet: '#b18cff', red: '#f8716f', orange: '#fb923c', yellow: '#e6ba34', green: '#4cc38a', pink: '#f28bc1' }
export const TEXT: Record<string, number> = { s: 15, m: 21, l: 32, xl: 52 }, STROKE: Record<string, number> = { s: 2, m: 3.5, l: 5.5, xl: 10 }
const num = (x: unknown, or: number, least = -1e7) => typeof x === 'number' && Number.isFinite(x) ? Math.max(least, Math.min(1e7, x)) : or
const end = (x: any): End => ({ x: num(x?.x, 0), y: num(x?.y, 0), item: typeof x?.item === 'string' ? x.item : undefined })
const str = (x: unknown) => typeof x === 'string' ? x : ''

const kept = new WeakMap<Graph, Map<string, { version: number, view: View }>>()
/** An item as something to draw: whatever anyone wrote there, every field is what it should be. */
export function view(graph: Graph, at: string): View {
  let all = kept.get(graph); if (!all) kept.set(graph, all = new Map())
  const version = graph.version(at), had = all.get(at); if (had?.version === version) return had.view
  const one = (f: string): any => graph.at(`${at}/${f}`).one?.value, kind = one('kind'), of = one('of') as Ref | undefined, texts = graph.at(at + '/text'), points = one('points')
  const v: View = { id: at.slice(at.lastIndexOf('/') + 1), at, kind: KINDS.includes(kind) ? kind : 'text', x: num(one('x'), 0), y: num(one('y'), 0), w: num(one('w'), 100, 1), h: num(one('h'), 100, 1), z: num(one('z'), 0),
    text: str(texts.one?.value), versions: new Set([...texts].map(e => e.value)).size, color: Object.hasOwn(COLORS, str(one('color'))) ? one('color') : 'white', fill: str(one('fill')) || 'none', size: Object.hasOwn(TEXT, str(one('size'))) ? one('size') : 'm', dash: str(one('dash')) || 'solid',
    locked: one('locked') === true, group: str(one('group')), points: Array.isArray(points) ? points.filter(p => typeof p === 'number' && Number.isFinite(p)) : [], from: end(one('from')), to: end(one('to')), of: isRef(of) ? of['@'] : undefined, chat: of as any,
    url: str(one('url')), file: one('file'), preview: one('preview') && typeof one('preview') === 'object' ? one('preview') : undefined, answer: one('answer') && Array.isArray(one('answer').sources) ? one('answer') : undefined, standing: one('standing') === true, made: graph.at(at + '/kind').one?.who === '@nexus' }
  all.set(at, { version, view: v }); return v
}
const shown = new Map<string, View>()
/** Everything in a Space, as one looks at it now. */
export function views(graph: Graph, board: string): View[] {
  const all = placed(graph, board), l = isVault(board) ? undefined : laid(graph, board); if (!l) return all
  return all.flatMap(v => { const p = l.spots.get(v.id); if (!p) return []; const key = `${board}|${v.id}`, k = l.scale.get(v.id) ?? 1, x = p.x - v.w * k / 2, y = p.y - v.h * k / 2, had = shown.get(key) as any; if (had?.was === v && had.x === x && had.y === y && had.k === k) return [had]; const now = { ...v, x, y, w: v.w * k, h: v.h * k, k, was: v } as View; shown.set(key, now); return [now] })
}
/** What was put in a Space, and what is there of its own accord and wasn't moved. */
export function placed(graph: Graph, board: string): View[] {
  let put = board ? graph.children(board + '/items').filter(id => graph.has(`${board}/items/${id}/kind`)).map(id => view(graph, `${board}/items/${id}`)) : []
  const own = derived(graph, board); if (!own.length) return put.map(dress)
  // Notes of an import lie where the way one sees them puts them.
  if (isVault(board)) put = put.filter(v => v.id !== 'info' && !graph.has(`${board}/pages/${v.id}/title`))
  // Taken away, what has a place of its own accord is written as that.
  const gone = new Set(put.filter(v => v.kind === 'gone').map(v => v.id)); put = put.filter(v => v.kind !== 'gone')
  // Wherever it was moved to, it is as tall as what is in it.
  put = put.map(v => { const of = board + '/about'; return v.id !== 'about' || !isPlayer(board) ? v : { ...v, kind: 'space', of, text: '', w: Math.max(300, v.w), h: tallOf(graph, of, Math.max(300, v.w)) } })
  // On a person's own place, what one can't see isn't shown as missing.
  put = put.filter(v => !(v.kind === 'panel' && ['import', 'settings', 'new'].includes(v.text)) && (v.kind !== 'space' || !v.of?.startsWith(board + '/') || graph.has(v.of + '/title') || graph.has(v.of + '/kind') || isBio(v.of)))
  if (isPlayer(board)) put = put.filter(v => !(v.kind === 'space' && v.of && v.id.startsWith('n-') && onOf(v.of)))
  const ids = new Set(put.map(v => v.id)), shown = new Set(put.map(v => v.kind === 'space' ? v.of : undefined))
  return [...put, ...own.filter(v => !ids.has(v.id) && !gone.has(v.id) && !(v.kind === 'space' && shown.has(v.of)))].map(dress)
}
export const isLine = (v: View) => v.kind === 'line' || v.kind === 'arrow'
export const centre = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const within = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
export const touch = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Where a line from outside towards the middle of a box meets it. */
function meet(b: Box, from: Point, kind: Kind, gap: number): Point {
  const c = centre(b), dx = from.x - c.x, dy = from.y - c.y, w = b.w / 2 + gap, h = b.h / 2 + gap
  if (!dx && !dy) return c
  const t = kind === 'ellipse' ? 1 / Math.hypot(dx / w, dy / h) : kind === 'diamond' ? 1 / (Math.abs(dx) / w + Math.abs(dy) / h) : Math.min(w / (Math.abs(dx) || 1e-9), h / (Math.abs(dy) || 1e-9))
  return t >= 1 ? { x: from.x, y: from.y } : { x: c.x + dx * t, y: c.y + dy * t }
}
/** The ends of a line, wherever what they hold on to is now. */
export function ends(v: View, find: (id: string) => View | undefined): [Point, Point] {
  const a = v.from.item ? find(v.from.item) : undefined, b = v.to.item ? find(v.to.item) : undefined, p = a ? centre(a) : v.from, q = b ? centre(b) : v.to
  return [a ? meet(a, q, a.kind, 5) : p, b ? meet(b, p, b.kind, v.kind === 'arrow' ? 8 : 5) : q]
}
export const bounds = (v: View, find: (id: string) => View | undefined): Box => { if (!isLine(v)) return v; const [a, b] = ends(v, find); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) || 1, h: Math.abs(a.y - b.y) || 1 } }
export function around(all: Box[]): Box | undefined { if (!all.length) return; const x = Math.min(...all.map(b => b.x)), y = Math.min(...all.map(b => b.y)); return { x, y, w: Math.max(...all.map(b => b.x + b.w)) - x, h: Math.max(...all.map(b => b.y + b.h)) - y } }
/** What is inside a Space, as its boundary: it grows with it, so there is always room. */
export function boundary(all: View[], held?: { box: Box }): Box {
  const find = (id: string) => all.find(v => v.id === id), b = around([...all.map(v => bounds(v, find)), ...held ? [held.box] : []]) ?? { x: -450, y: -300, w: 900, h: 600 }, bio = all.some(v => v.kind === 'panel' && v.text === 'face'), w = bio ? b.w + 40 : Math.max(900, b.w + 160), h = bio ? b.h + 40 : Math.max(600, b.h + 160)
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h }
}
export const HEAD = 38
/** How that boundary lies in the card it is seen through from outside. */
export function fit(b: Box, w: number, h: number) { const s = Math.min(w / b.w, Math.max(1, h - HEAD) / b.h); return { s, x: (w - b.w * s) / 2, y: HEAD + (h - HEAD - b.h * s) / 2 } }
export function smooth(points: number[], scale = 1) {
  if (points.length < 4) return points.length ? `M${points[0]} ${points[1]}l.01 0` : ''
  let d = `M${points[0] * scale} ${points[1] * scale}`
  for (let i = 2; i < points.length - 2; i += 2) d += `Q${points[i] * scale} ${points[i + 1] * scale} ${(points[i] + points[i + 2]) / 2 * scale} ${(points[i + 1] + points[i + 3]) / 2 * scale}`
  return d + `L${points.at(-2)! * scale} ${points.at(-1)! * scale}`
}
/** Fewer points that draw the same (Ramer–Douglas–Peucker). */
export function thin(p: number[], least: number): number[] {
  if (p.length < 6) return p
  const keep = new Set([0, p.length - 2]), todo: [number, number][] = [[0, p.length - 2]]
  while (todo.length) { const [a, b] = todo.pop()!; let far = 0, at = -1; const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], l = Math.hypot(dx, dy) || 1e-9
    for (let i = a + 2; i < b; i += 2) { const d = l < 1e-6 ? Math.hypot(p[i] - p[a], p[i + 1] - p[a + 1]) : Math.abs(dy * p[i] - dx * p[i + 1] + p[b] * p[a + 1] - p[b + 1] * p[a]) / l; if (d > far) { far = d; at = i } }
    if (far > least) { keep.add(at); todo.push([a, at], [at, b]) } }
  return [...keep].sort((a, b) => a - b).flatMap(i => [p[i], p[i + 1]])
}
export const dashes = (dash: string, w: number) => dash === 'dashed' ? `${w * 3} ${w * 2.5}` : dash === 'dotted' ? `0 ${w * 2.2}` : undefined
