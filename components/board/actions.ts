'use client'
// What can be done to items. All of it is commits: saved, sent to everyone here, and undone as one step.
import { commits, ref } from '../../ray/Ray.ts'
import type { Commit, Value } from '../../ray/Graph.ts'
import { typeOf } from '../../nexus/files.ts'
import { fromHtml, isNote, parse } from '../../nexus/notes.ts'
import { nexus, upload, uuid } from '../client.ts'
import { around, bounds, isLine, touch, views, type Box, type Point, type View } from './geometry.ts'

import { derived, isBio, isPlayer, isProject, own } from './spaces.ts'

export type Fields = Record<string, Value | undefined>
/** What one puts on one's own place is seen by whoever sees one, unless it says otherwise. */
function ready(board: string): Commit[] {
  if (!isPlayer(board) || nexus.me !== board || g().has(own(board) + '/.who')) return []
  return g().at(board + '/name/.who').map(e => g().add(own(board) + '/.who', e.value)).values.slice()
}
/** What has a place of its own accord is written once something about it changes. */
const base = (board: string, id: string): Fields => {
  if (g().has(`${board}/items/${id}/kind`)) return {}
  const v = derived(g(), board).find(v => v.id === id); if (!v) return {}
  return { kind: v.kind, x: v.x, y: v.y, w: v.w, h: v.h || 300, z: v.z, ...v.text ? { text: v.text } : {}, ...v.of ? { of: ref(v.of) } : {} }
}
const g = () => nexus.graph
export const top = (board: string) => views(g(), board).reduce((m, v) => Math.max(m, v.z), 0) + 1
export function make(board: string, fields: Fields, more: Commit[] = []) { const id = uuid().slice(0, 12); nexus.commit(...ready(board), ...more, ...commits(g(), `${board}/items/${id}`, { z: top(board), ...fields })); return id }
export const change = (board: string, all: Iterable<[string, Fields]>) => nexus.commit(...ready(board), ...[...all].flatMap(([id, f]) => commits(g(), `${board}/items/${id}`, { ...base(board, id), ...f })))
export function remove(board: string, ids: Iterable<string>) {
  // Who someone is, and that there is something about them, stays.
  const fixed = (v: View) => v.kind === 'panel' && (v.text === 'face' || !v.of && v.text !== 'reading') || v.kind === 'space' && !!v.of && isBio(v.of) && isPlayer(board)
  const some = views(g(), board).filter(v => new Set(ids).has(v.id)), all = some.filter(v => !fixed(v)), there = new Set(derived(g(), board).map(v => v.id))
  if (some.length && !all.length) return nexus.say('This is always here. It can be moved')
  // Here a project or a note isn't only shown: this is where it is.
  const things = isProject(board) ? [] : all.filter(v => v.kind !== 'panel' && v.of?.startsWith(board + '/')), title = (v: View) => String(g().at(v.of + '/title').one?.value ?? 'this')
  if (things.length && !confirm(things.length === 1 ? `Remove “${title(things[0])}” and everything in it?` : `Remove ${things.length} things and everything in them?`)) return
  nexus.commit(...ready(board), ...all.filter(v => !things.includes(v)).flatMap(v => there.has(v.id) ? [g().set(v.at + '/kind', 'gone')] : [g().drop(v.at)]), ...things.filter(v => g().has(v.at + '/kind')).map(v => g().drop(v.at)), ...things.map(v => g().drop(v.of!)))
}
/** A part of oneself, put here. What was taken away comes back where it was. */
export function piece(board: string, text: string, p: Point): string {
  const at = `${board}/items/${text}`
  if (g().at(at + '/kind').one?.value === 'gone') { nexus.commit(...g().has(at + '/x') ? [g().set(at + '/kind', 'panel')] : [g().drop(at)]); return text }
  const w = text === 'reading' ? 500 : 400, h = 200, all = views(g(), board).filter(v => !isLine(v)), b = around(all), here = { x: p.x - w / 2, y: p.y - h / 2, w, h }
  // Over nothing: below everything, when there is something where one looks.
  const free = b && all.some(v => touch(v, here)) ? { x: b.x, y: b.y + b.h + 16 } : here
  return make(board, { kind: 'panel', text, of: ref(nexus.me!), x: free.x, y: free.y, w, h })
}

