'use client'
// A Space from inside. Everything is drawn in its own coordinates; the camera says which part of them is seen. Zooming far
// enough into a Space on it makes that one the world, with the camera where it looks exactly the same; and back out again.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Pointing } from 'react'
import { commits, ref } from '../ray/Ray.ts'
import type { Found, Import, Project } from '../nexus/Nexus.ts'
import { nearness, go, nexus, ray, step, travel, useLoaded, useMe, useRay, useRun, useVersion, uuid } from './client.ts'
import { Top } from './App.tsx'
import { Access, Avatar, Dialog, Edit, Go, Icon, Menu, Tags, Who, ago, picture } from './ui.tsx'
import { Share } from './Share.tsx'
import { AddReading, onShelf, where } from './Reading.tsx'
import { Follow, keep, rename } from './board/projects.tsx'
import { Emblem, PANELS } from './board/Panel.tsx'
import { Drawn, Thing } from './board/Item.tsx'
import { COLORS, STROKE, around, boundary, bounds, centre, ends, fit, isLine, smooth, thin, touch, views, within, type Box, type Camera, type Point, type View } from './board/geometry.ts'
import { align, change, copy, drop, make, order, paste, piece, place, put, remove, type Fields } from './board/actions.ts'
import { save } from './board/picture.tsx'

import { above as outside, arriving, cameras, home, isBio, isPlayer, isProject, isVault, laid, own, parents, PIECES, relations, route, see, titleOf, unfold, unfolded, waysOf, onOf } from './board/spaces.ts'
import { Field, NEAR, regionAt, thingAt } from './board/Field.tsx'
import { finding, WAYS } from './board/ways.ts'
import { DOING } from './Notes.tsx'
import { dropped, isMany, links, look as bringUp } from './sync.ts'

/** What does something itself when it is pressed. */
const CONTROL = 'textarea, input, a, button, select, iframe, label, video, audio, .edit'
type Tool = 'select' | 'hand' | 'draw' | 'erase' | 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'diamond' | 'text' | 'sticky' | 'note' | 'frame' | 'question' | 'space' | 'comment'
const TOOLS: ([Tool, string, string] | null)[] = [['select', 'v', 'Select'], ['hand', 'h', 'Move around'], null, ['draw', 'd', 'Draw'], ['erase', 'e', 'Erase'], ['arrow', 'a', 'Arrow'], ['line', 'l', 'Line'], ['rectangle', 'r', 'Rectangle'], ['ellipse', 'o', 'Ellipse'], ['diamond', 'g', 'Diamond'], null, ['text', 't', 'Text'], ['sticky', 's', 'Sticky note'], ['note', 'n', 'Note'], ['frame', 'f', 'Frame'], ['space', 'p', 'Space: a project within this one'], ['question', 'q', 'Question'], ['comment', 'c', 'Comment']]
const SIZES: Partial<Record<Tool, [number, number]>> = { text: [260, 32], sticky: [200, 200], note: [300, 220], frame: [640, 420], rectangle: [180, 110], ellipse: [180, 110], diamond: [160, 140], question: [380, 240], space: [460, 330] }
const STYLED = ['color', 'size', 'fill', 'dash'] as const, CORNERS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
type Mode = { kind: 'pan', last: Point, id?: string, control?: boolean } | { kind: 'move', id: string, again: boolean, from: Point, boxes: Map<string, View>, moved: boolean, others: Box[], all: Box } | { kind: 'size', corner: string, box: Box, boxes: Map<string, View> } | { kind: 'rope', from: Point, was: Set<string> } | { kind: 'draw', points: number[] } | { kind: 'make', tool: Tool, from: Point } | { kind: 'end', id: string, which: 'from' | 'to' } | { kind: 'erase' }

