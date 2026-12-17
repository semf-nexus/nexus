'use client'
import { memo, useEffect, useRef, useState, type CSSProperties } from 'react'
import { fileUrl, type Project } from '../../nexus/Nexus.ts'
import { untitled } from '../../nexus/notes.ts'
import { nexus, ray, safe, useLoaded, useRay } from '../client.ts'
import { Access, Avatar, Icon, Who, picture, Logo, iconUrl } from '../ui.tsx'
import { pictureOf } from './ways.ts'
import { Markdown } from '../Markdown.tsx'
import { Chat } from '../Discord.tsx'
import { Answered } from '../Search.tsx'
import { useResolve } from '../Notes.tsx'
import { Panel, PANELS } from './Panel.tsx'
import { keep } from './projects.tsx'
import { home, isBio, isPlayer, laid, titleOf } from './spaces.ts'
import { Still } from './Field.tsx'
import { FileView } from '../Files.tsx'
import { Mine, Paper, STATUS, Far, Place } from '../Reading.tsx'
import { COLORS, STROKE, TEXT, boundary, dashes, ends, fit, isLine, smooth, views, type Point, type View } from './geometry.ts'

export const Drawn = memo(function Drawn({ v, a, b }: { v: View, a: Point, b: Point }) {
  const c = COLORS[v.color], w = STROKE[v.size], pad = w * 5 + 10, x = Math.min(a.x, b.x) - pad, y = Math.min(a.y, b.y) - pad, r = Math.atan2(b.y - a.y, b.x - a.x), head = Math.min(w * 2.4 + 6, Math.hypot(b.x - a.x, b.y - a.y) * 0.5), d = `M${a.x - x} ${a.y - y}L${b.x - x} ${b.y - y}`
  return <svg className="item" data-id={v.id} style={{ left: x, top: y, zIndex: v.z, width: Math.abs(a.x - b.x) + pad * 2, height: Math.abs(a.y - b.y) + pad * 2, pointerEvents: 'none', overflow: 'visible' }}>
    <path d={d} stroke="transparent" strokeWidth={w + 14} style={{ pointerEvents: v.locked ? 'none' : 'stroke' }} /><path d={d} stroke={c} strokeWidth={w} strokeLinecap="round" strokeDasharray={dashes(v.dash, w)} />
    {v.kind === 'arrow' && <path d={`M${b.x - x - Math.cos(r - 0.45) * head} ${b.y - y - Math.sin(r - 0.45) * head}L${b.x - x} ${b.y - y}L${b.x - x - Math.cos(r + 0.45) * head} ${b.y - y - Math.sin(r + 0.45) * head}`} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />}
    {v.text && <text x={(a.x + b.x) / 2 - x} y={(a.y + b.y) / 2 - y} fill={c} fontSize={TEXT[v.size] * 0.75} textAnchor="middle" dominantBaseline="middle" stroke="#0a0a0a" strokeWidth={6} paintOrder="stroke">{v.text}</text>}</svg>
})
type Props = { v: View, editing?: boolean, active?: boolean, done?: () => void, level?: number, px: number, board: string }
/** How wide, in steps: drawn again only when it makes a difference, and always the same at the same size. */
const about = (px: number) => 2 ** (Math.round(Math.log2(Math.max(1, px)) * 3) / 3)
/** Everything on a board but lines. `px` is how wide it is on the screen: nothing is loaded for what can't be read. */
export const Thing = memo(function Thing({ v, editing, active, done, level = 0, px: wide, board }: Props) {
  // Larger than by itself: all that is in it is.
  const px = about(wide), k = v.k ?? 1
  return <div className={'item' + (v.locked ? ' locked' : '')} data-id={v.kind === 'frame' ? undefined : v.id} style={{ left: v.x, top: v.y, transform: k === 1 ? undefined : `scale(${k})`, transformOrigin: '0 0', width: v.w / k, height: v.kind === 'panel' && !['bring', 'logo'].includes(v.text) && px > (isBio(board) ? 40 : 150) ? undefined : v.h / k, zIndex: v.kind === 'frame' ? 0 : v.z }}>
    {board === '' && px < 200 && v.text !== 'logo' ? <Node v={v} /> : <Inside {...{ v, editing, active, done, level, px, board }} />}
    {v.versions > 1 && !level && v.kind !== 'panel' && <button className="tag made versions" title="Two people wrote here at the same time. Click to put both together" onClick={() => { const t = ray(v.at).text; t.set([...new Set(t.all)].join('\n\n')) }}>{v.versions} versions</button>}</div>
}, (a, b) => a.v === b.v && a.editing === b.editing && a.active === b.active && a.board === b.board && about(a.px) === about(b.px))

