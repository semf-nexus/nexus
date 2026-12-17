'use client'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { go, nexus, safe, useHeld, useVersion } from './client.ts'
import { said, who } from '../ray/Access.ts'
import { uuid } from '../ray/Location.ts'
import { fileUrl, type File } from '../nexus/Nexus.ts'
import { tag as clean } from '../nexus/notes.ts'

const P: Record<string, ReactNode> = {
  map: <path d="M8 4a4.500 4.500 0 100 9 4.500 4.500 0 000-9zM17 8a3.200 3.200 0 100 6.400A3.200 3.200 0 0017 8zM12 15.500a2.700 2.700 0 100 5.400 2.700 2.700 0 000-5.400z" />, graph: <path d="M6 6.500L12 12l6-5M12 12v6M4.500 5a1.800 1.800 0 103.600 0 1.800 1.800 0 00-3.600 0zM16.500 6a1.800 1.800 0 103.600 0 1.800 1.800 0 00-3.600 0zM10.200 19.500a1.800 1.800 0 103.600 0 1.800 1.800 0 00-3.600 0z" />, folder: <path d="M3 6a1 1 0 011-1h5l2 3h9a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1z" />,
  select: <path d="M5 3l14 8-6 2-3 6z" />, hand: <path d="M7 12V6a1.5 1.5 0 013 0v5-7a1.5 1.5 0 013 0v7-5.500a1.500 1.500 0 013 0V12V8.500a1.500 1.500 0 013 0V15a6 6 0 01-6 6h-1.500a6 6 0 01-4.700-2.300L4 14.500a1.500 1.500 0 012.300-1.900L7 13.300" />,
  draw: <path d="M4 20l1-5L16 4l4 4L9 19zM13 7l4 4" />, erase: <path d="M9 20l-5-5L14 5l6 6-9 9zM8 11l6 6M9 20h11" />, line: <path d="M5 19L19 5" />, arrow: <path d="M5 19L19 5M10 5h9v9" />,
  rectangle: <rect x="4" y="5" width="16" height="14" rx="1" />, ellipse: <ellipse cx="12" cy="12" rx="9" ry="7" />, diamond: <path d="M12 3l9 9-9 9-9-9z" />, text: <path d="M5 6V4h14v2M12 4v16M9 20h6" />,
  sticky: <path d="M4 4h16v10l-6 6H4zM14 20v-6h6" />, note: <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7" />, frame: <path d="M7 3v18M17 3v18M3 7h18M3 17h18" />, image: <path d="M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5M15 9.500h.01" />,
  embed: <path d="M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01" />, space: <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M9 9h6v6H9z" />, question: <path d="M9 9a3 3 0 115 2c-1 1-2 1.500-2 3M12 18h.01M12 2a10 10 0 100 20 10 10 0 000-20z" />,
  chat: <path d="M9 3L7 21M17 3l-2 18M4 8h17M3 16h17" />, reading: <path d="M12 6c-2-2-5-2-9-2v14c4 0 7 0 9 2 2-2 5-2 9-2V4c-4 0-7 0-9 2zM12 6v14" />, comment: <path d="M4 4h16v12H10l-5 5v-5H4z" />, undo: <path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-2" />, redo: <path d="M15 7l5 5-5 5M20 12H9a5 5 0 000 10h2" />,
  search: <path d="M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5" />, bell: <path d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4" />, globe: <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />, lock: <path d="M6 11h12v9H6zM8 11V8a4 4 0 018 0v3" />, group: <path d="M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4a3.500 3.500 0 010 7M18 14c2.500.5 4 2.500 4 6" />,
  settings: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM9 14.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z" />,
  person: <path d="M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c0-5 4-7 8-7s8 2 8 7" />,
  clip: <path d="M20 11.500l-8.500 8.500a5 5 0 0 1-7-7L13 4.500a3.300 3.300 0 0 1 4.700 4.700l-8.400 8.400a1.600 1.600 0 0 1-2.300-2.300L14.500 8" />, trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />, check: <path d="M4 12.5l5.500 5.500L20 6.500" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />, close: <path d="M5 5l14 14M19 5L5 19" />, plus: <path d="M12 4v16M4 12h16" />, history: <path d="M4 5v5h5M4.500 10A8 8 0 1112 20c-3 0-5.500-1.500-7-4M12 8v4l3 2" />, share: <path d="M9 12l6-5M9 12l6 5M6 9a3 3 0 100 6 3 3 0 000-6zM18 3a3 3 0 100 6 3 3 0 000-6zM18 15a3 3 0 100 6 3 3 0 000-6z" />, open: <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />, import: <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />, ref: <path d="M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1" />,
}
export const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{P[name] ?? P.note}</svg>

