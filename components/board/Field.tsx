'use client'
// Many things seen from afar, drawn instead of built: thousands of them move along as one zooms. What is near enough to
// read is left to the things themselves.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Camera, Point } from './geometry.ts'
import { within } from './geometry.ts'
import type { Laid, Region, Thing } from './ways.ts'

/** From this wide on the screen something is itself; before that a card with its name, its outline, and before that a dot. */
export const NEAR = 130, NAMED = 46, OUTLINE = 28, PAGE = 16
const HUES = ['#18a8ba', '#e6ba34', '#b18cff', '#4cc38a', '#fb923c', '#5b9bff', '#f28bc1', '#f8716f', '#8fd14f', '#d7a3ff', '#5fd6c6', '#ffd37a']
export const hue = (n: number | undefined) => n === undefined || n < 0 ? '#8f99a8' : HUES[n % HUES.length]
const MONO = `'Courier New', Courier, monospace`, TITLE = `Belleza, 'Gill Sans', sans-serif`
type Look = { hover?: string, lit?: Set<string>, cards?: boolean, big?: number, /** Nothing from elsewhere: then it can't be saved. */ own?: boolean, from?: Map<string, Point>, t?: number }

// ---- Pages and pictures, seen from afar ----
/** Kept small: thousands of photographs as they are would fill any memory. */
const SMALL = 420, KEEP = 700
const pictures = new Map<string, HTMLCanvasElement | undefined>(), painters = new Set<() => void>(), missed = new Map<string, number>(); let coming = 0
const foreign = (url: string) => !url.startsWith('/')
/** The picture of it if it is here, or else, when it is `wanted`, soon. A few at a time, what is looked at now first. */
function seenAs(url: string, wanted = true): HTMLCanvasElement | undefined {
  if (pictures.has(url)) { const had = pictures.get(url); if (had) { pictures.delete(url); pictures.set(url, had) } return had }
  if (!wanted || coming >= 6 || typeof Image === 'undefined') return
  const i = new Image(), limit = setTimeout(() => done(false), 20_000); let over = false
  const done = (is: boolean) => {
    if (over) return; over = true; clearTimeout(limit); coming--
    const w = i.naturalWidth || 300, h = i.naturalHeight || 200, k = Math.min(1, SMALL / Math.min(w, h), 1600 / Math.max(w, h)), e = document.createElement('canvas')
    if (is) { e.width = Math.max(1, Math.round(w * k)); e.height = Math.max(1, Math.round(h * k)); const x = e.getContext('2d')!; x.imageSmoothingQuality = 'high'; try { x.drawImage(i, 0, 0, e.width, e.height); pictures.set(url, e) } catch { is = false } }
    // It can still be on its way here: asked for again soon, and after that now and then.
    if (!is) { const n = missed.get(url) ?? 0; missed.set(url, n + 1); setTimeout(() => { pictures.delete(url); for (const f of painters) f() }, n < 3 ? 4000 : 120_000) }
    if (pictures.size > KEEP) for (const [u, x] of pictures) if (x) { pictures.delete(u); break }
    for (const f of painters) f()
  }
  coming++; pictures.set(url, undefined); i.referrerPolicy = 'no-referrer'; i.decoding = 'async'; i.src = url; i.decode().then(() => done(true), () => done(i.complete && i.naturalWidth > 0))
}
const look = (t: Thing) => t.page ?? t.picture
/** All the pictures in it, for who can't wait for them. */
export async function gathered(l: Laid) { const all = l.things.map(look).filter(x => x !== undefined && !foreign(x)).slice(0, KEEP - 100) as string[]; for (let n = 0; n < 150; n++) { for (const x of all) seenAs(x); if (!coming && all.every(x => pictures.has(x))) return; await new Promise(f => setTimeout(f, 100)) } }
/** From where on it is more than a dot. A page is known by its shape, a picture by what is on it. */
const outlined = (t: Thing) => look(t) ? PAGE : OUTLINE
/** Its name is written under it, not on it. */
const named = (t: Thing) => !!t.page || !!t.only
/** As much of the picture as fills this. */
function fill(x: CanvasRenderingContext2D, i: HTMLCanvasElement, a: number, b: number, w: number, h: number) { const k = Math.max(w / i.width, h / i.height), sw = w / k, sh = h / k; x.drawImage(i, (i.width - sw) / 2, (i.height - sh) * 0.3, sw, sh, a, b, w, h) }

