'use client'
import { useEffect, useState } from 'react'
import { commits } from '../ray/Ray.ts'
import type { Programs, Reading } from '../nexus/Nexus.ts'
import { nexus, safe, useMe, useRay, useRun, useVersion, uuid } from './client.ts'
import { Access, Dialog, Edit, Go, Icon, Who } from './ui.tsx'
import { Share } from './Share.tsx'
import { Markdown } from './Markdown.tsx'

export const STATUS: Record<string, string> = { want: 'Wants to read', reading: 'Reading', read: 'Read', stopped: 'Stopped' }
const part = (at: unknown, of: unknown, status: unknown) => status === 'read' ? 1 : Number(of) > 0 ? Math.min(1, Math.max(0, Number(at) / Number(of))) : Math.min(1, Math.max(0, Number(at) / 100)) || 0
const far = (at: unknown, of: unknown) => Number(at) > 0 ? Number(of) > 0 ? `p. ${at} of ${of}` : `${at}%` : ''
export const Cover = ({ src, title }: { src?: unknown, title: string }) => safe(src) ? <img className="cover" src={safe(src)} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="cover" aria-hidden>{title[0]}</span>

export function Shelf({ at }: { at: string }) {
  const it = useRay(at + '/reading', 2), own = useMe() === at, [add, setAdd] = useState(false), [share, setShare] = useState(false), { value: shared } = useRun(at, 'readers', {}, [it.each.count])
  const all = it.each.where((r: any) => r.title.one).by((r: any) => -(r.title.$.entries.one?.when ?? 0))
  return <>{own && <div className="flex" style={{ marginBottom: 14 }}><button className="btn main" onClick={() => setAdd(true)}><Icon name="plus" /> Add what you read</button><span className="right"><Access at={at + '/reading'} open={() => setShare(true)} /></span></div>}
    {all.none && <div className="none">{own ? 'What are you reading?' : 'Nothing you can see.'}</div>}
    {['reading', 'read', 'want', 'stopped'].map(s => { const some = all.where((r: any) => (r.status.one ?? 'reading') === s); return some.count > 0 && <section key={s}><h2>{STATUS[s]} <span className="dimmer">{some.count}</span></h2><div className="table">{some.map((r: any) => <Row key={r.$.id} at={r.$.at} own={own} others={shared?.find(w => w.readers.some(x => x.reading === r.$.at))?.readers.filter(x => x.who !== at) ?? []} />).values}</div></section> })}
    {add && <AddReading at={at} close={() => setAdd(false)} />}{share && <Share at={at + '/reading'} close={() => setShare(false)} />}</>
}
type Readers = Awaited<ReturnType<Programs['readers']>>[number]['readers']
function Row({ at, own, others }: { at: string, own: boolean, others: Readers }) {
  const r = useRay<Reading>(at, 1), [open, set] = useState(false), w = r.wikipedia.one, title = r.title.one ?? ''
  return <div className="line" style={{ alignItems: 'flex-start' }}><Cover src={r.image.one || w?.image} title={title} /><div className="grow">
    <div className="flex wrap" style={{ gap: 8 }}>{safe(r.url.one) ? <a className="name" href={safe(r.url.one)} target="_blank" rel="noopener noreferrer">{title}</a> : <span className="name">{title}</span>}<span className="dim small">{r.by.one}</span>{w && <a className="tag" href={safe(w.url)} target="_blank" rel="noopener noreferrer" title={w.about}>W {w.title}</a>}{w && own && <button className="tag" title="This isn't the right article" onClick={() => r.wikipedia.set(null as any)}>×</button>}</div>
    <div className="flex" style={{ margin: '7px 0' }}><div className="bar grow" style={{ maxWidth: 240 }}><i style={{ width: part(r.at.one, r.of.one, r.status.one) * 100 + '%' }} /></div><span className="small dim">{r.status.one === 'read' ? 'finished' : far(r.at.one, r.of.one)}</span>{own && <button className="btn bare" onClick={() => set(!open)}>{open ? 'Done' : 'Update'}</button>}</div>
    {open && own && <div className="flex wrap" style={{ marginBottom: 10 }}><select className="field" aria-label="How it is going" style={{ width: 'auto' }} value={r.status.one ?? 'reading'} onChange={e => r.status.set(e.target.value as any)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <Num label={r.of.one ? 'page' : 'percent'} value={r.at.one} set={x => { r.at.set(x); if (r.of.one && x >= r.of.one) r.status.set('read') }} /><Num label="of pages" value={r.of.one} set={x => r.of.set(x)} /><button className="btn bad right" onClick={() => r.drop()}>Remove</button></div>}
    <Edit value={r.thoughts.one ?? ''} set={x => x ? r.thoughts.set(x) : r.thoughts.remove()} may={own} many placeholder={open ? 'What do you think of it?' : ''}><div className="small dim"><Markdown text={r.thoughts.one ?? ''} /></div></Edit>
    {others.length > 0 && <div className="small dim flex wrap" style={{ marginTop: 5 }}>Also: {others.slice(0, 8).map(o => <span key={o.reading} className="flex" style={{ gap: 4 }}><Who at={o.who} size={18} /><span className="dimmer">{o.status === 'reading' ? far(o.at, o.of) || 'reading' : STATUS[o.status]?.toLowerCase()}</span></span>)}</div>}
  </div></div>
}
const Num = ({ label, value, set }: { label: string, value?: number, set: (x: number) => void }) => <label className="flex small dim" style={{ gap: 5 }}>{label}<input key={value} type="number" min={0} className="field" style={{ width: 86 }} defaultValue={value} onBlur={e => { const x = +e.target.value; if (e.target.value && x >= 0 && x !== value) set(x) }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></label>

export function AddReading({ at, close, done }: { at: string, close: () => void, done?: (at: string) => void }) {
  const [text, set] = useState(''), [kind, setKind] = useState<Reading['kind']>('book'), [found, setFound] = useState<Awaited<ReturnType<Programs['work']>>>([]), [busy, setBusy] = useState(false), link = /^https?:\/\//.test(text.trim())
  useEffect(() => { if (text.trim().length < 3 || link) return setFound([]); setBusy(true); const t = setTimeout(() => nexus.run('@public', 'work', { text, kind }).then(setFound, () => {}).finally(() => setBusy(false)), 500); return () => clearTimeout(t) }, [text, kind])
  const add = (x: { title: string, by?: string, url?: string, image?: string }) => { const id = `${at}/reading/${uuid().slice(0, 12)}`; nexus.commit(...commits(nexus.graph, id, { title: x.title, by: x.by || undefined, url: x.url || undefined, image: x.image || undefined, kind, status: 'reading' })); done?.(id); close() }
  const byLink = async () => { setBusy(true); try { const p = await nexus.run('@public', 'preview', { url: text.trim() }); add({ title: p.title || text, by: p.site, url: text.trim(), image: p.image }) } catch (e) { nexus.say((e as Error).message); setBusy(false) } }
  return <Dialog title="Add what you read" close={close}><div className="seg" style={{ marginBottom: 10 }}>{(['book', 'paper', 'post', 'video'] as const).map(k => <button key={k} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{k}</button>)}</div>
    <input className="field" autoFocus placeholder="A title, an author, or a link" value={text} onChange={e => set(e.target.value)} onKeyDown={e => e.key === 'Enter' && text.trim() && (link ? byLink() : add({ title: text.trim() }))} />
    <div className="table" style={{ marginTop: 10 }}>{link ? <button className="line" onClick={byLink} disabled={busy}>{busy ? 'Looking at it…' : `Add ${text}`}</button> : <>{found.map((f, i) => <button key={i} className="line" onClick={() => add(f)}><Cover src={f.image} title={f.title || '?'} /><span className="grow"><span className="name">{f.title}</span><br /><span className="dim small">{f.by} {f.about && `· ${f.about}`}</span></span></button>)}{text.trim() && <button className="line" onClick={() => add({ title: text.trim() })}><span className="dim">{busy ? 'Looking… or add' : 'Add'} “{text.trim()}” as it is</span></button>}</>}</div>
    <p className="small dimmer">Its Wikipedia article is linked by itself, if there is one. People who read the same thing are shown together.</p></Dialog>
}

/** Who read what: things by how many read them, and the people against each other. */
export function ReadingPage() {
  const { value } = useRun('@public', 'readers', {}), me = useMe(), [only, set] = useState<string>(); useVersion('~me')
  const people = new Map<string, { name: string, works: Set<string> }>()
  for (const w of value ?? []) for (const r of w.readers) { const p = people.get(r.who) ?? { name: r.name, works: new Set<string>() }; p.works.add(w.work); people.set(r.who, p) }
  const mine = me ? people.get(me)?.works : undefined, ordered = [...people].sort((a, b) => (b[0] === me ? 1e3 : mine ? b[1].works.intersection(mine).size : 0) - (a[0] === me ? 1e3 : mine ? a[1].works.intersection(mine).size : 0) || b[1].works.size - a[1].works.size).slice(0, 14)
  const shown = (value ?? []).filter(w => !only || w.readers.some(r => r.who === only))
  return <div className="page"><h1>What everyone reads</h1><p className="dim">{mine ? 'People who share the most with you come first. Choose someone to see only what they read.' : 'Choose someone to see only what they read.'}</p>
    <div className="flex wrap" style={{ margin: '16px 0' }}>{ordered.map(([at, p]) => <button key={at} className={'btn' + (only === at ? ' on' : '')} onClick={() => set(only === at ? undefined : at)}>{p.name} <span className="dimmer">{mine && at !== me ? `${p.works.intersection(mine).size} shared` : p.works.size}</span></button>)}</div>
    {value && !value.length && <div className="none">Nobody shares what they read with you yet.{me && <> <Go className="link" to={`/${me}/reading`}>Add yours</Go></>}</div>}
    <div className="table">{shown.map(w => <div key={w.work} className="line" style={{ alignItems: 'flex-start' }}><Cover src={w.image} title={w.title} /><div className="grow"><div><span className="name">{w.title}</span> <span className="dim small">{w.by}</span> {safe(w.wikipedia) && <a className="tag" href={safe(w.wikipedia)} target="_blank" rel="noopener noreferrer">Wikipedia</a>}</div>
      {w.readers.map(r => <div key={r.reading} style={{ marginTop: 8 }}><div className="flex"><span style={{ width: 170 }} className="cut"><Who at={r.who} /></span><div className="bar" style={{ width: 130 }}><i style={{ width: part(r.at, r.of, r.status) * 100 + '%' }} /></div><span className="small dimmer">{STATUS[r.status]} {r.status === 'reading' && far(r.at, r.of)}</span></div>{r.thoughts && <div className="small dim" style={{ margin: '3px 0 0 26px' }}>{r.thoughts}</div>}</div>)}</div></div>)}</div></div>
}