/** Items as they are, to put elsewhere: here, on another board, or in another window. */
export function copy(board: string, ids: Iterable<string>) {
  return [...ids].filter(id => { const v = views(g(), board).find(v => v.id === id); return v?.kind !== 'panel' || v.of && v.text !== 'face' }).map(id => { const at = `${board}/items/${id}`, f: Fields = { id, ...base(board, id) }; for (const k of g().children(at)) if (k !== '.who') { const x = g().at(`${at}/${k}`).one; if (x) f[k] = x.value } return f })
}
export function paste(board: string, items: Fields[], to?: Point | null): string[] {
  const ids = new Map(items.map(x => [String(x.id), uuid().slice(0, 12)])), groups = new Map<string, string>(), boxes = items.filter(x => x.kind !== 'line' && x.kind !== 'arrow').map(x => ({ x: Number(x.x) || 0, y: Number(x.y) || 0, w: Number(x.w) || 1, h: Number(x.h) || 1 })), b = around(boxes.length ? boxes : items.map(x => ({ x: (x.from as any)?.x ?? 0, y: (x.from as any)?.y ?? 0, w: 1, h: 1 })))
  if (!b) return []
  const dx = to ? to.x - b.x - b.w / 2 : to === null ? 0 : 24, dy = to ? to.y - b.y - b.h / 2 : to === null ? 0 : 24; let z = top(board)
  const end = (x: any) => x && typeof x === 'object' ? { x: (Number(x.x) || 0) + dx, y: (Number(x.y) || 0) + dy, ...ids.has(x.item) ? { item: ids.get(x.item)! } : {} } : undefined
  nexus.commit(...ready(board), ...items.sort((a, b) => Number(a.z) - Number(b.z)).flatMap(({ id, group, answer, ...f }) => commits(g(), `${board}/items/${ids.get(String(id))}`, { ...f, x: (Number(f.x) || 0) + dx, y: (Number(f.y) || 0) + dy, z: z++, from: end(f.from), to: end(f.to), group: group ? groups.get(String(group)) ?? (groups.set(String(group), uuid().slice(0, 8)), groups.get(String(group))) : undefined })))
  return [...ids.values()]
}
export function order(board: string, ids: Set<string>, front: boolean) { const all = views(g(), board), some = all.filter(v => ids.has(v.id)).sort((a, b) => a.z - b.z), least = all.reduce((m, v) => Math.min(m, v.z), 0); change(board, some.map((v, i) => [v.id, { z: front ? top(board) + i : least - some.length + i }])) }
export function align(board: string, some: View[], how: string) {
  const find = (id: string) => some.find(v => v.id === id), all = some.filter(v => !isLine(v)), b = around(all.map(v => bounds(v, find))); if (!b) return
  if (how === 'across' || how === 'down') {
    const k = how === 'across' ? 'x' : 'y', s = how === 'across' ? 'w' : 'h', sorted = all.sort((p, q) => p[k] - q[k]), gap = (b[s] - sorted.reduce((n, v) => n + v[s], 0)) / Math.max(1, sorted.length - 1); let at = b[k]
    return change(board, sorted.map(v => { const x = at; at += v[s] + gap; return [v.id, { [k]: x }] }))
  }
  if (how === 'grid') { const n = Math.ceil(Math.sqrt(all.length)), w = Math.max(...all.map(v => v.w)) + 24, h = Math.max(...all.map(v => v.h)) + 24; return change(board, all.sort((p, q) => p.y - q.y || p.x - q.x).map((v, i) => [v.id, { x: b.x + i % n * w, y: b.y + Math.floor(i / n) * h }])) }
  change(board, all.map(v => [v.id, how === 'left' ? { x: b.x } : how === 'right' ? { x: b.x + b.w - v.w } : how === 'top' ? { y: b.y } : how === 'bottom' ? { y: b.y + b.h - v.h } : how === 'centre' ? { x: b.x + b.w / 2 - v.w / 2 } : { y: b.y + b.h / 2 - v.h / 2 }]))
}
/** An address becomes what it points at: something here as itself, a Discord message as its conversation, the rest as an embed. */
export async function place(board: string, url: string, p: Point) {
  const u = new URL(url), centred = (w: number, h: number) => ({ x: p.x - w / 2, y: p.y - h / 2, w, h })
  if (/(^|\.)discord(app)?\.com$/.test(u.hostname) && /^\/channels\/\d+\/\d+/.test(u.pathname)) {
    const c = await nexus.run('@public', 'chat', { url, count: 15 })
    // A channel is what is said there last; a message is where it begins.
    return make(board, { kind: 'chat', ...centred(440, 420), of: { '@': c.channel, ...u.pathname.split('/')[4] ? { from: c.first } : {}, count: 15 } })
  }
  if (u.origin === location.origin) { const at = decodeURIComponent(u.pathname.slice(1)); if (at.startsWith('@')) return put(board, at, p) }
  if (/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(u.pathname)) return make(board, { kind: 'image', url, ...centred(360, 270) })
  const id = make(board, { kind: 'embed', url, ...centred(480, 340) })
  const preview = await nexus.run('@public', 'preview', { url }).catch(() => ({ title: url, frame: null }))
  if (g().has(`${board}/items/${id}/kind`)) nexus.commit(g().set(`${board}/items/${id}/preview`, JSON.parse(JSON.stringify(preview))))
  return id
}
export function put(board: string, at: string, p: Point) {
  const parts = at.split('/'), [kind, w, h] = parts[1] === 'projects' && parts.length % 2 ? ['space', 420, 300] : parts[1] === 'notes' ? ['note', 280, 220] : parts[1] === 'reading' ? ['reading', 320, 130] : parts[1] === 'discord' ? ['chat', 440, 420] : ['ref', 260, 90]
  const of = kind === 'chat' ? { '@': parts.slice(0, 3).join('/'), ...parts[4] ? { from: parts[4] } : {}, count: 15 } : ref(kind === 'ref' ? parts[0] : at)
  return make(board, { kind: kind as string, of, x: p.x - Number(w) / 2, y: p.y - Number(h) / 2, w, h })
}
type Dropped = { file: File, w: number, h: number, text?: string }
async function sized(file: File): Promise<Dropped> {
  if (isNote(file.name) || /\.html?$/i.test(file.name)) {
    const said = await file.text(), x = isNote(file.name) ? parse(file.name, said) : fromHtml(said), title = x.title || file.name
    return { file, w: 320, h: 240, text: (/^\s*#\s/.test(x.text) ? x.text : `# ${title}\n\n${x.text}`).slice(0, 1e6) }
  }
  const type = typeOf(file.name, file.type)
  if (type.startsWith('image/')) {
    const svg = /svg/.test(type), i = new Image(), from = URL.createObjectURL(new Blob([file], { type })); i.src = from; await i.decode().catch(() => {}); URL.revokeObjectURL(from); let w = i.naturalWidth, h = i.naturalHeight
    // Without a size of its own, a drawing has the shape of what it draws.
    if (svg) { const head = /<svg\b[^>]*>/i.exec(await file.text())?.[0] ?? '', box = /viewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(head); if (box && (!w || !h || !/\swidth\s*=\s*["']\s*[\d.]+(px)?\s*["']/i.test(head))) { w = +box[1]; h = +box[2] } }
    if (!w || !h) return { file, w: 320, h: 240 }
    const s = svg ? Math.min(360 / Math.max(w, h), 4) : Math.min(1, 560 / Math.max(w, h)); return { file, w: w * Math.max(s, svg ? 120 / Math.max(w, h) : 0), h: h * Math.max(s, svg ? 120 / Math.max(w, h) : 0) }
  }
  if (/pdf|epub|ebook|djvu|postscript/.test(type)) return { file, w: 300, h: 424 }
  if (/officedocument|opendocument|msword|^text/.test(type)) return { file, w: 300, h: 360 }
  return { file, w: 320, h: /^audio/.test(type) ? 100 : /^video/.test(type) ? 240 : 110 }
}
/** The place nearest to where one looks with nothing there yet. */
function room(board: string, p: Point, w: number, h: number): Point {
  const all = views(g(), board).filter(v => !isLine(v)), free = (x: number, y: number) => !all.some(v => touch(v, { x: x - 20, y: y - 20, w: w + 40, h: h + 40 })), x = p.x - w / 2, y = p.y - h / 2
  if (free(x, y)) return { x, y }
  for (let ring = 1; ring < 60; ring++) for (let k = 0; k < 8 + ring * 4; k++) { const a = k / (8 + ring * 4) * 2 * Math.PI, to = { x: x + Math.cos(a) * ring * 90, y: y + Math.sin(a) * ring * 90 }; if (free(to.x, to.y)) return to }
  const b = around(all)!; return { x: b.x, y: b.y + b.h + 40 }
}
/** Files, put here: side by side, as what they are. `free`: where there is room for them; `hidden`: for oneself only. */
export async function drop(board: string, files: File[], p: Point, o: { free?: boolean, hidden?: boolean, there?: (ids: string[], box: Box) => void } = {}) {
  const all: Dropped[] = []; for (const f of files) all.push(await sized(f))
  const wide = Math.max(...all.map(x => x.w), Math.sqrt(all.reduce((s, x) => s + (x.w + 24) * (x.h + 24), 0)) * 1.4), spots: Point[] = []; let x = 0, y = 0, row = 0, w = 0
  for (const f of all) { if (x && x + f.w > wide) { x = 0; y += row + 24; row = 0 } spots.push({ x, y }); x += f.w + 24; w = Math.max(w, x - 24); row = Math.max(row, f.h) }
  const h = y + row, from = o.free ? room(board, p, w, h) : { x: p.x - w / 2, y: p.y - h / 2 }
  // All of them at once: so taken back at once too.
  const ids = all.map(() => uuid().slice(0, 12)), z = top(board)
  nexus.commit(...ready(board), ...all.flatMap((f, i) => [...o.hidden ? [g().set(`${board}/items/${ids[i]}/.who`, '@none')] : [], ...commits(g(), `${board}/items/${ids[i]}`, { kind: f.text === undefined ? 'image' : 'note', ...f.text === undefined ? {} : { text: f.text }, x: from.x + spots[i].x, y: from.y + spots[i].y, w: f.w, h: f.h, z: z + i })]))
  o.there?.(ids, { ...from, w, h })
  for (const [i, f] of all.entries()) if (f.text === undefined) try { await upload(`${board}/items/${ids[i]}/file`, f.file) } catch (e) { nexus.say((e as Error).message); remove(board, [ids[i]]) }
}