const clamp = (a: number, x: number, b: number) => Math.max(a, Math.min(b, x))
function wrap(x: CanvasRenderingContext2D, text: string, wide: number, lines: number): string[] {
  const out: string[] = []; let now = ''
  for (const w of text.split(/\s+/)) { const next = now ? now + ' ' + w : w; if (x.measureText(next).width <= wide || !now) now = next; else { out.push(now); now = w } if (out.length === lines) break }
  if (out.length < lines && now) out.push(now); else if (out.length === lines) out[lines - 1] += '…'
  return out.map(l => { if (x.measureText(l).width <= wide) return l; while (l.length > 2 && x.measureText(l + '…').width > wide) l = l.slice(0, -1); return l.replace(/…$/, '') + '…' })
}
export function draw(x: CanvasRenderingContext2D, l: Laid, c: Camera, size: { w: number, h: number }, o: Look = {}) {
  const { z } = c, X = (n: number) => (n - c.x) * z, Y = (n: number) => (n - c.y) * z, taken: [number, number, number, number][] = [], free = (a: number, b: number, w: number, h: number) => !taken.some(t => a < t[0] + t[2] && t[0] < a + w && b < t[1] + t[3] && t[1] < b + h)
  const spot = (id: string): Point => { const to = l.spots.get(id)!, from = o.t !== undefined && o.t < 1 ? o.from?.get(id) : undefined; return from ? { x: from.x + (to.x - from.x) * o.t!, y: from.y + (to.y - from.y) * o.t! } : to }
  const around = o.hover ? new Set([o.hover, ...l.near.get(o.hover) ?? []]) : undefined, shown = (id: string) => around ? around.has(id) : !o.lit || o.lit.has(id), moving = o.t !== undefined && o.t < 1
  x.lineJoin = 'round'
  // ---- What things lie in ----
  const here = l.regions.filter(r => X(r.x + r.w) > 0 && X(r.x) < size.w && Y(r.y + r.h) > 0 && Y(r.y) < size.h && r.w * z > 5)
  for (const r of here) {
    x.beginPath(); r.round ? x.ellipse(X(r.x + r.w / 2), Y(r.y + r.h / 2), r.w / 2 * z, r.h / 2 * z, 0, 0, 7) : x.roundRect(X(r.x), Y(r.y), r.w * z, r.h * z, clamp(2, 40 * z, 14))
    x.globalAlpha = (around || o.lit ? 0.65 : 1) * (moving ? o.t! : 1); const h = hue(r.hue); x.fillStyle = h + (r.level ? '12' : '0e'); x.fill(); x.strokeStyle = h + (r.level ? '38' : '5c'); x.lineWidth = r.level ? 1 : 1.3; x.stroke()
  }
  x.globalAlpha = 1
  // ---- What links what ----
  const line = (a: Point, b: Point) => { x.moveTo(X(a.x), Y(a.y)); x.lineTo(X(b.x), Y(b.y)) }
  if (l.way === 'graph' || l.way === 'map') {
    // Between what can be told apart at this distance more than between the rest.
    const near = new Path2D(), far = new Path2D(), k = (id: string) => (l.scale.get(id) ?? 1) * 280 * z, show = new Map(l.things.map(t => { const p = spot(t.id), a = X(p.x), b = Y(p.y); return [t.id, a > -size.w && a < 2 * size.w && b > -size.h && b < 2 * size.h] })); let n = 0
    for (const [id, to] of l.near) for (const b of to) if (id < b && (show.get(id) || show.get(b))) { const p = spot(id), q = spot(b), path = Math.min(k(id), k(b)) > 9 ? near : far; path.moveTo(X(p.x), Y(p.y)); path.lineTo(X(q.x), Y(q.y)); n++ }
    const much = (around || o.lit ? 0.3 : 1) * (l.way === 'graph' ? 1 : 0.3), thin = clamp(0.35, 18 / Math.sqrt(n + 1), 1); x.strokeStyle = '#ffffff'; x.lineWidth = 1; x.globalAlpha = 0.3 * much * thin; x.stroke(near); x.globalAlpha = 0.13 * much * thin; x.stroke(far); x.globalAlpha = 1
  }
  if (o.hover && l.spots.has(o.hover)) { x.beginPath(); for (const b of l.near.get(o.hover) ?? []) line(spot(o.hover), spot(b)); x.strokeStyle = hue(l.hue.get(o.hover)); x.lineWidth = 1.6; x.stroke() }
  // ---- Names of what they lie in, one level at a time ----
  // While what is largest in one can't be read, its name is what there is to see of it.
  const largest = biggest(l)
  type Name = { r: Region, middle: boolean, fs: number }
  const names: Name[] = []
  for (const r of here) {
    const w = r.w * z; if (!r.title || w < 60 || w > size.w * 4) continue; const big = o.big ?? 1
    const inner = r.leaf ? (largest.get(r) ?? 280) * z < NAMED * 0.8 : !here.some(k => k.level === r.level + 1 && k.w * z > 105 && k.x >= r.x - 1 && k.x + k.w <= r.x + r.w + 1 && k.y >= r.y - 1 && k.y + k.h <= r.y + r.h + 1)
    names.push({ r, middle: inner && r.hue >= 0 || r.round && inner, fs: inner && (r.round || r.hue >= 0) ? clamp(12, w / 10, (r.level ? 22 : 34) * big) : r.round ? clamp(11, w / (big > 1 ? 18 : 34), 20 * big) : clamp(9, 84 * z, (r.level ? 22 : 34) * big) })
  }
  const say = (): void => {
    for (const { r, middle, fs } of names.sort((a, b) => a.r.level - b.r.level || b.r.count - a.r.count)) {
      const w = r.w * z, left = X(r.x), top = Y(r.y), bottom = Y(r.y + r.h), colour = hue(r.hue); x.globalAlpha = (o.lit ? 0.5 : around ? 0.75 : 1) * (moving ? o.t! : 1); x.font = `${fs}px ${TITLE}`
      if (middle) {
        const lines = wrap(x, r.title, Math.max(70, w * 0.84), 2), cx = left + w / 2, about = w > 330 && r.about && !r.level ? (x.font = `11px ${MONO}`, wrap(x, r.about, Math.min(320, w * 0.62), 3)) : []; x.font = `${fs}px ${TITLE}`
        const high = lines.length * fs * 1.1 + 15 + about.length * 14, y = (top + bottom) / 2 - high / 2, wide = Math.max(...lines.map(t => x.measureText(t).width))
        if (!free(cx - wide / 2 - 2, y, wide + 4, high)) continue; taken.push([cx - Math.max(wide, about.length ? 320 : 0) / 2 - 6, y - 4, Math.max(wide, about.length ? 320 : 0) + 12, high + 8])
        const put = (t: string, y: number, fill: string) => { x.strokeStyle = 'rgba(10,10,10,.82)'; x.lineWidth = 5; x.strokeText(t, cx, y); x.fillStyle = fill; x.fillText(t, cx, y) }
        x.textAlign = 'center'; x.textBaseline = 'top'; lines.forEach((t, i) => put(t, y + i * fs * 1.1, '#fff')); x.font = `11px ${MONO}`; put(`${r.count}`, y + lines.length * fs * 1.1 + 1, colour); about.forEach((t, i) => put(t, y + lines.length * fs * 1.1 + 17 + i * 14, 'rgba(255,255,255,.6)'))
      } else {
        // Kept in sight for as long as one is in it.
        const t = wrap(x, r.title, Math.max(40, Math.min(w - 10, size.w * 0.6)), 1)[0], tw = x.measureText(t).width, inset = r.round ? clamp(8, w * 0.02, 18) * (o.big ?? 1) : clamp(3, 30 * z, 18), y = clamp(top + inset, o.cards && !o.big ? 92 + r.level * 27 : 0, bottom - fs - 8), cx = r.round ? clamp(left + tw / 2 + 8, left + w / 2, left + w - tw / 2 - 8) : 0, lx = r.round ? cx - tw / 2 : clamp(left + clamp(4, 40 * z, 24), 14, left + w - tw - 8)
        if (y > size.h || y < top || !free(lx, y, tw, fs)) continue; taken.push([lx - 6, y - 3, tw + 52, fs + 7]); x.textAlign = 'left'; x.textBaseline = 'top'; x.strokeStyle = 'rgba(10,10,10,.85)'; x.lineWidth = 5; x.strokeText(t, lx, y); x.fillStyle = r.hue < 0 ? '#ddd' : colour; x.fillText(t, lx, y)
        if (fs > 12 && !r.round) { x.font = `11px ${MONO}`; x.fillStyle = 'rgba(255,255,255,.4)'; x.fillText(String(r.count), lx + tw + 9, y + fs - 13) }
      }
    }
    x.globalAlpha = 1
  }
  // ---- The things ----
  const seen: [Thing, number, number, number][] = []
  for (const t of l.things) { const p = spot(t.id), px = X(p.x), py = Y(p.y), w = t.w * z / 2 + 60, h = t.h * z / 2 + 30; if (px > -w && px < size.w + w && py > -h && py < size.h + h) seen.push([t, px, py, t.w * z]) }
  const radius = (t: Thing) => Math.max(1.2, t.w * 0.22 * z)
  const dots = new Map<string, Path2D>()
  for (const [t, px, py, w] of seen) if (w < outlined(t)) { const key = hue(l.hue.get(t.id)) + (shown(t.id) ? 'f' : '2'), path = dots.get(key) ?? dots.set(key, new Path2D()).get(key)!, r = radius(t) * (t.id === o.hover ? 1.4 : 1); path.moveTo(px + r, py); path.arc(px, py, r, 0, 7) }
  for (const [key, path] of dots) { x.globalAlpha = key.endsWith('f') ? 0.92 : o.lit ? 0.16 : 0.38; x.fillStyle = key.slice(0, 7); x.fill(path) } x.globalAlpha = 1
  let asked = 0
  for (const [t, px, py, w] of seen) if (w >= outlined(t) && (look(t) ? w < NEAR || !o.cards : w < NAMED)) {
    const h = t.h * z, on = t.id === o.hover, url = look(t), i = url && !(o.own && foreign(url)) ? seenAs(url, asked++ < KEEP - 200) : undefined, round = t.page ? 1.5 : clamp(2, w / 14, 5)
    let W = w, H = h; if (i && t.only) { const k = Math.min(w / i.width, h / i.height); W = i.width * k; H = i.height * k }
    const a = px - W / 2, b = py - H / 2, box = () => { x.beginPath(); x.roundRect(a, b, W, H, round) }; x.globalAlpha = shown(t.id) ? 1 : 0.35; box()
    x.fillStyle = t.page ? '#f4f4f2' : '#101112'; x.fill()
    // A note has its name above its picture, once that can be read.
    const f = clamp(7, w / 9.5, 13), top = !named(t) && w >= NAMED ? f * 1.9 : 0
    if (i) { x.save(); x.clip(); if (t.page) x.drawImage(i, a, b, w, w * i.height / i.width); else if (t.only) x.drawImage(i, a, b, W, H); else fill(x, i, a, b + top, w, h - top); x.restore() }
    else if (t.page) { x.fillStyle = '#c9c9c5'; for (let n = 0; n < 7; n++) x.fillRect(a + w * 0.14, b + h * (0.14 + n * 0.1), w * (n ? n === 6 ? 0.4 : 0.72 : 0.5), Math.max(0.7, h * 0.022)) }
    if (top) { x.font = `${f}px ${MONO}`; x.fillStyle = 'rgba(255,255,255,.88)'; x.textAlign = 'left'; x.textBaseline = 'top'; x.fillText(wrap(x, t.title, w - f * 1.2, 1)[0], a + f * 0.6, b + f * 0.45) }
    x.strokeStyle = hue(l.hue.get(t.id)) + (on ? 'ff' : t.only && i ? '66' : 'aa'); x.lineWidth = on ? 2 : 1; box(); x.stroke()
  }
  x.globalAlpha = 1
  if (o.hover) { const t = seen.find(s => s[0].id === o.hover); if (t && (t[3] < NAMED || named(t[0]) && t[3] < NEAR)) name(t[0], t[1], t[2], true) }
  for (const [t, px, py, w] of seen) if (!look(t) && w >= NAMED && (w < NEAR || !o.cards)) {
    const h = t.h * z, a = px - w / 2, b = py - h / 2, f = clamp(7, w / 9.5, 15); x.globalAlpha = shown(t.id) ? 1 : 0.4
    x.beginPath(); x.roundRect(a, b, w, h, 5); x.fillStyle = '#101112'; x.fill(); x.strokeStyle = hue(l.hue.get(t.id)) + (t.id === o.hover ? 'ff' : '88'); x.lineWidth = 1; x.stroke(); x.font = `${f}px ${MONO}`; x.fillStyle = 'rgba(255,255,255,.88)'; x.textAlign = 'left'; x.textBaseline = 'top'
    wrap(x, t.title, w - f * 1.2, Math.max(1, Math.floor((h - f) / (f * 1.25)))).forEach((s, i) => x.fillText(s, a + f * 0.6, b + f * 0.6 + i * f * 1.25))
  }
  x.globalAlpha = 1; say(); for (const [t, px, py, w] of seen) if (w >= NAMED || look(t) && w >= outlined(t)) taken.push([px - w / 2, py - t.h * z / 2, w, t.h * z])
  function name(t: Thing, px: number, py: number, sure = false) {
    x.font = `11px ${MONO}`; const wide = sure ? 240 : named(t) && t.w * z >= PAGE ? Math.max(56, t.w * z * 1.4) : clamp(86, t.w * z * 1.12, 160), lines = wrap(x, t.title, wide, 2), w = Math.max(...lines.map(s => x.measureText(s).width)), y = t.w * z < outlined(t) ? py + radius(t) + 4 : look(t) ? py + t.h * z / 2 + 3 : py - lines.length * 6.5; if (!sure && !free(px - w / 2 - 3, y - 1, w + 6, lines.length * 13 + 2)) return false
    taken.push([px - w / 2 - 3, y - 1, w + 6, lines.length * 13 + 2]); x.textAlign = 'center'; x.textBaseline = 'top'; x.strokeStyle = 'rgba(10,10,10,.8)'; x.lineWidth = 3.5; x.fillStyle = sure ? '#fff' : 'rgba(255,255,255,.66)'; lines.forEach((s, i) => { x.strokeText(s, px, y + i * 13); x.fillText(s, px, y + i * 13) }); return true
  }
  // Those that matter most are named first, and as many as there is room for.
  if (!moving) { let left = Math.round(size.w * size.h / (l.regions.length && l.way !== 'graph' && 280 * z < 14 ? 60_000 : 280 * z < 14 ? 26_000 : 280 * z < 30 ? 15_000 : 9_000)); for (const [t, px, py, w] of seen) { if (left <= 0) break; if ((w < outlined(t) || t.page && w < NEAR) && t.id !== o.hover && shown(t.id) && px > 0 && px < size.w && name(t, px, py)) left-- } }
}
const largests = new WeakMap<Laid, Map<Region, number>>()
function biggest(l: Laid): Map<Region, number> {
  let all = largests.get(l); if (all) return all; largests.set(l, all = new Map()); const leaves = l.regions.filter(r => r.leaf)
  for (const t of l.things) { const p = l.spots.get(t.id)!, r = leaves.find(r => within(r, p)); if (r) all.set(r, Math.max(all.get(r) ?? 0, t.w)) } return all
}
/** What lies there, small as it may be. */
export function thingAt(l: Laid, p: Point, z: number): string | undefined {
  let best: string | undefined, least = Infinity
  for (const t of l.things) { const s = l.spots.get(t.id)!, w = t.w * z < outlined(t) ? Math.max(t.w * 0.32, 13 / z) : t.w / 2, h = t.w * z < outlined(t) ? w : t.h / 2, dx = Math.abs(s.x - p.x), dy = Math.abs(s.y - p.y); if (dx < w && dy < h) { const d = Math.hypot(dx, dy); if (d < least) { least = d; best = t.id } } }
  return best
}
/** The smallest of what something can lie in, there. */
export const regionAt = (l: Laid, p: Point, where: (r: Region) => boolean = () => true) => l.regions.findLast(r => where(r) && within(r, p) && (!r.round || Math.hypot((p.x - r.x - r.w / 2) / (r.w / 2), (p.y - r.y - r.h / 2) / (r.h / 2)) < 1))