/** A link within the platform. */
export function Go({ to, children, ...rest }: { to: string, children: ReactNode, className?: string, title?: string, style?: React.CSSProperties, onMouseEnter?: () => void, onMouseLeave?: () => void, onClick?: () => void }) {
  return <a href={to} {...rest} onClick={(e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); rest.onClick?.(); go(to) }}>{children}</a>
}
export const picture = (x: unknown, at: string) => typeof x === 'string' ? safe(x) : x && typeof x === 'object' && 'file' in x ? `${fileUrl(at)}?${(x as File).file.slice(0, 8)}` : undefined
/** What a project or import looks like from afar. */
export const iconUrl = (x: unknown, at: string) => { const of = (x as any)?.['@']; return typeof of === 'string' ? fileUrl(of) : picture(x, at + '/icon') }
export function Logo({ src, children }: { src?: string, children?: ReactNode }) { const [bad, set] = useState(false); useEffect(() => set(false), [src]); return safe(src) && !bad ? <img className="logo" src={safe(src)} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => set(true)} /> : children }
export function Avatar({ src, name, size = 28 }: { src?: string, name: string, size?: number }) {
  const [bad, set] = useState(false); useEffect(() => set(false), [src])
  const style = { width: size, height: size, fontSize: size * 0.45 }
  return safe(src) && !bad ? <img className="avatar" style={style} src={safe(src)} alt="" referrerPolicy="no-referrer" onError={() => set(true)} draggable={false} /> : <span className="avatar" style={style} aria-hidden>{(name.replace('@', '')[0] ?? '?').toUpperCase()}</span>
}
/** Someone, as far as this page knows them. */
export function Who({ at, size, link = true }: { at: string, size?: number, link?: boolean }) {
  const p = useHeld(at)
  useEffect(() => /^@(?!semf|public|nexus)/.test(at) ? nexus.watch(at, 1) as unknown as () => void : undefined, [at])
  const name = at === '@nexus' ? 'Nexus' : String(p.name.one ?? at), body = <><Avatar src={picture(p.avatar.one, at + '/avatar')} name={name} size={size ?? 20} /> {name}</>
  return link && at !== '@nexus' ? <Go to={'/' + at} className="flex" style={{ display: 'inline-flex', gap: 6 }}>{body}</Go> : <span className="flex" style={{ display: 'inline-flex', gap: 6 }}>{body}</span>
}

/** The one on top is the one Escape closes. */
const dialogs: object[] = []
export function Dialog({ title, close, wide, children }: { title: ReactNode, close: () => void, wide?: boolean, children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null
    if (!box.current?.contains(document.activeElement)) box.current?.querySelector<HTMLElement>('[autofocus], input, textarea, button')?.focus()
    const self = {}; dialogs.push(self)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && dialogs.at(-1) === self) { e.stopPropagation(); close() } }
    addEventListener('keydown', key, true); return () => { setTimeout(() => dialogs.splice(dialogs.indexOf(self), 1)); removeEventListener('keydown', key, true); was?.focus?.() }
  }, [])
  return createPortal(<div className="veil" onPointerDown={e => e.target === e.currentTarget && close()} onWheel={e => e.stopPropagation()}><div className={'dialog' + (wide ? ' wide' : '')} role="dialog" aria-modal ref={box}><div className="flex"><h2 className="grow">{title}</h2><button className="btn bare" aria-label="Close" onClick={close} style={{ marginTop: -14 }}><Icon name="close" /></button></div>{children}</div></div>, document.body)
}
export function Menu({ label, className = 'btn bare', children, title }: { label: ReactNode, className?: string, title?: string, children: ReactNode }) {
  const [open, set] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) set(false) }; addEventListener('pointerdown', off, true); return () => removeEventListener('pointerdown', off, true) }, [open])
  return <div ref={ref} style={{ position: 'relative' }}><button className={className} title={title} aria-label={title} aria-expanded={open} onClick={() => set(!open)}>{label}</button>{open && <div className="pop" style={{ right: 0, top: 'calc(100% + 6px)' }} onClick={() => set(false)}>{children}</div>}</div>
}
/** Text one may change in place. */
export function Edit({ value, set, may, placeholder = '', many, className = '', children }: { value: string, set: (x: string) => void, may: boolean, placeholder?: string, many?: boolean, className?: string, children?: ReactNode }) {
  const [now, edit] = useState<string>()
  if (now === undefined) return <div className={`${className}${may ? ' edit' : ''}`} tabIndex={may ? 0 : undefined} onKeyDown={e => may && e.key === 'Enter' && e.target === e.currentTarget && (e.preventDefault(), edit(value))} onClick={e => may && !(e.target as HTMLElement).closest('a') && edit(value)}>{value ? children ?? value : may ? <span className="dimmer">{placeholder}</span> : null}</div>
  const done = (keep: boolean) => { edit(undefined); if (keep && now.trim() !== value) set(now.trim()) }
  const same = { value: now, placeholder, autoFocus: true, className: 'field', onBlur: () => done(true), onChange: (e: any) => edit(e.target.value), onKeyDown: (e: any) => { if (e.key === 'Escape') done(false); if (e.key === 'Enter' && (!many || e.metaKey || e.ctrlKey)) done(true) } }
  return many ? <textarea rows={Math.min(16, now.split('\n').length + 3)} {...same} /> : <input {...same} />
}