/** A Space, once there is one to see: it may come into sight while looking, when someone shares it. */
export function Board({ at, open, row }: { at: string, open?: string, row?: string }) {
  const who = isBio(at) ? at.split('/')[0] : ''
  useRay<Project>(at, 3); useRay(who, 1); useVersion('~home'); const there = useLoaded(at), known = useLoaded(who), loaded = there && (!who || known), me = useMe()
  if (at === '' || titleOf(nexus.graph, at) || nexus.graph.has(at + '/kind')) return <Inside at={at} open={open} row={row} />
  return <><Top crumbs={at ? <Go to={'/' + at.split('/')[0]}>{at.split('/')[0]}</Go> : undefined} /><div className="board"><div className="grid dots" />{loaded && <div className="nowhere"><h1>Nothing you can see</h1><p className="dim">{me ? 'It isn\'t there, or isn\'t shared with you.' : 'It isn\'t there, or is only for some. Logging in may help.'}</p><Go to="/" className="btn">See everything</Go></div>}</div></>
}
function Inside({ at, open, row }: { at: string, open?: string, row?: string }) {
  const project = isProject(at), person = isPlayer(at), vault = isVault(at), bio = isBio(at), name = titleOf(nexus.graph, at)
  const it = useRay<Project>(at, 3), talk = useRay(project ? at + '/comments' : '', 4), loaded = useLoaded(at) || at === '', me = useMe(); useVersion('~people'); useVersion('~home'); useVersion('~layout')
  const may = at !== '' && nexus.may(own(at)), mayTalk = project && (may || nexus.may(at + '/comments', '&=')), box = useRef<HTMLDivElement>(null)
  const cam = useRef<Camera>(cameras.get(at) ?? { x: -600, y: -400, z: 1 }), [, draw] = useState(0), frame = useRef(0)
  const again = () => { if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; draw(n => n + 1) }) }
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [tool, setTool] = useState<Tool>('select'), [picked, pick] = useState<Set<string>>(new Set()), [editing, edit] = useState<string>(), [active, activate] = useState<string>(), [menu, setMenu] = useState<Point>(), [style, setStyle] = useState<Record<string, string>>({ color: 'white', size: 'm', fill: 'none', dash: 'solid' })
  const [pane, setPane] = useState<'history' | 'about'>(), [share, setShare] = useState(false), [insert, setInsert] = useState<'find' | 'reading' | 'shelf' | 'pieces'>(), [comment, setComment] = useState<string | Point>(), [over_, setOver] = useState<string>()
  const over = useRef(new Map<string, Fields>()), mode = useRef<Mode>(undefined), rope = useRef<Box>(undefined), guides = useRef<Box[]>([]), gone = useRef(new Set<string>()), points = useRef(new Map<number, Point>()), held = useRef(false), pressed = useRef<{ x: number, y: number, moved: boolean }>(undefined), mouse = useRef<Point>({ x: 0, y: 0 }), clip = useRef(''), sentAt = useRef(0)

  // ---- What there is ----
  const field = laid(nexus.graph, at), all = views(nexus.graph, at).map(v => { const o = over.current.get(v.id); return o ? { ...v, ...o } as View : v }), byId = new Map(all.map(v => [v.id, v])), find = (id: string) => byId.get(id)
  const c = cam.current, world = (p: Point): Point => ({ x: c.x + p.x / c.z, y: c.y + p.y / c.z }), here = (e: { clientX: number, clientY: number }): Point => { const r = box.current!.getBoundingClientRect(); return world({ x: e.clientX - r.left, y: e.clientY - r.top }) }
  const seen: Box = { x: c.x - 100 / c.z, y: c.y - 100 / c.z, w: (size.w + 200) / c.z, h: (size.h + 200) / c.z }, some = all.filter(v => picked.has(v.id)), ring = around(some.map(v => bounds(v, find))), edge = boundary(all, field)
  const latest = useRef<any>(null); latest.current = { all, byId, picked, some, may, tool, editing, size, loaded }
  const set = (z: Camera) => { cam.current = z; cameras.set(at, z); again() }
  /** Where to look from to see this: all of it, or, when it is something to read, as wide as fits and from its top. */
  const look = (b: Box, most = 1.15, least = 0.004): Camera => { const narrow = size.w < 760, px = narrow ? 12 : 50, top = person || vault || !at ? (narrow ? 100 : 104) : 64, W = size.w - 2 * px, H = size.h - top - (narrow ? 74 : 80), z = Math.min(most, Math.max(least, Math.min(W / b.w, H / b.h))); return { z, x: b.w * z > W + 1 ? b.x - px / z : b.x + b.w / 2 - size.w / 2 / z, y: b.h * z > H + 1 ? b.y - top / z : b.y + b.h / 2 - (top + H / 2) / z } }
  const read = (b: Box & { k?: number }) => look(b, 1.15 / (b.k ?? 1), Math.min(1.15 / (b.k ?? 1), (size.w - (size.w < 760 ? 24 : 100)) / b.w))
  const landing = (): Camera => {
    if (field?.things.length) return look(field.box, 1)
    if (person) { const about = all.find(v => v.id === 'about'), bring = all.find(v => v.id === 'bring'), own = all.some(v => v.kind === 'space' && v.of?.includes('/projects/')), near = around(all.filter(v => !isLine(v) && (!own || !v.id.startsWith('n-')))); return size.w < 760 && about ? read(bring ? around([about, bring])! : about) : near ? look(near, 1.1, 0.4) : whole(edge) }
    if (vault) { const info = all.find(v => v.id === 'info'); return info ? read(info) : look(edge) }
    return at ? whole(edge) : look(around(all) ?? edge, 0.13)
  }
  /** Something here, by its name: where to look from, unfolded if it is a note. */
  function spot(id: string): Camera | undefined {
    const v = find(id); if (!v) return
    if (v.kind === 'note' && v.of) { unfold(v.at); return read({ ...v, w: 700 * (v.k ?? 1), h: 900 * (v.k ?? 1) }) }
    pick(new Set(may && !['panel', 'space'].includes(v.kind) ? [id] : [])); return v.kind === 'panel' ? read(v) : look(bounds(v, find))
  }

  useLayoutEffect(() => { const e = box.current!, f = () => setSize({ w: e.clientWidth, h: e.clientHeight }); f(); const o = new ResizeObserver(f); o.observe(e); return () => o.disconnect() }, [])
  // Coming here: through its boundary one is already where one looks; from elsewhere one flies in.
  const placed = useRef(false), opened = useRef<string>(undefined)
  useLayoutEffect(() => {
    if (!loaded || size.w < 2) return
    const how = arriving.get(at), first = !placed.current, new_ = open !== opened.current; if (!first && !new_) return
    if (open && !find(open) && !(project && talk[open].x.one !== undefined)) { if (first) set(landing()); placed.current = true; if (open === 'reading' && person && at === me) { opened.current = open; setInsert('shelf') } return }
    placed.current = true; opened.current = open; arriving.delete(at)
    if (open && project && !find(open)) { setComment(open); set({ z: 1, x: talk[open].x.one - size.w / 2, y: talk[open].y.one - size.h / 2 }); return }
    if (!open && (how === 'exact' || !first)) return
    const to = (open && spot(open)) || landing()
    if (first && !how) { const z = to.z * 0.6; set({ z, x: to.x + size.w / 2 * (1 / to.z - 1 / z), y: to.y + size.h / 2 * (1 / to.z - 1 / z) }) }
    fly(to)
  })
  // Seen another way: all of it, as it is then.
  const way = field?.way ?? 'placed', seenAs = useRef(way); useEffect(() => { if (seenAs.current !== way) { seenAs.current = way; if (placed.current) fly(landing()) } }, [way])
  // The middle is there first; once it is known who is around it, all of them.
  // Something that was still coming in is seen whole once it is all there, unless one is looking around in it already.
  const doing = vault ? String(nexus.graph.at(at + '/status').one?.value ?? '') : '', working = !!DOING[doing] && doing !== 'failed', worked = useRef<boolean>(undefined), looking = useRef(false)
  useEffect(() => { const e = box.current!, on = () => { looking.current = true }; for (const x of ['wheel', 'pointerdown']) e.addEventListener(x, on, { capture: true, passive: true }); return () => { for (const x of ['wheel', 'pointerdown']) e.removeEventListener(x, on, true) } }, [])
  useEffect(() => { if (!doing) return; const before = worked.current; worked.current = working; if (working && before === false) looking.current = true; if (!working && before && !looking.current && !open) fly(landing()) }, [doing])
  const around_ = at !== '' || !!home.map, alone = useRef(!around_); useEffect(() => { if (around_ && alone.current) { alone.current = false; if (!open) fly(landing()) } }, [around_])
  // Pictures of what is large on the screen are asked for as large as that.
  useEffect(() => { nearness.z = c.z; nexus.tell('zoom') }, [Math.round(Math.log2(c.z) * 2)])
  useEffect(() => { document.title = at ? `${name} · SEMF` : `${name} · SEMF` }, [name])
  useEffect(() => () => { if (unfolded.at.startsWith(at + '/items/')) unfold('') }, [])
  // Held, so that going out of it shows it at once.
  const above = parents.get(at)?.board ?? outside(at)
  useEffect(() => above ? nexus.watch(above, 3) as unknown as () => void : undefined, [above])
  // Links to somewhere on the canvas are flown to.
  useEffect(() => {
    travel.to = path => {
      const r = route(path); if (!r) return false
      if (r.board === at) { step(path); if (r.open === 'reading' && person && at === me && !find('reading')) { setInsert('shelf'); return true } if (!r.open || r.open === opened.current) fly((r.open && spot(r.open)) || landing()); if (r.row) seek(r.row); return true }
      const v = all.find(v => v.kind === 'space' && v.of && (v.of === r.board || r.board.startsWith(v.of + '/')))
      if (v) { enter(v, true, path, r.board); return true }
      return r.board === above && leave(true, path)
    }
    travel.see = b => fly(look(b, 1.15)); travel.read = () => setInsert('shelf'); travel.near = e => { const r = e.getBoundingClientRect(), o = box.current!.getBoundingClientRect(), k = cam.current; fly(look({ x: k.x + (r.x - o.x) / k.z, y: k.y + (r.y - o.y) / k.z, w: r.width / k.z, h: r.height / k.z }, 40)) }; return () => { travel.to = undefined; travel.see = undefined; travel.near = undefined }
  })

  /** One thing on a shelf: gone to as soon as it is there, and lit up for a moment. */
  const seeking = useRef(0)
  function seek(row: string) {
    const n = ++seeking.current, until = Date.now() + 10_000; let was = '', there = 0
    looking.current = false
    const step = () => {
      const e = box.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(row)}"]`); if (n !== seeking.current || !box.current || looking.current || Date.now() > until) return
      if (e) {
        const r = e.getBoundingClientRect(), o = box.current.getBoundingClientRect(), k = cam.current, b = { x: k.x + (r.x - o.x) / k.z, y: k.y + (r.y - o.y) / k.z, w: r.width / k.z, h: r.height / k.z }, now = `${Math.round(b.x / 4)} ${Math.round(b.y / 4)}`
        // What is above it can still be coming in, and moves it.
        if (now === was) { if (there++ > 12) return; if (there === 1) { const { w, h } = latest.current.size, z = Math.min(1.25, (w - 32) / b.w); fly({ z, x: b.x + b.w / 2 - w / 2 / z, y: b.y + b.h / 2 - h * 0.42 / z }); e.classList.remove('sought'); void e.offsetWidth; e.classList.add('sought') } } else { was = now; there = 0 }
      }
      setTimeout(step, 120)
    }
    step()
  }
  useEffect(() => { if (row && loaded) seek(row) }, [row, loaded]); useEffect(() => () => { seeking.current++ }, [])

  // ---- Through the boundary ----
  function enter(v: View, smoothly = false, path = '/' + v.of, into: string | undefined = v.of) {
    if (!v.of) return
    const b = boundary(views(nexus.graph, v.of), laid(nexus.graph, v.of)), f = fit(b, v.w, v.h), k = cam.current
    if (smoothly) {
      const z = 1 / f.s * Math.min(size.w / b.w, size.h / b.h) * 0.94
      return fly({ z, x: v.x + f.x + b.w * f.s / 2 - size.w / 2 / z, y: v.y + f.y + b.h * f.s / 2 - size.h / 2 / z }, () => { arriving.set(v.of!, 'settle'); enter(v, false, path, into) })
    }
    if (!arriving.has(v.of)) arriving.set(v.of, 'exact')
    if (into !== v.of) arriving.delete(v.of)
    cameras.set(v.of, { z: k.z * f.s, x: b.x - (v.x + f.x - k.x) / f.s, y: b.y - (v.y + f.y - k.y) / f.s }); parents.set(v.of, { board: at, item: v.id }); step(path)
  }
  function leave(smoothly = false, path?: string) {
    if (above === undefined) return false
    const from = views(nexus.graph, above), v = from.find(x => x.id === parents.get(at)?.item) ?? from.find(x => x.kind === 'space' && x.of === at); if (!v) { if (smoothly) step(path ?? '/' + above); return smoothly }
    const f = fit(edge, v.w, v.h), k = cam.current, z = k.z / f.s, next = { z, x: v.x + f.x - (edge.x - k.x) * f.s, y: v.y + f.y - (edge.y - k.y) * f.s }
    if (!touch({ x: next.x, y: next.y, w: size.w / z, h: size.h / z }, v)) { next.x = v.x + v.w / 2 - size.w / 2 / z; next.y = v.y + v.h / 2 - size.h / 2 / z }
    arriving.set(above, smoothly ? 'settle' : 'exact'); cameras.set(above, next); step(path ?? '/' + above); return true
  }
  const flying = useRef(0)
  function fly(to: Camera, then?: () => void) {
    const from = { ...cam.current }, start = performance.now(), n = ++flying.current, mid = (k: Camera) => ({ x: k.x + size.w / 2 / k.z, y: k.y + size.h / 2 / k.z }), a = mid(from), b = mid(to), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 420
    const step = (now: number) => { if (n !== flying.current) return; const t = Math.min(1, (now - start) / ms), s = t * t * (3 - 2 * t), z = from.z * (to.z / from.z) ** s, q = to.z === from.z ? s : (1 / from.z - 1 / z) / (1 / from.z - 1 / to.z), x = a.x + (b.x - a.x) * q, y = a.y + (b.y - a.y) * q; set({ z, x: x - size.w / 2 / z, y: y - size.h / 2 / z }); t < 1 ? requestAnimationFrame(step) : then?.() }
    requestAnimationFrame(step)
  }
  function zoom(by: number, p: Point) {
    flying.current++
    const k = cam.current, z = Math.min(40, Math.max(0.004, k.z * by)), next = { z, x: k.x + p.x / k.z - p.x / z, y: k.y + p.y / k.z - p.y / z }; set(next)
    const { w, h } = latest.current.size
    if (by > 1) { const m = { x: next.x + w / 2 / z, y: next.y + h / 2 / z }, v = (latest.current.all as View[]).find(v => v.kind === 'space' && v.of && within(v, m)); if (v && Math.max(v.w * z / w, v.h * z / h) > 1 && Math.min(v.w * z / w, v.h * z / h) > 0.55 && v.of && titleOf(nexus.graph, v.of)) enter(v) }
    else if (above !== undefined && Math.max(edge.w * z / w, edge.h * z / h) < 0.5) leave()
  }
  const zoomed_ = useRef(0), calls = useRef({ zoom, leave }); calls.current = { zoom, leave }
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => {
      // What is being read or used scrolls by itself.
      const own = e.ctrlKey ? null : (e.target as HTMLElement).closest<HTMLElement>('.scrolls, .pane, textarea'), notch = !e.deltaX && Math.abs(e.deltaMode ? e.deltaY * 30 : e.deltaY) >= 50
      if (own && !own.matches('.leaves')) return
      // Coming nearer to a PDF goes on until one stops; from then on it is the PDF that scrolls. Sideways, or at its end, the canvas moves.
      if (own && !(notch && Date.now() - zoomed_.current < 350)) {
        const flips = own.dataset.flips !== undefined, end = e.deltaY > 0 ? flips ? own.dataset.last : own.scrollTop + own.clientHeight >= own.scrollHeight - 2 : flips ? own.dataset.first : own.scrollTop <= 0
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) && !end) return
        if (notch) return e.preventDefault()
      }
      if (notch || e.ctrlKey) zoomed_.current = Date.now()
      e.preventDefault(); const r = el.getBoundingClientRect(), p = { x: e.clientX - r.left, y: e.clientY - r.top }, y = e.deltaMode ? e.deltaY * 30 : e.deltaY
      // Something longer than the window is read by going down along it.
      const tall = (e.target as HTMLElement).closest('.panel'); if (tall && !e.ctrlKey && !e.metaKey && tall.getBoundingClientRect().height > r.height - 60) { const k = cam.current; return set({ ...k, x: k.x + e.deltaX / k.z, y: k.y + y / k.z }) }
      if (e.ctrlKey || e.metaKey || (!e.deltaX && Math.abs(y) >= 50 && !e.shiftKey)) calls.current.zoom(Math.exp(-Math.max(-80, Math.min(80, y)) * (e.ctrlKey && Math.abs(y) < 50 ? 0.012 : 0.0035)), p)
      else { const k = cam.current; set({ ...k, x: k.x + (e.shiftKey && !e.deltaX ? y : e.deltaX) / k.z, y: k.y + (e.shiftKey && !e.deltaX ? 0 : y) / k.z }) }
    }
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel)
  }, [])

  // ---- Pointing ----
  const choose = (ids: Iterable<string>) => { const out = new Set(ids); for (const id of [...out]) { const g = byId.get(id)?.group; if (g) for (const v of all) if (v.group === g) out.add(v.id) } pick(out) }
  const hit = (p: Point, skip?: string) => [...all].sort((a, b) => b.z - a.z).find(v => v.id !== skip && !isLine(v) && v.kind !== 'draw' && v.kind !== 'frame' && within(v, p))
  /** Something too far away to be more than a dot. */
  const small = (p: Point, el: Element) => field && !el.closest('.ui, .veil, .item') ? thingAt(field, p, cam.current.z) : undefined
  function down(e: Pointing) {
    const el = e.target as HTMLElement, control = !!el.closest(CONTROL), finger = e.pointerType === 'touch'
    if (el.closest('.ui, .veil') || control && (!finger || el.closest('textarea, input, select'))) return
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); pressed.current = { x: e.clientX, y: e.clientY, moved: false }; setMenu(undefined); flying.current++
    if (points.current.size > 1) { mode.current = undefined; over.current.clear(); rope.current = undefined; return again() }
    const p = here(e), id = el.closest('[data-id]')?.getAttribute('data-id') ?? small(p, el)
    // What is being read scrolls under a finger, up and down; two fingers still come nearer.
    const long = finger && (active && id === active && el.closest('.scrolls') || el.closest('.channel .scrolls, .leaves.scrolls')); if (long && long.scrollHeight > long.clientHeight + 2) { mode.current = undefined; return }
    if (editing) edit(undefined); if (active && id !== active) activate(undefined); if (typeof comment !== 'string') setComment(undefined)
    if (!control) (document.activeElement as HTMLElement | null)?.blur?.()
    if (e.button === 2) { if (id && !picked.has(id)) choose([id]); else if (!id) { const l = all.find(v => v.locked && within(v, p)); pick(new Set(l ? [l.id] : [])) } return }
    const grip = el.closest('.handle-dot'), around_ = e.button === 1 || tool === 'hand' || held.current || (!may && tool !== 'comment')
    // A finger moves the canvas; what it tapped before, it moves.
    if (around_ || (finger && tool === 'select' && !grip && (control || !id || !picked.has(id)))) { mode.current = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, id: e.button === 1 ? undefined : id, control }; return again() }
    const corner = el.getAttribute('data-corner'), which = el.getAttribute('data-end') as 'from' | 'to' | null
    if (corner && ring) { mode.current = { kind: 'size', corner, box: ring, boxes: new Map(some.filter(v => !v.locked).map(v => [v.id, v])) }; return }
    if (which && some[0]) { mode.current = { kind: 'end', id: some[0].id, which }; return }
    if (tool === 'comment') { setComment(p); setTool('select'); return }
    if (tool === 'draw') { mode.current = { kind: 'draw', points: [p.x, p.y] }; return again() }
    if (tool === 'erase') { mode.current = { kind: 'erase' }; gone.current.clear(); return }
    if (tool !== 'select') { mode.current = { kind: 'make', tool, from: p }; return }
    if (!id) { if (!e.shiftKey) pick(new Set()); mode.current = { kind: 'rope', from: p, was: e.shiftKey ? picked : new Set() }; return }
    let now = picked; const again_ = picked.size === 1 && picked.has(id)
    if (e.shiftKey) { now = new Set(picked); const g = byId.get(id)?.group, ids = g ? all.filter(v => v.group === g).map(v => v.id) : [id]; for (const x of ids) picked.has(id) ? now.delete(x) : now.add(x); pick(now) }
    else if (!picked.has(id)) { const g = byId.get(id)?.group; now = new Set(g ? all.filter(v => v.group === g).map(v => v.id) : [id]); pick(now) }
    const boxes = new Map<string, View>(); for (const x of now) { const v = byId.get(x); if (!v || v.locked) continue; boxes.set(x, v); if (v.kind === 'frame') for (const o of all) if (!o.locked && o.id !== v.id && within(v, centre(bounds(o, find)))) boxes.set(o.id, o) }
    if (e.altKey && boxes.size) paste(at, copy(at, boxes.keys()), null) // the copy stays, what is held moves
    const own = around([...boxes.values()].map(v => bounds(v, find))); if (!own) return
    mode.current = { kind: 'move', id, again: again_, from: p, boxes, moved: false, all: own, others: all.filter(v => !boxes.has(v.id) && !isLine(v) && v.kind !== 'draw' && touch(v, seen)).slice(0, 200) }
  }
  function move(e: Pointing) {
    const was = points.current.get(e.pointerId), now = { x: e.clientX, y: e.clientY }, r = box.current!.getBoundingClientRect(); mouse.current = { x: now.x - r.left, y: now.y - r.top }
    if (Date.now() - sentAt.current > 70 && loaded) { sentAt.current = Date.now(); const p = here(e); nexus.present(at, p.x, p.y, [...picked]) }
    if (!was) { if ((at === '' || field) && e.pointerType === 'mouse') { const id = (e.target as HTMLElement).closest('[data-id]')?.getAttribute('data-id') ?? small(here(e), e.target as HTMLElement); if (id !== over_) setOver(id) } return }
    if (e.pointerType === 'mouse' && !e.buttons) return up(e)
    // Held on to only once it moves: until then a press is for what is under it.
    const start = pressed.current; if (start && !start.moved && Math.hypot(now.x - start.x, now.y - start.y) < 4) return
    if (start) start.moved = true
    if (!box.current!.hasPointerCapture(e.pointerId)) try { box.current!.setPointerCapture(e.pointerId) } catch {}
    points.current.set(e.pointerId, now)
    if (points.current.size === 2) { const o = [...points.current].find(([id]) => id !== e.pointerId)![1], k = cam.current, a = { x: (was.x + o.x) / 2, y: (was.y + o.y) / 2 }, b = { x: (now.x + o.x) / 2, y: (now.y + o.y) / 2 }; set({ ...k, x: k.x - (b.x - a.x) / k.z, y: k.y - (b.y - a.y) / k.z }); return zoom(Math.hypot(now.x - o.x, now.y - o.y) / (Math.hypot(was.x - o.x, was.y - o.y) || 1), { x: b.x - r.left, y: b.y - r.top }) }
    const m = mode.current, p = here(e); if (!m) return
    if (m.kind === 'pan') { const k = cam.current; set({ ...k, x: k.x - (now.x - m.last.x) / k.z, y: k.y - (now.y - m.last.y) / k.z }); m.last = now }
    if (m.kind === 'draw') { for (const x of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) { const q = here(x); m.points.push(q.x, q.y) } }
    if (m.kind === 'erase') for (const x of document.elementsFromPoint(e.clientX, e.clientY)) { const id = x.closest('[data-id]')?.getAttribute('data-id'); if (id) gone.current.add(id) }
    if (m.kind === 'rope') { const b = rope.current = { x: Math.min(p.x, m.from.x), y: Math.min(p.y, m.from.y), w: Math.abs(p.x - m.from.x), h: Math.abs(p.y - m.from.y) }; choose([...m.was, ...all.filter(v => !v.locked && (v.kind === 'frame' ? (o => o.x >= b.x && o.y >= b.y && o.x + o.w <= b.x + b.w && o.y + o.h <= b.y + b.h)(v) : touch(bounds(v, find), b))).map(v => v.id)]) }
    if (m.kind === 'make') rope.current = { x: Math.min(p.x, m.from.x), y: Math.min(p.y, m.from.y), w: Math.abs(p.x - m.from.x), h: Math.abs(p.y - m.from.y) }
    if (m.kind === 'end') { const v = byId.get(m.id)!, other = m.which === 'from' ? v.to : v.from, on = e.ctrlKey ? undefined : hit(p, m.id); over.current.set(m.id, { [m.which]: { ...p, ...on && on.id !== other.item ? { item: on.id } : {} } }) }
    if (m.kind === 'move') {
      let dx = p.x - m.from.x, dy = p.y - m.from.y
      if (!m.moved && Math.hypot(dx, dy) * c.z < 4) return
      m.moved = true; if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0
      guides.current = []
      if (!e.ctrlKey) { // Lines up with what is around, with a line to show it.
        const near = 7 / c.z, b = { ...m.all, x: m.all.x + dx, y: m.all.y + dy }; let bx = near, by = near, gx: [number, Box] | undefined, gy: [number, Box] | undefined, sx = 0, sy = 0
        for (const o of m.others) { for (const a of [b.x, b.x + b.w / 2, b.x + b.w]) for (const t of [o.x, o.x + o.w / 2, o.x + o.w]) if (Math.abs(t - a) < bx) { bx = Math.abs(t - a); sx = t - a; gx = [t, o] } for (const a of [b.y, b.y + b.h / 2, b.y + b.h]) for (const t of [o.y, o.y + o.h / 2, o.y + o.h]) if (Math.abs(t - a) < by) { by = Math.abs(t - a); sy = t - a; gy = [t, o] } }
        dx += sx; dy += sy; const w = 1 / c.z
        if (gx) guides.current.push({ x: gx[0], w, y: Math.min(b.y, gx[1].y), h: Math.max(b.y + b.h, gx[1].y + gx[1].h) - Math.min(b.y, gx[1].y) }); if (gy) guides.current.push({ y: gy[0], h: w, x: Math.min(b.x, gy[1].x), w: Math.max(b.x + b.w, gy[1].x + gy[1].w) - Math.min(b.x, gy[1].x) })
      }
      for (const [id, v] of m.boxes) over.current.set(id, isLine(v) ? { from: shift(v.from, dx, dy, m.boxes), to: shift(v.to, dx, dy, m.boxes) } as Fields : { x: v.x + dx, y: v.y + dy })
    }
    if (m.kind === 'size') {
      const b = m.box, k = m.corner, [only] = m.boxes.size === 1 ? m.boxes.values() : [undefined]; let x1 = b.x, y1 = b.y, x2 = b.x + b.w, y2 = b.y + b.h
      if (k.includes('w')) x1 = Math.min(p.x, x2 - 8); if (k.includes('e')) x2 = Math.max(p.x, x1 + 8); if (k.includes('n')) y1 = Math.min(p.y, y2 - 8); if (k.includes('s')) y2 = Math.max(p.y, y1 + 8)
      if (k.length === 2 && (e.shiftKey || only?.kind === 'image' || m.boxes.size > 1)) { const s = Math.max((x2 - x1) / b.w, (y2 - y1) / b.h); if (k.includes('w')) x1 = x2 - b.w * s; else x2 = x1 + b.w * s; if (k.includes('n')) y1 = y2 - b.h * s; else y2 = y1 + b.h * s }
      const sx = (x2 - x1) / b.w, sy = (y2 - y1) / b.h
      for (const [id, v] of m.boxes) { const q = (z: Point) => ({ ...z, x: x1 + (z.x - b.x) * sx, y: y1 + (z.y - b.y) * sy }); over.current.set(id, isLine(v) ? { from: q(v.from), to: q(v.to) } as Fields : { ...q(v), w: Math.max(4, v.w * sx), h: Math.max(4, v.h * sy), ...v.kind === 'draw' ? { points: v.points.map((z, i) => i % 2 ? z * sy : z * sx) } : {} } as any) }
      for (const [id, f] of over.current) over.current.set(id, Object.fromEntries(Object.entries(f).filter(([key]) => ['x', 'y', 'w', 'h', 'points', 'from', 'to'].includes(key))))
    }
    again()
  }
  function up(e: Pointing) {
    if (!points.current.has(e.pointerId)) return
    points.current.delete(e.pointerId); const m = mode.current, p = here(e), still = !pressed.current?.moved && e.type === 'pointerup'; mode.current = undefined; guides.current = []
    const r = rope.current; rope.current = undefined
    // Pressing a PDF is to read it.
    if (still && (m?.kind === 'pan' && !m.control || m?.kind === 'move' && !e.shiftKey) && m.id && tool !== 'hand') { const leaf = document.elementFromPoint(e.clientX, e.clientY)?.closest('.leaves')?.closest('[data-id]'), v = byId.get(m.id); if (v && v.kind !== 'panel' && leaf?.getAttribute('data-id') === m.id && active !== m.id) { pick(new Set([m.id])); activate(m.id); return again() } }
    // Pressed without moving: gone to.
    if (still && m?.kind === 'pan' && !m.control && tool !== 'hand') { const v = m.id ? byId.get(m.id) : undefined; if (!v) { pick(new Set()); fold() } else if (!visit(v, !may || picked.has(v.id))) pick(new Set(v.kind === 'panel' ? [] : [v.id])) }
    if (still && m?.kind === 'move' && !e.shiftKey && m.boxes.size < 2) { const v = byId.get(m.id); if (v && visit(v, m.again)) return again() }
    if (m?.kind === 'move' || m?.kind === 'size' || m?.kind === 'end') { const done = [...over.current]; over.current.clear(); if (done.length) settle(done, p); else if (m.kind === 'move' && !m.moved && m.boxes.size > 1 && !e.shiftKey) { const id = (document.elementsFromPoint(e.clientX, e.clientY).find(x => x.closest?.('[data-id]'))?.closest('[data-id]'))?.getAttribute('data-id'); if (id) choose([id]) } }
    if (m?.kind === 'erase') { if (gone.current.size) remove(at, gone.current); gone.current.clear() }
    if (m?.kind === 'draw') { const q = thin(m.points, 0.7 / c.z), xs = q.filter((_, i) => !(i % 2)), ys = q.filter((_, i) => i % 2), x = Math.min(...xs), y = Math.min(...ys), round = (n: number) => Math.round(n * 100) / 100; make(at, { kind: 'draw', x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y), points: q.map((n, i) => round(n - (i % 2 ? y : x))), ...style }) }
    if (m?.kind === 'make') create(m.tool, m.from, p, r && Math.max(r.w, r.h) * c.z > 12 ? r : undefined)
    again()
  }
  /** Where things lie by how one sees them, moving one says what it belongs to. */
  function settle(done: [string, Fields][], p: Point) {
    const free = done.filter(([id]) => !field?.spots.has(id)), held = done.filter(([id]) => field?.spots.has(id)); if (free.length) change(at, free); if (!held.length) return
    const to = vault && field!.way === 'map' ? regionAt(field!, p, r => r.leaf && r.id !== '~') : undefined
    if (!to) return nexus.say(vault && field!.way === 'map' ? 'Let it go over a topic to put it there' : `This is how it looks as a ${WAYS[field!.way][1].toLowerCase()}${vault ? '' : '. See it as placed to move things'}`)
    const g = nexus.graph, here = `${at}/topics/${to.id}`, some = held.filter(([id]) => (g.at(`${at}/pages/${id}/in`).one?.value as any)?.['@'] !== here); if (!some.length) return
    nexus.commit(...some.flatMap(([id]) => [g.set(`${at}/pages/${id}/in`, { '@': here }), g.set(`${at}/pages/${id}/n`, 1e3)])); nexus.say(`Now in ${to.title}`)
  }
  function create(t: Tool, from: Point, p: Point, r?: Box) {
    setTool('select')
    if (t === 'line' || t === 'arrow') { if (!r) return; const a = hit(from), b = hit(p), end = (q: Point, v?: View) => ({ ...q, ...v && a !== b ? { item: v.id } : {} }); return pick(new Set([make(at, { kind: t, x: 0, y: 0, w: 1, h: 1, from: end(from, a), to: end(p, b), color: style.color, size: style.size, dash: style.dash })])) }
    const [w, h] = SIZES[t] ?? [200, 120], b = r ?? (t === 'text' ? { x: p.x, y: p.y - 16, w, h } : { x: p.x - w / 2, y: p.y - h / 2, w, h }), place = { x: b.x, y: b.y, w: Math.max(b.w, 40), h: Math.max(b.h, 30) }
    if (t === 'space') { const id = uuid().slice(0, 12), to = `${at}/projects/${id}`, item = make(at, { kind: 'space', ...place, w: Math.max(place.w, 160), h: Math.max(place.h, 120), of: { '@': to } }, commits(nexus.graph, to, { title: 'Untitled' })); pick(new Set([item])); return setTimeout(() => setName(to), 50) }
    const id = make(at, { kind: t, ...place, ...t === 'sticky' ? { color: style.color === 'white' ? 'yellow' : style.color, size: 'm' } : ['text', 'rectangle', 'ellipse', 'diamond'].includes(t) ? style : t === 'frame' ? { text: 'Frame' } : {} }); pick(new Set([id])); edit(id)
  }
  const [naming, setName] = useState<string>()
  function twice(e: React.MouseEvent) {
    // Holding on to the pointer makes the board the target of every click: what is under it says what was meant.
    const under = document.elementFromPoint(e.clientX, e.clientY); if (!under || under.closest('.ui, .veil') || under.closest(CONTROL) || e.button) return
    const p = here(e), id = under.closest('[data-id]')?.getAttribute('data-id') ?? small(p, under), v = id ? byId.get(id) : undefined, r = !v && field && regionAt(field, p, r => r.w * c.z < size.w * 0.8)
    if (r) return fly(look(r, 1.15))
    if (!v) { if (may && tool === 'select') create('text', p, p); return }
    if (v.kind === 'space' || v.kind === 'panel' || (v.kind === 'note' && v.of)) { if (v.kind === 'panel') fly(read(v)); else visit(v, true); return }
    if (['embed', 'chat', 'image', 'reading'].includes(v.kind) || !may) return use(v)
    if (v.kind === 'ref' && v.of) return go('/' + v.of)
    edit(v.id)
  }
  /** Reading or playing it, where it is large enough for that. */
  const use = (v: View) => { activate(v.id); if (v.w * cam.current.z < Math.min(size.w * 0.75, 420) && !(v.file && /^image\//.test(String(v.file.type)))) fly(read(v)) }
  const fold = () => { if (unfolded.at) unfold('') }
  /** Goes into or up to it, when that is what pressing it means. */
  function visit(v: View, meant: boolean): boolean {
    if (field?.spots.has(v.id) && v.w * cam.current.z < NEAR) { pick(new Set([v.id])); fly(look(v, Math.min(1.15 / (v.k ?? 1), 420 / v.w))); return true }
    if (v.kind === 'space' && v.of && meant) { enter(v, true); return true }
    if (v.kind === 'image' && v.file && !/^image\//.test(String(v.file.type)) && meant) { use(v); return true }
    if (v.kind === 'panel' && v.text !== 'page' && v.w * cam.current.z < (at ? 200 : 260)) { fly(read(v)); return true }
    if (v.kind === 'note' && v.of && meant) { pick(new Set()); unfold(v.at); fly(read({ ...v, w: 700 * (v.k ?? 1), h: 900 * (v.k ?? 1) })); return true }
    return false
  }
  const answered = (id: string) => { if (byId.get(id)?.kind === 'question' && may) void nexus.settled().then(() => nexus.run(`${at}/items/${id}`, 'answer')).catch(e => nexus.say(e.message)) }

  // ---- Keys and the clipboard ----
  const act = {
    remove: () => { if (some.length) { remove(at, some.filter(v => !v.locked).map(v => v.id)); pick(new Set()) } }, double: () => pick(new Set(paste(at, copy(at, picked)))), all: () => pick(new Set(all.filter(v => !v.locked).map(v => v.id))), group: () => { const g = some.every(v => v.group && v.group === some[0].group) ? '' : uuid().slice(0, 8); change(at, some.map(v => [v.id, { group: g }])) }, lock: () => change(at, some.map(v => [v.id, { locked: !some[0].locked }])),
  }
  const keys = useRef<(e: KeyboardEvent) => void>(undefined)
  const turn = (back: boolean) => {
    const where = back ? nexus.undo() : nexus.redo(); if (where === undefined) return nexus.say(back ? 'Nothing to undo' : 'Nothing to redo')
    if (at && where !== at && !where.startsWith(at + '/') || !at) nexus.say(`${back ? 'Undone' : 'Done again'}: ${where.split('/').slice(0, where.includes('/projects/') ? 3 : 2).map((x, i, all) => i === 2 ? nexus.graph.at(all.join('/') + '/title').one?.value ?? x : x).join(' / ')}`)
  }
  keys.current = e => {
    if (document.querySelector('.veil') || (e.target as HTMLElement).closest?.('input:not([type=range], [type=checkbox], [type=file]), textarea, select')) return
    if ((e.target as HTMLElement).matches?.('input') && !e.ctrlKey && !e.metaKey) return
    const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey, done = () => e.preventDefault()
    if (cmd && k === 'z') { done(); return turn(!e.shiftKey) } if (cmd && k === 'y') { done(); return turn(false) } if (cmd && k === 'a') { done(); return act.all() }
    if (cmd && k === '0') { done(); return zoom(1 / c.z, { x: size.w / 2, y: size.h / 2 }) } if (cmd && (k === '=' || k === '+' || k === '-')) { done(); return zoom(k === '-' ? 0.8 : 1.25, { x: size.w / 2, y: size.h / 2 }) }
    if (cmd && may && k === 'd') { done(); return act.double() } if (cmd && may && k === 'g') { done(); return some.length ? act.group() : undefined } if (cmd || e.altKey) return
    if (k === ' ') { done(); held.current = true; return again() } if (k === '1' && e.shiftKey || k === '!') return fly(whole(edge)) ; if (k === '2' && ring || k === '@' && ring) return fly(whole(ring!))
    if (k === 'escape') { if (unfolded.at) return fold(); setMenu(undefined); setComment(undefined); activate(undefined); if (tool !== 'select') return setTool('select'); if (picked.size) return pick(new Set()); if (above !== undefined) leave(true); return }
    if (k === 'enter' && some[0]) { done(); const v = some[0]; return v.kind === 'space' || v.of && v.kind === 'note' ? void visit(v, true) : may && !v.of && !['embed', 'image', 'draw', 'panel'].includes(v.kind) ? edit(v.id) : use(v) }
    if (!may) return
    if (k === 'delete' || k === 'backspace') { done(); return act.remove() } if (k === ']' || k === '[') return order(at, picked, k === ']')
    if (k.startsWith('arrow') && some.length) { done(); const n = (e.shiftKey ? 20 : 2) / Math.min(1, c.z), dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dy = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0, boxes = new Map(some.map(v => [v.id, v])); return change(at, some.filter(v => !v.locked).map(v => [v.id, isLine(v) ? { from: shift(v.from, dx, dy, boxes), to: shift(v.to, dx, dy, boxes) } as Fields : { x: v.x + dx, y: v.y + dy }])) }
    const t = TOOLS.find(t => t?.[1] === k); if (t && (project || t[0] !== 'comment')) { done(); setTool(t[0]) } if (k === 'i') setInsert('find')
  }
  const whole = (b: Box): Camera => { const z = Math.min(2, (size.w - 90) / b.w, (size.h - 170) / b.h); return { z, x: b.x + b.w / 2 - size.w / 2 / z, y: b.y + b.h / 2 - size.h / 2 / z } }
  const clipboard = useRef<(e: ClipboardEvent) => void>(undefined)
  clipboard.current = e => {
    if (document.querySelector('.veil') || (e.target as HTMLElement).closest?.('input, textarea, select')) return
    if (e.type !== 'paste') { if (!some.length || getSelection()?.toString()) return; e.preventDefault(); clip.current = JSON.stringify({ nexus: copy(at, picked) }); e.clipboardData!.setData('text/plain', clip.current); if (e.type === 'cut' && may) act.remove(); return }
    if (!may) return; e.preventDefault()
    const p = world(mouse.current), files = [...e.clipboardData!.files], text = e.clipboardData!.getData('text/plain').trim()
    if (files.length) return void drop(at, files, p); if (!text) return
    if (text.startsWith('{"nexus":')) { try { const { nexus: items } = JSON.parse(text); if (Array.isArray(items)) pick(new Set(paste(at, items.slice(0, 3000), p))); return } catch {} }
    if (/^https?:\/\/\S+$/.test(text)) return void place(at, text, p).catch(x => nexus.say(x.message))
    make(at, text.length > 280 || /^#|\n[-#*]/.test(text) ? { kind: 'note', text, x: p.x - 180, y: p.y - 130, w: 360, h: 260 } : { kind: 'text', text, x: p.x, y: p.y, w: 320, h: Math.max(32, Math.ceil(text.length / 26) * 30), ...style })
  }
  useEffect(() => {
    const d = (e: KeyboardEvent) => keys.current?.(e), u = (e: KeyboardEvent) => { if (e.key === ' ') { held.current = false; again() } }, p = (e: ClipboardEvent) => clipboard.current?.(e)
    addEventListener('keydown', d); addEventListener('keyup', u); for (const x of ['copy', 'cut', 'paste'] as const) addEventListener(x, p); return () => { removeEventListener('keydown', d); removeEventListener('keyup', u); for (const x of ['copy', 'cut', 'paste'] as const) removeEventListener(x, p); cancelAnimationFrame(frame.current) }
  }, [])

  // ---- Drawn ----
  // What is imported while one is here is put here.
  useEffect(() => {
    if (!may || !loaded || size.w < 2) return
    const take = (files: File[]) => void drop(at, files, middle(), { free: true, hidden: !!person, there: (ids, b) => { setTool('select'); pick(new Set(ids)); fly(look(b, 1.15)); nexus.say(`${ids.length === 1 ? 'Added' : `${ids.length} files added`} to ${person ? 'your place. Only you can see ' + (ids.length === 1 ? 'it' : 'them') : `“${name}”`}`) } }).catch(e => nexus.say(e.message))
    const put = travel.put = (files: File[], into: string) => { if (into !== at) return false; take(files); return true }, had = travel.waiting; if (had?.into === at) { travel.waiting = undefined; take(had.files) }
    return () => { if (travel.put === put) travel.put = undefined }
  })
  useEffect(() => {
    const is = (x?: string): string | undefined => !x ? undefined : isVault(x) ? is(onOf(x)) : isProject(x) && !isBio(x) && nexus.may(x) ? x : undefined
    const into = travel.into = () => is(some.length === 1 && some[0].kind === 'space' ? some[0].of : undefined) ?? is(at); return () => { if (travel.into === into) travel.into = undefined }
  })
  const middle = () => world({ x: size.w / 2, y: size.h / 2 }), m = mode.current, crumbs = trail(at), panelled = some.some(v => v.kind === 'panel'), over__ = over_ ?? (field && picked.size === 1 ? [...picked][0] : undefined), lines = over__ && !field && m?.kind !== 'pan' ? relations(nexus.graph, at, over__) : [], lit = lines.length ? new Set([over__!, ...lines.flatMap(l => [l.from, l.to])]) : undefined, pointed = at === '' && over_ ? home.map?.nodes[home.index.get(over_) ?? -1] : undefined, zoomed = c.z * 10, people = [...nexus.people.values()].filter(p => p.at === at && Date.now() - p.seen < 60_000)
  const gap = 24 * 2 ** Math.round(Math.log2(1 / c.z)) * c.z, lined = some.length === 1 && isLine(some[0]) ? some[0] : undefined, styled = some.length ? some.filter(v => STYLED.some(() => ['text', 'sticky', 'rectangle', 'ellipse', 'diamond', 'draw', 'line', 'arrow', 'frame'].includes(v.kind))) : []
  const restyle = (k: string, x: string) => { setStyle(s => ({ ...s, [k]: x })); if (styled.length) change(at, styled.map(v => [v.id, { [k]: x }])) }
  return <><Top crumbs={crumbs.map((x, i) => <span key={x.at} style={{ display: 'contents' }}>{i > 0 && <span className="sep">/</span>}{i === crumbs.length - 1 ? <button className="here" style={{ all: 'unset', cursor: 'pointer', color: '#fff', fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis' }} title="About this" onClick={() => project && !bio ? setPane(pane === 'about' ? undefined : 'about') : fly(landing())}>{x.name}</button> : <Go to={'/' + x.at}>{x.name}</Go>}</span>)}>
      {people.slice(0, 5).map(p => <span key={p.id} title={p.name}>{p.who ? <Avatar src={picture(nexus.graph.at(p.who + '/avatar').one?.value, p.who + '/avatar')} name={p.name} size={24} /> : null}</span>)}{me && project && !bio && at.split('/')[0] !== me && <span className="hide"><Follow at={at} /></span>}
      {may && !person && <><Access at={at} open={nexus.may(at + '/.who') ? () => setShare(true) : undefined} word={false} />{nexus.may(at + '/.who') && <button className="btn hide" onClick={() => setShare(true)}><Icon name="share" /> Share</button>}</>}
      {<Menu title="More" label={<Icon name="more" />}>{project && !bio && <button onClick={() => setPane('about')}>About and tags</button>}{may && project && <button onClick={() => setPane('history')}><Icon name="history" /> History</button>}{may && project && nexus.may(at + '/.who') && <button onClick={() => setShare(true)}><Icon name="share" /> Who may</button>}{project && (may || !bio) && <hr />}<button onClick={() => save(at, some.length ? some : all, 'png')}>Save {some.length ? 'what is selected' : 'all of it'} as PNG</button><button onClick={() => save(at, some.length ? some : all, 'svg')}>Save as SVG</button>{project && me === at.split('/')[0] && !bio && <><hr /><button className="bad-text" onClick={() => { if (confirm(`Remove “${it.title.one}” and everything in it?`)) { const p = ray(at); leave(true); p.drop() } }}>Remove project</button></>}</Menu>}</Top>
    <Places all={all} at={at} me={me} z={c} size={size} to={v => fly(Array.isArray(v) ? look(around(v)!, 1.1) : v ? read(v) : look(around(all) ?? edge, at ? 1 : 0.13))} />
    {vault && <Progress at={at} />}{it.draft.one === true && <div className="banner"><span>Suggested from your notes. Only you see it.</span><button className="btn main" onClick={() => keep(at)}>Keep</button><button className="btn bad" onClick={() => { const p = ray(at); leave(true); p.drop() }}>Discard</button></div>}
    <div ref={box} className={`board${held.current || tool === 'hand' ? ' grab' : ''}${m?.kind === 'pan' ? ' held' : ''}${!['select', 'hand'].includes(tool) ? ' cross' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={twice} onDragStart={e => e.preventDefault()} onContextMenu={e => { if ((e.target as HTMLElement).closest('textarea, input, .ui, .veil')) return; e.preventDefault(); setMenu({ x: Math.min(e.clientX, innerWidth - 230), y: Math.min(e.clientY, innerHeight - 380) }) }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!may) return; if (isMany(e.dataTransfer)) return void dropped(e.dataTransfer).then(x => travel.show?.('import', x)); const p = here(e), files = [...e.dataTransfer.files], url = e.dataTransfer.getData('text/uri-list').split('\n')[0]; if (files.length) void drop(at, files, p); else if (url) void place(at, url, p).catch(x => nexus.say(x.message)) }}>
      <div className="grid" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.13) 1px, transparent 1px)', backgroundSize: `${gap}px ${gap}px`, backgroundPosition: `${-c.x * c.z % gap}px ${-c.y * c.z % gap}px` }} />
      {field && <Field laid={field} c={c} size={size} hover={m ? undefined : over__ && field.spots.has(over__) ? over__ : undefined} lit={finding.at === at && finding.ids ? finding.ids : undefined} />}
      {lit && <style>{`.dimmed > .item { opacity: .16 } ${[...lit].map(x => `.dimmed > [data-id="${CSS.escape(x)}"]`).join(', ')} { opacity: 1 }`}</style>}
      <div className="world" style={{ transform: `scale(${c.z}) translate(${-c.x}px, ${-c.y}px)`, ['--node' as any]: Math.min(1.5, Math.max(0.62, Math.sqrt(zoomed))) / c.z }}>
        {at !== '' && <div className="edge" style={{ left: edge.x, top: edge.y, width: edge.w, height: edge.h, borderWidth: 1.5 / c.z }} />}
        {lines.length > 0 && <svg className="lines">{lines.map((l, i) => { const a = find(l.from), b = find(l.to); if (!a || !b) return null; const p = centre(a), q = centre(b); return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={l.color} strokeDasharray={l.dash} /> })}</svg>}
        <div className={'items' + (lit ? ' dimmed' : '') + (tool === 'select' || tool === 'erase' ? '' : ' still')}>{all.map(v => {
          if (gone.current.has(v.id)) return null
          if (field?.spots.has(v.id) && v.w * c.z < NEAR && unfolded.at !== v.at && v.id !== editing) return null
          if (isLine(v)) { const [a, b] = ends(v, find); return touch(seen, bounds(v, find)) ? <Drawn key={v.id} v={v} a={a} b={b} /> : null }
          return touch(seen, v) || v.id === editing ? <Thing key={v.id} v={v} board={at} px={v.w * c.z} editing={editing === v.id} active={active === v.id} done={() => { edit(x => x === v.id ? undefined : x); answered(v.id) }} /> : null })}</div>
        {m?.kind === 'draw' && <svg style={{ position: 'absolute', overflow: 'visible', width: 1, height: 1 }}><path d={smooth(m.points)} fill="none" stroke={COLORS[style.color]} strokeWidth={STROKE[style.size]} strokeLinecap="round" strokeLinejoin="round" /></svg>}
        {m?.kind === 'make' && rope.current && (m.tool === 'line' || m.tool === 'arrow') && <svg style={{ position: 'absolute', overflow: 'visible', width: 1, height: 1 }}><line x1={m.from.x} y1={m.from.y} x2={world(mouse.current).x} y2={world(mouse.current).y} stroke={COLORS[style.color]} strokeWidth={STROKE[style.size]} strokeLinecap="round" /></svg>}
        {rope.current && !(m?.kind === 'make' && (m.tool === 'line' || m.tool === 'arrow')) && <div className="rope" style={{ left: rope.current.x, top: rope.current.y, width: rope.current.w, height: rope.current.h, borderWidth: 1 / c.z }} />}
        {guides.current.map((g, i) => <div key={i} className="guide" style={{ left: g.x, top: g.y, width: g.w, height: g.h }} />)}
      </div>
      {some.map(v => !isLine(v) && <div key={v.id} className="picked" style={on(v, c)} />)}
      {people.flatMap(p => p.selected.map(id => { const v = byId.get(id); return v && !isLine(v) ? <div key={p.id + id} className="picked" style={{ ...on(v, c), borderColor: hue(p.id) }} /> : null }))}
      {ring && may && !editing && !lined && m?.kind !== 'move' && !some.every(v => v.locked) && !some.some(v => v.text === 'page' && v.kind === 'panel') && CORNERS.filter(k => !panelled || k === 'e' || k === 'w').map(k => <div key={k} className="handle-dot" data-corner={k} style={{ left: (ring.x + ring.w * (k.includes('w') ? 0 : k.includes('e') ? 1 : 0.5) - c.x) * c.z, top: (ring.y + ring.h * (k.includes('n') ? 0 : k.includes('s') ? 1 : 0.5) - c.y) * c.z, cursor: k + '-resize', opacity: k.length === 1 ? 0 : 1 }} />)}
      {lined && may && !lined.locked && ends(lined, find).map((p, i) => <div key={i} className="handle-dot end" data-end={i ? 'to' : 'from'} style={{ left: (p.x - c.x) * c.z, top: (p.y - c.y) * c.z }} />)}
      {people.map(p => <div key={p.id} className="cursor" style={{ transform: `translate(${(p.x - c.x) * c.z}px, ${(p.y - c.y) * c.z}px)` }}><svg viewBox="0 0 16 16"><path d="M1 1l13 5-6 2-2 6z" fill={hue(p.id)} /></svg><span style={{ background: hue(p.id) }}>{p.name}</span></div>)}
      {talk.each.where((t: any) => typeof t.x.one === 'number' && typeof t.y.one === 'number').map((t: any) => <button key={t.$.id} className={'pin ui' + (t.resolved.one ? ' done' : '')} aria-label="Comment" style={{ left: (t.x.one - c.x) * c.z, top: (t.y.one - c.y) * c.z }} onClick={() => setComment(comment === t.$.id ? undefined : t.$.id)}>{t.replies.each.count + 1}</button>).values}
      {comment && <Thread at={at} of={comment} close={() => setComment(undefined)} made={setComment} may={mayTalk} place={(() => { const p = typeof comment === 'string' ? { x: talk[comment].x.one ?? 0, y: talk[comment].y.one ?? 0 } : comment; return { left: Math.max(8, Math.min(size.w - 290, (p.x - c.x) * c.z + 32)), top: Math.max(56, Math.min(size.h - 240, (p.y - c.y) * c.z - 24)) } })()} />}
      {project && loaded && !all.length && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }} className="dimmer"><div>{may ? <>An empty Space. Double-click to write, paste a link, or drop files.<br />Zoom into a Space on it to go inside; zoom out to come back.</> : 'Nothing here yet.'}</div></div>}
    </div>
    {pointed && <div className="about"><b>{pointed.name}</b> <span className="dimmer small">{pointed.kind === 'player' ? pointed.at : `by ${pointed.at.split('/')[0]}`}</span>{pointed.about && <div className="small dim" style={{ marginTop: 5 }}>{pointed.about.slice(0, 180)}</div>}{pointed.tags.length > 0 && <div className="flex wrap" style={{ gap: 4, marginTop: 8 }}>{pointed.tags.map(t => <span key={t} className="tag">{t}</span>)}</div>}</div>}
    {at === '' && home.map && c.z < 0.3 && <div className="legend">{!home.map.nodes.length ? 'Nobody has shown themselves yet. Log in to be the first.' : lines.length ? [...new Map(lines.map(l => [l.why, l.color]))].map(([why, color]) => <span key={why}><i style={{ color }} />{why}</span>) : 'Closer is more alike. Zoom in on someone to be with them.'}</div>}
    {(may || mayTalk) && <div className="tools" role="toolbar" aria-label="Tools">{TOOLS.filter(t => !t || project || t[0] !== 'comment').filter(t => may || t && ['select', 'hand', 'comment'].includes(t[0])).map((t, i) => t ? <button key={t[0]} className={'tool' + (tool === t[0] ? ' on' : '')} title={`${person && t[0] === 'space' ? 'New project' : t[2]} (${t[1].toUpperCase()})`} aria-label={person && t[0] === 'space' ? 'New project' : t[2]} aria-pressed={tool === t[0]} onClick={() => { setTool(t[0]); if (!['select', 'hand'].includes(t[0])) pick(new Set()) }}><Icon name={t[0]} /></button> : <span key={i} className="gap" />)}
      {may && <><span className="gap" /><label className="tool" title="Image or file"><Icon name="image" /><input type="file" multiple hidden onChange={e => { void drop(at, [...e.target.files ?? []], middle()); e.target.value = '' }} /></label><button className="tool" title="Website: show it here" aria-label="Website" onClick={() => { const u = prompt('The address of a website, video, document or Discord message'); if (u) { const url = /^https?:\/\//.test(u) ? u : 'https://' + u; try { void place(at, url, middle()).catch(x => nexus.say(x.message)) } catch { nexus.say('That is not an address') } } }}><Icon name="embed" /></button><button className="tool" title="Something from here: a note, project, person, conversation (I)" aria-label="Insert" onClick={() => setInsert('find')}><Icon name="ref" /></button><button className="tool" title="A piece of you: what you say, your sites, projects, reading" aria-label="A piece of you" onClick={() => setInsert('pieces')}><Icon name="person" /></button><button className="tool" title="Something you read" aria-label="Reading" onClick={() => setInsert('reading')}><Icon name="reading" /></button><span className="gap" /><button className="tool" title="Undo (Ctrl Z)" aria-label="Undo" disabled={!nexus.can.undo} onClick={() => turn(true)}><Icon name="undo" /></button><button className="tool" title="Redo (Ctrl Y, or Ctrl Shift Z)" aria-label="Redo" disabled={!nexus.can.redo} onClick={() => turn(false)}><Icon name="redo" /></button></>}</div>}
    {may && !pane && !editing && !panelled && (styled.length > 0 || ['draw', 'line', 'arrow', 'rectangle', 'ellipse', 'diamond', 'text', 'sticky'].includes(tool)) && m?.kind !== 'move' && <Style now={k => styled.length ? styled.every(v => (v as any)[k] === (styled[0] as any)[k]) ? (styled[0] as any)[k] : '' : style[k]} set={restyle} />}
    <Little all={all} find={find} c={c} size={size} edge={edge} to={p => set({ ...c, x: p.x - size.w / 2 / c.z, y: p.y - size.h / 2 / c.z })}><button className="btn" title="See all of it (Shift 1)" onClick={() => fly(at ? whole(edge) : landing())}>{Math.round(c.z * (at ? 100 : 1000))}%</button>{above !== undefined && <button className="btn" title="Out of this Space (Esc)" onClick={() => leave(true)}>Out</button>}</Little>
    {menu && <div className="pop" style={{ position: 'fixed', left: menu.x, top: menu.y }} onClick={() => setMenu(undefined)}>{some.length ? <>
      {some.length === 1 && some[0].of && <button onClick={() => { if (!visit(some[0], true)) go('/' + some[0].of) }}>Open</button>}{some.length === 1 && some[0].kind === 'space' && some[0].of && nexus.may(some[0].of) && !isBio(some[0].of) && <button onClick={() => setName(some[0].of)}>Rename</button>}
      {may && <><button onClick={act.double}>Duplicate<kbd>Ctrl D</kbd></button><button onClick={() => order(at, picked, true)}>To the front<kbd>]</kbd></button><button onClick={() => order(at, picked, false)}>To the back<kbd>[</kbd></button>{some.length > 1 && <button onClick={act.group}>{some.every(v => v.group && v.group === some[0].group) ? 'Ungroup' : 'Group'}<kbd>Ctrl G</kbd></button>}<button onClick={act.lock}>{some[0].locked ? 'Unlock' : 'Lock'}</button>
        {some.length > 1 && <div className="seg" style={{ padding: '4px 6px' }}>{[['left', '⇤'], ['centre', '↔'], ['right', '⇥'], ['top', '⤒'], ['middle', '↕'], ['bottom', '⤓'], ['across', '⋯'], ['down', '⋮'], ['grid', '▦']].map(([h, s]) => <button key={h} title={`Align: ${h}`} style={{ padding: '3px 0', textAlign: 'center' }} onClick={() => align(at, some, h)}>{s}</button>)}</div>}
        {some.length === 1 && some[0].kind === 'question' && <><button onClick={() => answered(some[0].id)}>Ask again</button><button onClick={() => change(at, [[some[0].id, { standing: !some[0].standing }]])}>{some[0].standing ? 'Stop keeping it up to date' : 'Keep its answer up to date'}</button></>}</>}
      {may && (project || vault) && !bio && some.length === 1 && some[0].kind === 'image' && (some[0].file?.file || some[0].url) && <button onClick={() => { ray(at).icon.set(some[0].file?.file ? ref(some[0].at + '/file') : some[0].url!); nexus.say('This is its icon now') }}>Use as the icon</button>}
      <button onClick={() => save(at, some, 'png')}>Save as PNG</button>{may && <><hr /><button className="bad-text" onClick={act.remove}>Remove<kbd>Del</kbd></button></>}</> : <>{may && navigator.clipboard && <button onClick={() => void navigator.clipboard.readText().then(t => { const d = new DataTransfer(); d.setData('text/plain', t); clipboard.current?.(new ClipboardEvent('paste', { clipboardData: d })) }, () => nexus.say('Use Ctrl V to paste'))}>Paste<kbd>Ctrl V</kbd></button>}<button onClick={act.all}>Select all<kbd>Ctrl A</kbd></button><button onClick={() => fly(whole(edge))}>See all of it</button><button onClick={() => save(at, all, 'png')}>Save all of it as PNG</button>{mayTalk && <button onClick={() => { const r = box.current!.getBoundingClientRect(); setComment(world({ x: menu.x - r.left, y: menu.y - r.top })) }}>Comment here</button>}</>}</div>}
    {pane && <aside className="pane"><header><span className="grow">{pane === 'history' ? 'History' : 'About'}</span><button className="btn bare" aria-label="Close" onClick={() => setPane(undefined)}><Icon name="close" /></button></header><div className="in">{pane === 'history' ? <History at={at} /> : <About at={at} may={may} />}</div></aside>}
    {share && <Share at={own(at)} board={project} close={() => setShare(false)} />}{insert === 'find' && <Insert close={() => setInsert(undefined)} put={f => pick(new Set([put(at, f, middle())]))} />}{(insert === 'reading' || insert === 'shelf') && me && <AddReading at={me} close={() => setInsert(undefined)} done={insert === 'reading' ? r => put(at, r, middle()) : undefined} />}{insert === 'pieces' && me && <Pieces all={all} close={() => setInsert(undefined)} put={x => { const id = piece(at, x, middle()); setTool('select'); pick(new Set([id])); setTimeout(() => { const v = views(nexus.graph, at).find(v => v.id === id); if (v) fly(read(v)) }, 350) }} show={v => { pick(new Set([v.id])); fly(read(v)) }} />}{naming && <Name at={naming} close={() => setName(undefined)} />}</>
}
const on = (v: Box, c: Camera) => ({ left: (v.x - c.x) * c.z - 2, top: (v.y - c.y) * c.z - 2, width: v.w * c.z + 4, height: v.h * c.z + 4 })
const hue = (id: string) => { let h = 0; for (const x of id) h = (h * 31 + x.charCodeAt(0)) % 360; return `hsl(${h} 70% 68%)` }
/** An end that holds on to something moves with that; one that doesn't, with the line. */
const shift = (e: View['from'], dx: number, dy: number, _: Map<string, View>) => ({ ...e, x: e.x + dx, y: e.y + dy })
function trail(at: string): { at: string, name: string }[] { if (!at) return []; const on = onOf(at); if (on) return [...trail(on), { at, name: titleOf(nexus.graph, at) || '…' }]; const parts = at.split('/'), out = [{ at: parts[0], name: parts[0] }]; for (let i = 2; i < parts.length; i += 2) { const x = parts.slice(0, i + 1).join('/'); out.push({ at: x, name: String(nexus.graph.at(x + '/title').one?.value ?? '…') }) } if (isBio(at)) out.push({ at, name: 'About' }); return out }

function Style({ now, set }: { now: (k: string) => string, set: (k: string, x: string) => void }) {
  const Seg = ({ k, all }: { k: string, all: [string, React.ReactNode][] }) => <div className="seg">{all.map(([x, label]) => <button key={x} title={x} className={now(k) === x ? 'on' : ''} onClick={() => set(k, x)}>{label}</button>)}</div>
  const line = (d?: string) => <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.500" strokeLinecap="round"><path d="M2 12h20" strokeDasharray={d} /></svg>, sq = (f: string, o = 1) => <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill={f} fillOpacity={o}><rect x="4" y="4" width="16" height="16" rx="2" /></svg>
  return <div className="style"><div className="swatches">{Object.entries(COLORS).map(([k, c]) => <button key={k} className={'swatch' + (now('color') === k ? ' on' : '')} style={{ background: c }} title={k} aria-label={k} onClick={() => set('color', k)} />)}</div><Seg k="size" all={[['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']]} /><Seg k="fill" all={[['none', sq('none')], ['semi', sq('currentColor', .3)], ['solid', sq('currentColor')]]} /><Seg k="dash" all={[['solid', line()], ['dashed', line('6 5')], ['dotted', line('0 5')]]} /></div>
}
/** What is being done to an import, wherever one looks in it. */
function Progress({ at }: { at: string }) {
  const it = useRay<Import>(at, 1), status = it.status.one ?? '', missing = it.missing.one, l = links.get(at), may = nexus.may(at); useVersion('~links')
  if (DOING[status] && status !== 'failed') return <div className="banner" role="status"><span className="working" /><span style={{ paddingRight: 6 }}>{it.doing.one || DOING[status]}</span></div>
  if (may && missing) return <div className="banner"><span>{missing} notes are no longer where they came from</span><button className="btn bad" onClick={() => { if (l) void bringUp(at, true, true); else nexus.run(at, 'indexed', { sure: true }).catch(e => nexus.say(e.message)) }}>Remove them here</button><button className="btn" onClick={() => it.missing.remove()}>Keep</button></div>
  return null
}
/** What there is to go to in this Space. */
function Places({ all, at, me, z, size, to }: { all: View[], at: string, me?: string, z: Camera, size: { w: number, h: number }, to: (v?: View | View[]) => void }) {
  const v = (id: string) => all.find(v => v.id === id), here = { x: z.x + size.w / 2 / z.z, y: z.y + size.h / 2 / z.z }, projects = all.filter(v => v.id.startsWith('p-') || (v.kind === 'space' && v.of?.startsWith(at + '/projects/')))
  const list: [string, string, View | View[] | undefined, (() => void)?][] = at === '' ? [['space', 'Everyone', []], ...me ? [['group', 'You', v(me), () => go('/' + me)] as any] : [], ['reading', 'Reading', v('everyone')], ['chat', 'Discord', v('discord')]]
    : isPlayer(at) ? [['group', 'About', v('about')], ['space', 'Projects', projects.length ? projects : undefined], ['reading', 'Reading', v('reading')]]
    : isVault(at) ? [['import', 'About this import', v('info')]] : [], ways = waysOf(nexus.graph, at)
  if (!list.length && !ways) return null
  return <nav className="places ui" aria-label="Places here">{list.map(([icon, label, what, f]) => what && <button key={label} className={!Array.isArray(what) && within(what, here) && what.w * z.z > size.w * 0.3 ? 'on' : ''} onClick={() => f ? f() : to(Array.isArray(what) && !what.length ? undefined : what)}><Icon name={icon} />{label}</button>)}
    {ways && <div className="ways" role="group" aria-label="How to see it">{ways.all.map(w => <button key={w} className={ways.now === w ? 'on' : ''} aria-pressed={ways.now === w} title={WAYS[w][2] + (nexus.graph.at(at + '/way').one?.value === w ? `. Suggested: ${nexus.graph.at(at + '/why').one?.value ?? ''}` : '')} onClick={() => ways.now === w ? to() : see(at, w)}><Icon name={WAYS[w][0]} />{WAYS[w][1]}</button>)}</div>}</nav>
}
/** What someone is made of here, to put on any board of one's own. */
function Pieces({ all, close, put, show }: { all: View[], close: () => void, put: (x: string) => void, show: (v: View) => void }) {
  const me = useMe()
  return <Dialog title="A piece of you" close={close}><div className="choices">{PIECES.map(x => { const v = all.find(v => v.kind === 'panel' && v.text === x && (v.of ?? me) === me); return <button key={x} className="choice piece" onClick={() => { close(); v ? show(v) : put(x) }}><Icon name={PANELS[x][0]} /><b>{PANELS[x][1]}</b><span>{v ? 'Already here: show it' : 'Put it here'}</span></button> })}</div>
    <p className="small dimmer">It stays the same thing wherever you put it: change it in one place, and it changes in all. People see only what you let them.</p></Dialog>
}
function Little({ all, find, c, size, edge, to, children }: { all: View[], find: (id: string) => View | undefined, c: Camera, size: { w: number, h: number }, edge: Box, to: (p: Point) => void, children: React.ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null), W = 170, H = 110, b = around([edge, { x: c.x, y: c.y, w: size.w / c.z, h: size.h / c.z }])!, s = Math.min(W / b.w, H / b.h), ox = (W - b.w * s) / 2 - b.x * s, oy = (H - b.h * s) / 2 - b.y * s
  useEffect(() => { const x = ref.current!.getContext('2d')!; x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, W, H); for (const v of all) { if (v.text === 'logo' && v.kind === 'panel') continue; const q = bounds(v, find); x.fillStyle = v.kind === 'space' ? '#18A8BA' : COLORS[v.color] + (v.kind === 'frame' ? '22' : '99'); x.fillRect(q.x * s + ox, q.y * s + oy, Math.max(1, q.w * s), Math.max(1, isLine(v) ? 1 : q.h * s)) } x.strokeStyle = '#fff'; x.strokeRect(c.x * s + ox, c.y * s + oy, size.w / c.z * s, size.h / c.z * s) })
  const jump = (e: Pointing) => { if (!e.buttons) return; const r = ref.current!.getBoundingClientRect(); to({ x: (e.clientX - r.left - ox) / s, y: (e.clientY - r.top - oy) / s }) }
  return <div className="zoom"><canvas ref={ref} width={W * 2} height={H * 2} style={{ width: W, height: H }} aria-label="All of it, small" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); jump(e) }} onPointerMove={jump} /><div style={{ display: 'flex', flexDirection: 'column-reverse', gap: 6 }}>{children}</div></div>
}
function Thread({ at, of, close, made, may, place }: { at: string, of: string | Point, close: () => void, made: (id: string) => void, may: boolean, place: React.CSSProperties }) {
  const id = typeof of === 'string' ? of : undefined, t = ray(`${at}/comments/${id ?? 'new'}`), [text, set] = useState(''), me = useMe(), by = id ? t.text.$.entries.one : undefined
  const say = () => { if (!text.trim()) return; if (id) nexus.commit(...commits(nexus.graph, `${at}/comments/${id}/replies/${uuid().slice(0, 12)}`, { text })); else { const n = uuid().slice(0, 12); nexus.commit(...commits(nexus.graph, `${at}/comments/${n}`, { text, x: (of as Point).x, y: (of as Point).y })); made(n) } set('') }
  const Said = ({ e }: { e?: { value: unknown, who: string, when: number } }) => e ? <div style={{ marginBottom: 10 }}><div className="flex small"><Who at={e.who} size={18} /><span className="dimmer">{ago(e.when)}</span></div><div style={{ whiteSpace: 'pre-wrap', marginTop: 3, overflowWrap: 'anywhere' }}>{String(e.value)}</div></div> : null
  return <div className="thread ui" style={place} onWheel={e => e.stopPropagation()}><div style={{ maxHeight: 260, overflow: 'auto' }} className="scrolls">{id && <Said e={by} />}{id && t.replies.each.by((r: any) => r.text.$.entries.one?.when ?? 0).map((r: any) => <Said key={r.$.id} e={r.text.$.entries.one} />).values}</div>
    {may && <textarea className="field" rows={2} autoFocus placeholder={id ? 'Reply' : 'Comment'} value={text} onChange={e => set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); say() } if (e.key === 'Escape') close() }} />}<div className="flex" style={{ marginTop: 8 }}>{may && <button className="btn main" onClick={say}>{id ? 'Reply' : 'Comment'}</button>}{id && (nexus.may(at) || by?.who === me) && <><button className="btn" onClick={() => { t.resolved.set(!t.resolved.one); close() }}>{t.resolved.one ? 'Reopen' : 'Resolve'}</button><button className="btn bad" onClick={() => { t.drop(); close() }}>Remove</button></>}<button className="btn bare right" aria-label="Close" onClick={close}><Icon name="close" /></button></div></div>
}
function History({ at }: { at: string }) {
  const { value, error, again } = useRun(at, 'history', {})
  return <>{error && <p className="bad-text">{error}</p>}<p className="small dim" style={{ marginTop: 0 }}>Nothing is ever lost: go back to any moment, and forward again.</p><div className="table">{value?.map((h, i) => <div key={h.when} className="line"><div className="grow"><div className="flex">{h.who && <Who at={h.who} size={18} />}<span className="dimmer small">{ago(h.when)}</span></div><div className="small dim">{h.what.join(', ')} · {h.count} {h.count === 1 ? 'change' : 'changes'}</div></div>{i > 0 && <button className="btn" onClick={() => nexus.run(at, 'restore', { when: h.when }).then(x => { nexus.say(x.count ? 'It is as it was then' : 'It was the same then'); again() }, e => nexus.say(e.message))}>Go back</button>}</div>)}</div></>
}
function About({ at, may }: { at: string, may: boolean }) {
  const it = useRay(at, 1), people = useRun(at, 'followers', {}), back = useRun(at, 'backlinks', {}), related = useRun(at, 'related', {})
  return <><Edit value={it.title.one ?? ''} set={x => x && rename(at, x)} may={may}><b style={{ font: '24px var(--title)', color: '#fff' }}>{it.title.one}</b></Edit><div style={{ margin: '8px 0 14px' }}><Edit value={it.about.one ?? ''} set={x => x ? it.about.set(x) : it.about.remove()} may={may} many placeholder="What is it about?"><span className="dim">{it.about.one}</span></Edit></div><Tags at={at} may={may} />
    {(may || !!it.icon.one) && <Emblem at={at} may={may} />}
    <h3 className="small dim" style={{ marginTop: 24 }}>By</h3><Who at={at.split('/')[0]} />{!!people.value?.length && <><h3 className="small dim">Followed by</h3><div className="flex wrap">{people.value.map(p => <Who key={p.at} at={p.at} />)}</div></>}{!!related.value?.length && <><h3 className="small dim">Might care about this</h3><div className="flex wrap">{related.value.map(p => <Who key={p.at} at={p.at} />)}</div></>}{!!back.value?.length && <><h3 className="small dim">Shown in</h3>{back.value.map(b => <div key={b.at}><Go className="link" to={'/' + b.at}>{b.title}</Go></div>)}</>}</>
}
function Insert({ close, put }: { close: () => void, put: (at: string) => void }) {
  const [text, set] = useState(''), found = useRun(text.trim() ? '@public' : undefined, 'search', { text, count: 20 }), people = useRun('@public', 'people', { text }), channels = useRun('@public', 'channels', {})
  const kinds: Record<string, string> = { project: 'space', note: 'note', reading: 'reading', player: 'group', message: 'chat' }, me = useMe(); useRay(me ? me + '/reading' : '', 2)
  // What one reads oneself is one's own copy, first and once; someone else's says whose it is.
  const own = (f: Found) => f.kind === 'reading' && f.at.split('/')[0] === me, hits = text.trim() ? (found.value ?? []).filter(f => kinds[f.kind]) : [], mine = new Map(hits.filter(own).map(f => { const at = onShelf(me!, { title: f.title, by: String(nexus.graph.at(f.at + '/by').one?.value ?? '') }) ?? f.at; return [at, { ...f, at }] as const }))
  const all = [...mine.values(), ...hits.filter(f => !own(f))], add = (at: string) => { put(at); close() }, of = (f: Found) => f.kind === 'player' ? f.at.split('/')[0] : f.at
  return <Dialog title="Put something here" close={close}><input className="field" autoFocus placeholder="A note, project, person, or something said on Discord" value={text} onChange={e => set(e.target.value)} /><div className="table" style={{ marginTop: 10, maxHeight: '50vh', overflow: 'auto' }}>{people.value?.slice(0, 5).map(p => <button key={p.at} className="line" onClick={() => add(p.at)}><Who at={p.at} link={false} /></button>)}{channels.value?.filter(c => c.name.includes(text.toLowerCase())).slice(0, 6).map(c => <button key={c.at} className="line" onClick={() => add(c.at)}><span style={{ width: 18, display: 'grid' }}><Icon name="chat" /></span>{c.name}<span className="dimmer small right">the latest there</span></button>)}{all.map(f => <button key={f.at} className="line" onClick={() => add(of(f))}><span style={{ width: 18, display: 'grid' }}><Icon name={kinds[f.kind]} /></span><span className="grow"><span className="name">{f.title}</span>{own(f) ? <span className="small link" style={{ display: 'block' }}>{['On your shelf', where(f.at)].filter(Boolean).join(' · ')}</span> : <span className="small dim cut" style={{ display: 'block' }}>{f.text.slice(0, 100)}</span>}</span>{f.kind === 'reading' && !own(f) && <span className="small"><Who at={f.at.split('/')[0]} link={false} size={18} /></span>}</button>)}</div></Dialog>
}
function Name({ at, close }: { at: string, close: () => void }) {
  const it = ray(at), [text, set] = useState(it.title.one === 'Untitled' ? '' : String(it.title.one ?? ''))
  return <Dialog title="What is it called?" close={close}><form onSubmit={e => { e.preventDefault(); if (text.trim()) rename(at, text.trim()); close() }}><input className="field" autoFocus value={text} placeholder="Untitled" onChange={e => set(e.target.value)} /><div className="flex" style={{ marginTop: 12 }}><button className="btn main">Done</button></div></form></Dialog>
}