const ready = (e: HTMLCanvasElement, w: number, h: number, dense: number) => { const W = Math.round(w * dense), H = Math.round(h * dense); if (e.width !== W || e.height !== H) { e.width = W; e.height = H } const x = e.getContext('2d')!; x.setTransform(dense, 0, 0, dense, 0, 0); x.clearRect(0, 0, w, h); return x }
export function Field({ laid, c, size, hover, lit }: { laid: Laid, c: Camera, size: { w: number, h: number }, hover?: string, lit?: Set<string> }) {
  const ref = useRef<HTMLCanvasElement>(null), was = useRef<{ laid: Laid, from?: Map<string, Point>, start: number }>({ laid, start: 0 }), latest = useRef({ laid, c, size, hover, lit }); latest.current = { laid, c, size, hover, lit }
  const paint = () => { const l = latest.current, e = ref.current; if (!e || l.size.w < 2) return; const t = Math.min(1, (performance.now() - was.current.start) / 650), s = t * t * (3 - 2 * t); draw(ready(e, l.size.w, l.size.h, Math.min(2, devicePixelRatio || 1)), l.laid, l.c, l.size, { hover: l.hover, lit: l.lit, cards: true, from: was.current.from, t: was.current.from ? s : undefined }); if (t < 1 && was.current.from) requestAnimationFrame(paint); else was.current.from = undefined }
  // Seen another way, everything goes to its new place.
  if (was.current.laid !== laid) was.current = { laid, from: was.current.laid.way !== laid.way ? was.current.laid.spots : undefined, start: performance.now() }
  useLayoutEffect(paint)
  useEffect(() => { let asked = 0; const again = () => { asked ||= requestAnimationFrame(() => { asked = 0; paint() }) }; painters.add(again); void document.fonts.load(`20px Belleza`).then(paint); return () => { painters.delete(again); cancelAnimationFrame(asked) } }, [])
  return <canvas ref={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} aria-hidden />
}
/** The same, as a picture of it in what it is seen through from outside. */
export function Still({ laid, c, w, h, dense }: { laid: Laid, c: Camera, w: number, h: number, dense: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  // Written as large as it is read, not as large as it is kept.
  const [seen, again] = useState(0); useEffect(() => { const f = () => again(x => x + 1); if (!laid.things.some(look)) return; painters.add(f); return () => { painters.delete(f) } }, [laid])
  useLayoutEffect(() => { const s = Math.max(0.2, dense), e = ref.current!, k = Math.min(2, devicePixelRatio || 1) * Math.min(1, 1600 / (Math.max(w, h) * s)); draw(ready(e, w * s, h * s, k), laid, { x: c.x, y: c.y, z: c.z * s }, { w: w * s, h: h * s }) }, [laid, c.x, c.y, c.z, w, h, dense, seen])
  return <canvas ref={ref} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, pointerEvents: 'none' }} aria-hidden />
}