/** Tags one gave, and those suggested (dashed): clicking a suggestion makes it one's own. */
export function Tags({ at, may }: { at: string, may: boolean }) {
  const it = useHeld(at), [text, set] = useState(''), suggested = it.tags.$.entries.where((e: any) => e.who === '@nexus')
  const own = (value: string) => nexus.commit(nexus.graph.remove(at + '/tags', value), nexus.graph.add(at + '/tags', value))
  return <div className="flex wrap" style={{ gap: 5 }}>
    {it.tags.$.entries.distinct.map((e: any) => { const t = String(e.value); return e.who === '@nexus' && may
      ? <span key={e.id} className="tag made"><button style={{ all: 'unset', cursor: 'pointer' }} title="Suggested. Click to keep it" onClick={() => own(t)}>+ {t}</button><button style={{ all: 'unset', cursor: 'pointer' }} aria-label={`Remove ${t}`} onClick={() => it.tags.remove(t)}>×</button></span>
      : <span key={e.id} className="tag"><Go to={`/search?q=${encodeURIComponent('#' + t)}`}>{t}</Go>{may && <button style={{ all: 'unset', cursor: 'pointer' }} aria-label={`Remove ${t}`} onClick={() => it.tags.remove(t)}>×</button>}</span> }).values}
    {may && suggested.count > 1 && <button className="tag" onClick={() => nexus.commit(...suggested.values.flatMap((e: any) => [nexus.graph.remove(at + '/tags', e.value), nexus.graph.add(at + '/tags', e.value)]))}>keep all</button>}
    {may && <span className="tag"><input value={text} placeholder="add a tag" aria-label="Add a tag" onChange={e => set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && clean(text)) { it.tags.add(clean(text)); set('') } }} /></span>}
  </div>
}

/** Who may see something, in one word. */
export function Access({ at, open, word = true }: { at: string, open?: () => void, word?: boolean }) {
  useVersion(at); useVersion('~me')
  const names = (said(nexus.graph, at)?.who ?? []), all = [...names].map(x => who(x)).filter(x => x !== '@none')
  const level = all.includes('@public') ? 'public' : all.some(x => x.startsWith('@semf')) ? 'semf' : 'private'
  const label = level === 'public' ? '@public' : level === 'semf' ? all.find(x => x === '@semf.discord') ?? all.find(x => x.startsWith('@semf')) : all.length ? `@private & ${all.length}` : '@private'
  const body = <><Icon name={level === 'public' ? 'globe' : level === 'semf' ? 'group' : 'lock'} />{word && label}</>
  return open ? <button className={'access ' + level} title={`Who can see this: ${all.join(', ') || 'only you'}`} onClick={e => { e.preventDefault(); e.stopPropagation(); open() }}>{body}</button> : <span className={'access ' + level} style={{ cursor: 'inherit' }}>{body}</span>
}
export const ago = (when: number) => { const s = (Date.now() - when) / 1000; for (const [n, unit] of [[31536000, 'y'], [2592000, 'mo'], [86400, 'd'], [3600, 'h'], [60, 'm']] as const) if (s >= n) return `${Math.floor(s / n)}${unit} ago`; return 'just now' }
export { uuid }
