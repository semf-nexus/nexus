'use client'
// What can be done to items. All of it is commits: saved, sent to everyone here, and undone as one step.
import { commits, ref } from '../../ray/Ray.ts'
import type { Commit, Value } from '../../ray/Graph.ts'
import { nexus, upload, uuid } from '../client.ts'
import { around, bounds, COLORS, ends, isLine, smooth, STROKE, TEXT, touch, views, type Box, type Point, type View } from './geometry.ts'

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
    return make(board, { kind: 'chat', ...centred(440, 420), of: { '@': c.channel, from: c.first, count: 15 } })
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
export async function drop(board: string, files: File[], p: Point) {
  let i = 0
  for (const file of files) {
    const at = { x: p.x + i * 30, y: p.y + i++ * 30 }
    if (/\.(md|markdown|txt)$/i.test(file.name)) { make(board, { kind: 'note', text: await file.text(), x: at.x - 160, y: at.y - 120, w: 320, h: 240 }); continue }
    let w = 320, h = /^audio/.test(file.type) ? 100 : /^(video|application\/pdf)/.test(file.type) ? 240 : 60
    if (file.type.startsWith('image/')) { const b = await createImageBitmap(file).catch(() => undefined); if (b) { const s = Math.min(1, 560 / Math.max(b.width, b.height)); w = b.width * s; h = b.height * s } else h = 240 }
    const id = make(board, { kind: 'image', x: at.x - w / 2, y: at.y - h / 2, w, h })
    try { await upload(`${board}/items/${id}/file`, file) } catch (e) { nexus.say((e as Error).message); remove(board, [id]) }
  }
}
const esc = (x: string) => x.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
/** A picture of it, with nothing in it that has to be fetched. */
export function toSvg(some: View[], titles: (v: View) => string): { svg: string, b: Box } | undefined {
  const find = (id: string) => some.find(v => v.id === id), b0 = around(some.map(v => bounds(v, find))); if (!b0) return
  const b = { x: b0.x - 30, y: b0.y - 30, w: b0.w + 60, h: b0.h + 60 }
  const wrap = (t: string, w: number, size: number, max = 99) => t.split('\n').flatMap(l => { const n = Math.max(4, Math.floor(w / size / 0.58)), out: string[] = []; let now = ''; for (const x of l.split(' ')) { if (now && now.length + x.length + 1 > n) { out.push(now); now = x } else now = now ? now + ' ' + x : x } return [...out, now] }).slice(0, max)
  const text = (t: string, x: number, y: number, w: number, size: number, color: string, max?: number, mid?: boolean) => `<text font-size="${size}" fill="${color}"${mid ? ' text-anchor="middle"' : ''}>${wrap(t, w, size, max).map((l, i) => `<tspan x="${mid ? x + w / 2 : x}" y="${y + size * (1 + i * 1.35)}">${esc(l)}</tspan>`).join('')}</text>`
  const body = [...some].sort((p, q) => (p.kind === 'frame' ? -1 : 0) - (q.kind === 'frame' ? -1 : 0) || p.z - q.z).map(v => {
    const c = COLORS[v.color], w = STROKE[v.size], size = TEXT[v.size], fill = v.fill === 'solid' ? c : v.fill === 'semi' ? c + '2e' : 'none', line = `stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`
    if (isLine(v)) { const [p, q] = ends(v, find), r = Math.atan2(q.y - p.y, q.x - p.x), n = w * 2.4 + 6; return `<path d="M${p.x} ${p.y}L${q.x} ${q.y}${v.kind === 'arrow' ? `M${q.x - Math.cos(r - .45) * n} ${q.y - Math.sin(r - .45) * n}L${q.x} ${q.y}L${q.x - Math.cos(r + .45) * n} ${q.y - Math.sin(r + .45) * n}` : ''}" fill="none" ${line}/>${v.text ? text(v.text, (p.x + q.x) / 2 - 100, (p.y + q.y) / 2 - size, 200, size * .75, c, 2, true) : ''}` }
    if (v.kind === 'draw') return `<path transform="translate(${v.x} ${v.y})" d="${smooth(v.points)}" fill="${v.fill === 'none' ? 'none' : fill}" ${line}/>`
    const mid = () => { const n = wrap(v.text, v.w - 16, size * .85).length; return v.text ? text(v.text, v.x + 8, v.y + v.h / 2 - n * size * .85 * 1.35 / 2, v.w - 16, size * .85, v.fill === 'solid' ? '#0a1214' : c, 99, true) : '' }
    if (v.kind === 'rectangle') return `<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="5" fill="${fill}" ${line}/>${mid()}`
    if (v.kind === 'ellipse') return `<ellipse cx="${v.x + v.w / 2}" cy="${v.y + v.h / 2}" rx="${v.w / 2}" ry="${v.h / 2}" fill="${fill}" ${line}/>${mid()}`
    if (v.kind === 'diamond') return `<path d="M${v.x + v.w / 2} ${v.y}L${v.x + v.w} ${v.y + v.h / 2}L${v.x + v.w / 2} ${v.y + v.h}L${v.x} ${v.y + v.h / 2}Z" fill="${fill}" ${line}/>${mid()}`
    if (v.kind === 'text') return text(v.text, v.x, v.y, v.w, size, c)
    if (v.kind === 'sticky') return `<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="3" fill="${v.color === 'white' ? COLORS.yellow : c}"/>${text(v.text, v.x + 14, v.y + 10, v.w - 28, size * .85, '#10191a')}`
    if (v.kind === 'frame') return `<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="4" fill="none" stroke="#555"/>${text(v.text, v.x, v.y - 24, v.w, 14, '#aaa', 1)}`
    return `<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="6" fill="#101112" stroke="#444"/>${text(titles(v), v.x + 12, v.y + 8, v.w - 24, 14, '#fff', Math.max(1, Math.floor(v.h / 19) - 1))}`
  }).join('')
  return { b, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${b.w}" height="${b.h}" font-family="Courier New, monospace"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#0a0a0a"/>${body}</svg>` }
}
export async function save(name: string, some: View[], kind: 'svg' | 'png') {
  const titles = (v: View) => { const of = v.of ? g().at(v.of + '/title').one?.value ?? g().at(v.of + '/name').one?.value : undefined; return String(of ?? v.preview?.title ?? v.file?.name ?? (v.text || v.url)) }
  const made = toSvg(some, titles); if (!made) return
  let blob = new Blob([made.svg], { type: 'image/svg+xml' })
  if (kind === 'png') {
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(made.svg); await img.decode()
    const s = Math.min(2, 8000 / Math.max(made.b.w, made.b.h)), canvas = document.createElement('canvas'); canvas.width = made.b.w * s; canvas.height = made.b.h * s; canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    blob = await new Promise(f => canvas.toBlob(b => f(b!), 'image/png'))
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name || 'board'}.${kind}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
