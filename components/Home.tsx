'use client'
// Who and what there is. How close two things are is how alike what they are about is: that is the one thing worth reading
// off a picture of many people. Every other relation is a line, and only of what one points at, or it would be a hairball.
import { useEffect, useMemo, useRef, useState } from 'react'
import { NAME, type MapLink } from '../nexus/Nexus.ts'
import { go, useMe, useRun } from './client.ts'
import { Top } from './App.tsx'
import { Avatar, Go, Icon } from './ui.tsx'

const LINES: Record<MapLink['why'], [string, string]> = { by: ['#18A8BA', 'made by'], together: ['#4fd0df', 'works on'], follows: ['#ffffff88', 'follows'], reading: ['#e6ba34', 'read the same'] }

/** Places everything around the middle: alike things pull, all things push, nothing overlaps. The same every time. */
function place(n: number, near: [number, number, number][], by: [number, number][], wide: number) {
  // As wide or as tall as what it is looked at on, and around the middle instead of to one side of it.
  const HOLE = wide < 0.8 ? 170 : 215, kx = Math.min(1.25, Math.max(0.75, wide)), gx = Math.min(3, Math.max(1, 1 / wide)), gy = Math.min(2, Math.max(1, wide))
  const at = Array.from({ length: n }, (_, i) => { const a = i * 2.39996, r = HOLE + 40 + 34 * Math.sqrt(i); return { x: Math.cos(a) * r * kx, y: Math.sin(a) * r } })
  const rounds = n > 250 ? 140 : 320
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
export function Home() {
  const { value: map } = useRun('@public', 'map', {}), me = useMe()
  const places = useMemo(() => map ? place(map.nodes.length, map.near, map.links.filter(l => l.why === 'by').map(l => [l.from, l.to]), innerWidth / innerHeight) : [], [map])
  const [cam, setCam] = useState({ x: 0, y: 0, z: 1 }), [over, setOver] = useState<number>(), [held, setHeld] = useState(false), box = useRef<HTMLDivElement>(null), points = useRef(new Map<number, { x: number, y: number }>())
  const size = () => ({ w: box.current?.clientWidth ?? 1000, h: box.current?.clientHeight ?? 700 })
  useEffect(() => { if (!places.length) return; const { w, h } = size(), far = places.reduce((m, p) => Math.max(m, Math.abs(p.x) / (w / 2 - Math.min(80, w * 0.13)), Math.abs(p.y) / (h / 2 - 85)), 0.1); setCam({ x: 0, y: 0, z: Math.min(1.15, Math.max(0.35, 1 / far)) }) }, [places])
  const zoom = (by: number, x: number, y: number) => setCam(c => {
    const { w, h } = size(), z = Math.min(9, Math.max(0.15, c.z * by)), px = x - w / 2, py = y - h / 2, next = { z, x: c.x + px / c.z - px / z, y: c.y + py / c.z - py / z }
    // Zooming on into a project is going into it.
    if (by > 1 && z > 4.5 && map) { const i = places.findIndex((p, i) => map.nodes[i].kind === 'project' && Math.hypot((p.x - next.x) * z, (p.y - next.y) * z) < 170); if (i >= 0) { const to = '/' + map.nodes[i].at; queueMicrotask(() => go(to)) } }
    return next
  })
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); if (e.ctrlKey || (!e.deltaX && Math.abs(e.deltaY) >= 50)) zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.004)), e.clientX - r.left, e.clientY - r.top); else setCam(c => ({ ...c, x: c.x + e.deltaX / c.z, y: c.y + e.deltaY / c.z })) }
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel)
  }, [map, places])
  const move = (e: React.PointerEvent) => {
    const was = points.current.get(e.pointerId); if (!was) return
    const now = { x: e.clientX, y: e.clientY }, other = [...points.current].find(([id]) => id !== e.pointerId)?.[1]
    if (other) zoom(Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(was.x - other.x, was.y - other.y) || 1), (now.x + other.x) / 2, (now.y + other.y) / 2)
    else { if (!held && Math.hypot(now.x - was.x, now.y - was.y) < 4) return; setHeld(true); setCam(c => ({ ...c, x: c.x - (now.x - was.x) / c.z, y: c.y - (now.y - was.y) / c.z })) }
    points.current.set(e.pointerId, now)
  }
  const up = (e: React.PointerEvent) => { points.current.delete(e.pointerId); if (!points.current.size) setTimeout(() => setHeld(false)) }
  const { w, h } = size(), sx = (x: number) => w / 2 + (x - cam.x) * cam.z, sy = (y: number) => h / 2 + (y - cam.y) * cam.z
  const lines = over === undefined || !map ? [] : map.links.filter(l => l.from === over || l.to === over)
  const lit = new Set(over === undefined || !map ? [] : [over, ...lines.flatMap(l => [l.from, l.to]), ...map.near.filter(n => n[2] > 0.2 && (n[0] === over || n[1] === over)).flatMap(n => [n[0], n[1]])])
  const node = over !== undefined ? map?.nodes[over] : undefined, scale = Math.min(1.5, Math.max(0.62, Math.sqrt(cam.z)))
  return <><Top>{me && <Go to={'/' + me} className="btn hide">Your place</Go>}</Top>
    <div ref={box} className={'home' + (held ? ' held' : '')} onPointerDown={e => points.current.set(e.pointerId, { x: e.clientX, y: e.clientY })} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} onClickCapture={e => held && (e.preventDefault(), e.stopPropagation())}>
      <svg>{lines.map((l, i) => <line key={i} x1={sx(places[l.from].x)} y1={sy(places[l.from].y)} x2={sx(places[l.to].x)} y2={sy(places[l.to].y)} stroke={LINES[l.why][0]} strokeWidth={1.5} strokeDasharray={l.why === 'follows' ? '3 5' : undefined} />)}</svg>
      <div className="centre" style={{ left: sx(0), top: sy(0), transform: `scale(${cam.z})` }}><img src="/logo/semf.white.svg" alt="Society for Multidisciplinary and Fundamental Research" draggable={false} /><h1>{NAME}</h1></div>
      {map?.nodes.map((n, i) => { const x = sx(places[i]?.x ?? 0), y = sy(places[i]?.y ?? 0); if (x < -90 || y < -90 || x > w + 90 || y > h + 90) return null
        return <Go key={n.at} to={'/' + n.at} className={'node' + (over === undefined ? '' : lit.has(i) ? ' lit' : ' off')} style={{ left: x, top: y - 24 * scale, transform: `scale(${scale})`, transformOrigin: '50% 24px' }} onMouseEnter={() => setOver(i)} onMouseLeave={() => setOver(undefined)}>
          {n.kind === 'player' ? <Avatar src={n.avatar} name={n.name} size={48} /> : <span className="box"><Icon name="space" /></span>}<span className="label">{n.name}</span></Go> })}
    </div>
    {node && <div className="about"><b>{node.name}</b> <span className="dimmer small">{node.kind === 'player' ? node.at : `by ${node.at.split('/')[0]}`}</span>{node.about && <div className="small dim" style={{ marginTop: 5 }}>{node.about.slice(0, 180)}</div>}{node.tags.length > 0 && <div className="flex wrap" style={{ gap: 4, marginTop: 8 }}>{node.tags.map(t => <span key={t} className="tag">{t}</span>)}</div>}</div>}
    <div className="legend">{map && map.nodes.length > 1 && <>Closer is more alike. {Object.entries(LINES).map(([k, [c, label]]) => lines.some(l => l.why === k) && <span key={k}><i style={{ color: c }} />{label}</span>)}</>}{map && !map.nodes.length && 'Nobody has shown themselves yet. Log in to be the first.'}</div></>
}