/** Someone or something on the outermost Space, from far away: the same size however far, until one is near enough to see in. */
function Node({ v }: { v: View }) {
  const n = home.map?.nodes[home.index.get(v.id) ?? -1], [icon, title] = PANELS[v.text] ?? ['space', '']
  return <div className={'node' + (n && n.at === nexus.me ? ' me' : '')}>{n?.kind === 'player' ? <Avatar src={n.avatar} name={n.name} size={48} /> : <Logo src={n && (nexus.graph.has(n.at + '/title') ? iconUrl(nexus.graph.at(n.at + '/icon').one?.value, n.at) : n.avatar)}><span className={'box' + (n ? '' : ' panelled')}><Icon name={icon} /></span></Logo>}<span className="label">{n?.name ?? title}</span></div>
}
function Words({ v, editing, done, style, className = '', markdown }: { v: View, editing?: boolean, done?: () => void, style?: CSSProperties, className?: string, markdown?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null), last = useRef(v.text), [text, set] = useState(v.text), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const write = (x: string) => { clearTimeout(timer.current); if (x !== last.current) { last.current = x; ray(v.at).text.set(x) } }, grow = () => { const e = box.current; if (e && v.kind === 'text' && e.scrollHeight > v.h + 2) ray(v.at).h.set(e.scrollHeight) }
  const live = useRef(text); live.current = text
  useEffect(() => { if (!editing) return; set(v.text); last.current = v.text; const e = box.current!; e.focus(); e.select(); return () => write(live.current) }, [editing])
  if (!editing) return markdown ? <Markdown text={v.text} /> : <div className={'words ' + className} style={style}>{v.text}</div>
  return <textarea ref={box} className="words" style={{ ...style, textAlign: className.includes('mid') ? 'center' : undefined, height: '100%' }} value={text} onPointerDown={e => e.stopPropagation()} onChange={e => { const x = e.target.value; set(x); clearTimeout(timer.current); timer.current = setTimeout(() => { write(x); grow() }, 700) }} onBlur={() => { grow(); done?.() }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') e.currentTarget.blur() }} />
}
function Inside({ v, editing, active, done, level = 0, px, board }: Props) {
  const c = COLORS[v.color], w = STROKE[v.size], font = { fontSize: TEXT[v.size], color: c }
  switch (v.kind) {
    case 'text': return <Words {...{ v, editing, done }} style={font} />
    case 'sticky': return <div className="sticky" style={{ background: v.color === 'white' ? COLORS.yellow : c }}><Words {...{ v, editing, done }} style={{ fontSize: TEXT[v.size] * 0.85, color: '#10191a' }} /></div>
    case 'rectangle': case 'ellipse': case 'diamond': {
      const p = { fill: v.fill === 'solid' ? c : v.fill === 'semi' ? c + '2e' : 'transparent', stroke: c, strokeWidth: w, strokeDasharray: dashes(v.dash, w), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }, i = w / 2, { w: W, h: H } = v
      return <><svg width="100%" height="100%" style={{ position: 'absolute', overflow: 'visible' }}>{v.kind === 'rectangle' ? <rect x={i} y={i} width={Math.max(0, W - w)} height={Math.max(0, H - w)} rx={5} {...p} /> : v.kind === 'ellipse' ? <ellipse cx={W / 2} cy={H / 2} rx={Math.max(0, W / 2 - i)} ry={Math.max(0, H / 2 - i)} {...p} /> : <path d={`M${W / 2} ${i}L${W - i} ${H / 2}L${W / 2} ${H - i}L${i} ${H / 2}Z`} {...p} />}</svg><div style={{ position: 'relative', height: '100%' }}><Words {...{ v, editing, done }} className="mid" style={{ ...font, color: v.fill === 'solid' ? '#0a1214' : c, fontSize: TEXT[v.size] * 0.85 }} /></div></>
    }
    case 'draw': return <svg width="100%" height="100%" style={{ overflow: 'visible', pointerEvents: 'none' }}><path d={smooth(v.points)} fill="none" stroke="transparent" strokeWidth={w + 12} style={{ pointerEvents: v.locked || level ? 'none' : 'stroke' }} /><path d={smooth(v.points)} fill={v.fill === 'none' ? 'none' : c + '2e'} stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashes(v.dash, w)} /></svg>
    case 'frame': return <><div data-id={v.locked ? undefined : v.id} className="frame-name" style={{ fontSize: level ? 14 : Math.min(60, Math.max(14, 14 * v.w / Math.max(60, px))), pointerEvents: 'auto' }}>{editing ? <input autoFocus className="field" defaultValue={v.text} onPointerDown={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} onBlur={e => { if (e.target.value !== v.text) ray(v.at).text.set(e.target.value); done?.() }} /> : v.text || 'Frame'}</div><div className="frame-box" style={{ borderColor: v.color === 'white' ? undefined : c }} />{!v.locked && (['top', 'bottom', 'left', 'right'] as const).map(s => <div key={s} data-id={v.id} style={{ position: 'absolute', [s]: -5, ...(s === 'top' || s === 'bottom' ? { left: 0, right: 0, height: 10 } : { top: 0, bottom: 0, width: 10 }), pointerEvents: level ? 'none' : 'auto' }} />)}</>
    case 'image': return v.file?.file ? <FileView at={v.at + '/file'} f={v.file} px={px} active={active} /> : safe(v.url) ? <img src={safe(v.url)} alt={v.text} draggable={false} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block', borderRadius: 3 }} /> : <div className="cardy"><div className="in dimmer">Uploading…</div></div>
    case 'embed': return <Embed {...{ v, active, px }} />
    case 'note': return v.of ? <NoteCard at={v.of} {...{ active, px }} /> : <div className="cardy"><div className={'in' + (active ? ' scrolls' : '')}>{editing ? <Words {...{ v, editing, done }} style={{ fontSize: 13 }} /> : v.text ? <Markdown text={v.text} /> : <span className="dimmer">Double-click to write</span>}</div></div>
    case 'panel': return <Panel {...{ v, px, board }} />
    case 'space': return v.of ? <Space at={v.of} v={v} level={level} px={px} /> : null
    case 'reading': return v.of ? <ReadingCard at={v.of} /> : null
    case 'ref': return v.of ? <RefCard at={v.of} /> : null
    case 'chat': return v.of ? <div className="cardy" style={{ background: '#313338' }}>{px > 90 ? <Chat key={v.chat?.from} at={v.of} from={v.chat?.from} count={v.chat?.count} active={active} /> : null}</div> : null
    case 'question': return <div className="cardy" style={{ borderColor: 'rgba(24,168,186,.8)' }}><header><Icon name="question" /><div className="grow">{editing ? <Words {...{ v, editing, done }} style={{ height: 40 }} /> : v.text || <span className="dimmer">Double-click to ask</span>}</div></header><div className={'in' + (active ? ' scrolls' : '')}>{v.answer ? <Answered a={v.answer} q={v.text} /> : <span className="dimmer">{v.text ? 'Looking through what everyone who sees this may read…' : 'Its answer uses only what everyone who can see this board may read.'}</span>}</div></div>
  }
  return null
}
function Embed({ v, active, px }: { v: View, active?: boolean, px: number }) {
  const p = v.preview, frame = safe(p?.frame), host = (() => { try { return new URL(v.url).hostname.replace(/^www\./, '') } catch { return '' } })()
  // Only other sites, over https, without the right to navigate this page or to anything of this one.
  const may = frame?.startsWith('https://') && new URL(frame).origin !== location.origin
  return <div className="cardy"><header><Icon name="embed" /><span className="cut grow">{p?.title || v.url}</span><a href={safe(v.url)} target="_blank" rel="noopener noreferrer" aria-label={`Open ${host}`} title={host} style={{ display: 'grid' }}><Icon name="open" /></a></header>
    {may && px > 170 ? <iframe title={p?.title ?? v.url} src={frame} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation" allow="fullscreen; picture-in-picture; encrypted-media" style={{ flex: 1, border: 0, background: '#fff', pointerEvents: active ? 'auto' : 'none' }} />
      : <div className="in">{safe(p?.image) && <img src={safe(p?.image)} alt="" draggable={false} referrerPolicy="no-referrer" style={{ width: '100%', maxHeight: '65%', objectFit: 'cover', borderRadius: 4 }} />}<p style={{ margin: '8px 0' }}>{p?.about}</p><span className="dimmer">{host}{p && !frame && ' doesn\'t let itself be shown inside other sites'}</span></div>}{px > 110 && <Mine url={v.url} title={p?.title} />}</div>
}
function Hidden({ what }: { what: string }) { return <div className="cardy"><div className="in dimmer" style={{ display: 'grid', placeItems: 'center', textAlign: 'center' }}><span><Icon name="lock" /><br />{what} you can't see</span></div></div> }
function NoteCard({ at, active, px }: { at: string, active?: boolean, px: number }) {
  const n = useRay(at, 1), near = px > 110, c = useRay(near ? at + '/content' : '', 1), resolve = useResolve(near ? at : ''), loaded = useLoaded(at)
  if (loaded && !n.title.one) return <Hidden what="A note" />
  if (near && c.file.one && !c.text.one) return <FileView at={at + '/content/file'} f={c.file.one} px={px} active={active} title={n.title.one} more={safe(n.url.one) && <Origin url={n.url.one} />} />
  // Too small to read, its picture says more than its words.
  const shown = !active && px < 240 ? pictureOf(nexus.graph, at).picture : undefined
  if (shown && px >= 16) return <div className="cardy">{px >= 46 && <header><span className="cut grow">{n.title.one}</span></header>}<img src={safe(shown)} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={e => { e.currentTarget.style.visibility = 'hidden' }} style={{ flex: 1, minHeight: 0, width: '100%', objectFit: 'cover', objectPosition: '50% 30%' }} /></div>
  return <div className="cardy"><header><Icon name="note" /><span className="cut grow">{n.title.one}</span>{safe(n.url.one) && <Origin url={n.url.one} />}</header><div className={'in' + (active ? ' scrolls' : '')}>{near && <Markdown text={untitled(String(c.text.one ?? ''), n.title.one).slice(0, active ? 1e5 : 1500)} resolve={resolve} />}</div></div>
}
/** Where it came from, opened there. */
function Origin({ url }: { url: string }) { const host = (() => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } })(); return <a href={safe(url)} target="_blank" rel="noopener noreferrer" title={`Open on ${host}`} aria-label={`Open on ${host}`} style={{ display: 'grid' }}><Icon name="open" /></a> }
function ReadingCard({ at }: { at: string }) {
  const r = useRay(at, 1), loaded = useLoaded(at), w = r.wikipedia.one, title = String(r.title.one ?? ''); if (loaded && !title) return <Hidden what="Something read" />
  return <div className="cardy"><div className="in" style={{ display: 'flex', gap: 12 }}><Paper at={at} title={title} image={r.image.one || w?.image} /><div className="grow"><b style={{ color: '#fff' }}>{title}</b><div className="dim">{r.by.one}</div>{nexus.me === at.split('/')[0] ? <Place r={r} title={title} /> : <div className="flex" style={{ margin: '8px 0' }}><Far at={r.at.one} of={r.of.one} status={r.status.one} /></div>}<div className="flex" style={{ gap: 5 }}><Who at={at.split('/')[0]} size={16} /><span className="dimmer">{STATUS[r.status.one]}</span></div>{w && <a className="link" href={safe(w.url)} target="_blank" rel="noopener noreferrer">Wikipedia</a>}</div></div></div>
}
function RefCard({ at }: { at: string }) {
  const x = useRay(at, 1), loaded = useLoaded(at), name = String(x.name.one ?? x.title.one ?? at); if (loaded && !x.name.one && !x.title.one) return <Hidden what="Someone or something" />
  return <div className="cardy"><div className="in flex" style={{ alignItems: 'center' }}><Avatar src={picture(x.avatar.one, at + '/avatar')} name={name} size={40} /><div className="grow"><b style={{ color: '#fff' }}>{name}</b><div className="dim cut">{x.about.one ?? at}</div></div></div></div>
}
/** A Space seen from outside: all of it within its boundary, as small as needed. Zooming in on it goes in. */
function Space({ at, v, level, px }: { at: string, v: View, level: number, px: number }) {
  const near = px > 130 && level < 3, p = useRay<Project>(at, near ? 3 : 1), loaded = useLoaded(at)
  const title = titleOf(nexus.graph, at), person = isPlayer(at), draft = p.draft.one === true, size = Math.min(60, Math.max(17, 13 * v.w / Math.max(60, px)))
  if (loaded && !title) return <div className="space" style={{ borderStyle: 'dashed' }}><div className="name dim"><Icon18 /> A Space you can't see into</div></div>
  const icon = person || isBio(at) ? undefined : iconUrl(p.icon.one, at)
  const all = near ? views(nexus.graph, at) : [], field = near ? laid(nexus.graph, at) : undefined, b = boundary(all, field), f = fit(b, v.w, v.h), find = (id: string) => all.find(x => x.id === id)
  return <div className={'space' + (draft ? ' draft' : '') + (isBio(at) ? ' bio' : '')}><div className="name" style={{ fontSize: size }}>{person ? <Avatar src={picture((p as any).avatar.one, at + '/avatar')} name={title || at} size={size * 1.35} /> : icon && near ? <span className="mini" style={{ width: size * 1.35, height: size * 1.35 }}><Logo src={icon}><Icon18 size={size} /></Logo></span> : <Icon18 size={size} />}<span className="cut grow">{title}</span>{!level && !person && !isBio(at) && <Access at={at} word={false} />}</div>{icon && !near && <div className="afar"><Logo src={icon} /></div>}{draft && !level && nexus.may(at) && <div className="suggested"><span className="grow">Suggested from your notes</span><button className="btn main" onClick={() => keep(at)}>Keep</button><button className="btn bad" onClick={() => p.drop()}>Discard</button></div>}{field && <Still laid={field} c={{ x: b.x - f.x / f.s, y: b.y - f.y / f.s, z: f.s }} w={v.w} h={v.h} dense={px / v.w} />}{near && <div className="inside items still" style={{ transform: `translate(${f.x}px, ${f.y}px) scale(${f.s}) translate(${-b.x}px, ${-b.y}px)` }}>{all.map(x => { if (field?.spots.has(x.id)) return null; if (isLine(x)) { const [a, c] = ends(x, find); return <Drawn key={x.id} v={x} a={a} b={c} /> } return <Thing key={x.id} v={x} board={at} level={level + 1} px={x.w * f.s * px / v.w} /> })}</div>}</div>
}
const Icon18 = ({ size = 17 }: { size?: number }) => <span style={{ width: size * 1.06, flex: 'none', display: 'grid' }} className="link"><Icon name="space" /></span>
