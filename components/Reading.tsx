'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { commits } from '../ray/Ray.ts'
import { fileUrl, type FileAbout, type Programs, type Reading } from '../nexus/Nexus.ts'
import { FileCover, PdfPage } from './Files.tsx'
import { nexus, ray, safe, travel, upload, useMe, useRay, useRun, useVersion, uuid } from './client.ts'
import { Access, Dialog, Edit, Go, Icon, Who } from './ui.tsx'
import { Share } from './Share.tsx'
import { Markdown } from './Markdown.tsx'

export const STATUS: Record<string, string> = { want: 'Wants to read', reading: 'Reading', read: 'Read', stopped: 'Stopped' }
const part = (at: unknown, of: unknown, status: unknown) => status === 'read' ? 1 : Number(of) > 0 ? Math.min(1, Math.max(0, (Number(at) || 0) / Number(of))) : 0
const far = (at: unknown, of: unknown, status?: unknown) => Number(of) > 0 ? `p. ${status === 'read' ? of : Math.min(Number(of), Number(at) || 0)} of ${of}` : ''
/** How far someone else is. */
export const Far = ({ at, of, status }: { at: unknown, of: unknown, status: unknown }) => <><div className="bar grow"><i style={{ width: part(at, of, status) * 100 + '%' }} /></div><span className="small dim" style={{ whiteSpace: 'nowrap' }}>{far(at, of, status)}</span></>
export const Cover = ({ src, title }: { src?: unknown, title: string }) => safe(src) ? <img className="cover" src={safe(src)} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="cover" aria-hidden>{title[0]}</span>

const bare = (x: unknown) => String(x ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), page = (x: unknown) => { try { const u = new URL(String(x)); return u.hostname.replace(/^(www|m)\./, '') + u.pathname.replace(/\/$/, '') + (/[?&](v|id)=[^&]+/.exec(u.search)?.[0] ?? '') } catch { return '' } }
/** What someone already has on their shelf for this: by its address, or its name and who it is by. The one they got furthest in. */
export function onShelf(who: string, x: { title?: string, by?: string, url?: string }): string | undefined {
  const at = who + '/reading', link = page(x.url), names = new Set([bare(x.title), ...String(x.title ?? '').split(/\s[-–—|·]\s|:\s|\s\(/).map(bare)].filter(Boolean)), by = new Set(bare(x.by).split(' ').filter(w => w.length > 2))
  const all = ray(at).each.where((r: any) => {
    if (!r.title.one) return false
    if (link && (link === page(r.url.one) || link === page(r.wikipedia.one?.url))) return true
    const title = bare(r.title.one), short = bare(String(r.title.one).split(/:\s/)[0]), theirs = bare(r.by.one).split(' ')
    // One word is a name many things have, unless it is by the same person.
    const alike = names.has(title) || names.has(short), same = theirs.some(w => by.has(w)); return alike && (same || (!by.size || !theirs[0]) && title.includes(' '))
  }).values as any[]
  return all.sort((a, b) => part(b.at.one, b.of.one, b.status.one) - part(a.at.one, a.of.one, a.status.one))[0]?.$.at
}
/** How far someone is in something, in words. */
export const where = (at: string) => { const r = ray(at); return far(r.at.one, r.of.one, r.status.one) || (r.status.one && STATUS[r.status.one]) || '' }
/** On a link to something one reads: where one is in it. */
export function Mine({ url, title }: { url: string, title?: string }) {
  const me = useMe(); useRay(me ? me + '/reading' : '', 2); const at = me && onShelf(me, { url, title }), r = useRay(at || '', 1)
  if (!at) return null
  return <div className="mine" onPointerDown={e => e.stopPropagation()}><Place r={r} title={String(r.title.one ?? '')} /></div>
}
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
  const r = useRay<Reading>(at, 1), [share, setShare] = useState(false), w = r.wikipedia.one, title = r.title.one ?? '', read = r.status.one === 'read'
  return <div className="line reads"><Paper at={at} title={title} image={r.image.one || w?.image} own={own} /><div className="grow">
    <div className="flex" style={{ alignItems: 'flex-start' }}><div className="grow"><div>{safe(r.url.one) ? <a className="name" href={safe(r.url.one)} target="_blank" rel="noopener noreferrer">{title}</a> : <span className="name">{title}</span>}</div><div className="dim small">{r.by.one}</div></div>
      {r.file.one ? <><Access at={at + '/file'} word={false} open={own ? () => setShare(true) : undefined} /><a className="act" href={fileUrl(at + '/file') + '?download'} download title="Download" aria-label={`Download ${title}`}><Icon name="import" /></a></> : own && <label className="act" title="Add the paper or book itself: a PDF or an ebook. Only you see it, until you share it" aria-label={`Add the file of ${title}`}><Icon name="clip" /><input type="file" hidden accept=".pdf,.epub,.djvu,.mobi,.azw3,.ps" onChange={e => { const f = e.target.files?.[0]; if (f) void attach(at, f) }} /></label>}
      {own && <><button className={'act' + (read ? ' on' : '')} title={read ? 'Not done after all' : 'Done'} aria-label="Done" aria-pressed={read} onClick={() => r.status.set(read ? 'reading' : 'read')}><Icon name="check" /></button><button className="act bad" title="Remove" aria-label={`Remove ${title}`} onClick={() => confirm(`Remove “${title}” from what you read?`) && r.drop()}><Icon name="trash" /></button></>}</div>
    {own ? <Place r={r} title={title} /> : <div className="flex" style={{ margin: '7px 0' }}><Far at={r.at.one} of={r.of.one} status={r.status.one} /></div>}
    {w && <div className="flex" style={{ gap: 2, margin: '5px 0' }}><a className="tag" href={safe(w.url)} target="_blank" rel="noopener noreferrer" title={w.about}>W {w.title}</a>{own && <button className="act small" title="This isn't the right article" aria-label="This isn't the right article" onClick={() => r.wikipedia.set(null as any)}><Icon name="close" /></button>}</div>}
    <Edit value={r.thoughts.one ?? ''} set={x => x ? r.thoughts.set(x) : r.thoughts.remove()} may={own} many placeholder="What do you think of it?"><div className="small dim"><Markdown text={r.thoughts.one ?? ''} /></div></Edit>
    {others.length > 0 && <div className="small dim flex wrap" style={{ marginTop: 5 }}>Also: {others.slice(0, 8).map(o => <span key={o.reading} className="flex" style={{ gap: 4 }}><Who at={o.who} size={18} /><span className="dimmer">{o.status === 'reading' ? far(o.at, o.of) || 'reading' : STATUS[o.status]?.toLowerCase()}</span></span>)}</div>}{share && <Share at={at + '/file'} close={() => setShare(false)} />}
  </div></div>
}
const attach = async (at: string, f: File) => { try { nexus.commit(nexus.graph.set(at + '/file/.who', '@none')); await upload(at + '/file', f) } catch (e) { nexus.say((e as Error).message) } }
/** What someone reads, as it looks: the page they are on. Pressing it goes there, and from there one can go on through it. */
export function Paper({ at, title, image, own = nexus.me === at.split('/')[0] }: { at: string, title: string, image?: unknown, own?: boolean }) {
  const r = useRay<Reading>(at, 1), f = r.file.one, about = useRay(f ? at + '/file' : '', 1).about.one as FileAbout | undefined, box = useRef<HTMLDivElement>(null), z = useVersion('~zoom'), [wide, setWide] = useState(0), [turned, turn] = useState<number>()
  useLayoutEffect(() => setWide(box.current?.getBoundingClientRect().width ?? 0), [z, !!f, about?.drawn])
  if (!f || !about?.drawn && f.type !== 'application/pdf') return f && about ? <FileCover at={at + '/file'} title={title} image={image} /> : <Cover src={image} title={title} />
  const of = about?.pages || Number(r.of.one) || 1, own_ = Math.min(of, Math.max(1, r.status.one === 'read' ? 1 : Number(r.at.one) || 1)), n = turned ?? own_, large = wide > 240
  const go = (to: number) => { to = Math.min(of, Math.max(1, to)); turn(to); if (own && to > (Number(r.at.one) || 0) && r.status.one !== 'read' && (!r.of.one || Number(r.of.one) === of)) r.at.set(to) }
  return <div ref={box} className="cover paper" style={{ aspectRatio: `${about?.w ?? 612} / ${about?.h ?? 792}` }} onClick={e => { if (!large) { e.stopPropagation(); travel.near?.(box.current!) } }} title={large ? undefined : 'Look at it'} role={large ? undefined : 'button'}>
    <PdfPage at={at + '/file'} n={n} px={wide} about={about} title={title} />
    {large && of > 1 && <div className="turn" onPointerDown={e => e.stopPropagation()}><button disabled={n <= 1} aria-label="The page before" onClick={() => go(n - 1)}>‹</button><span>{n} of {of}</span><button disabled={n >= of} aria-label="The next page" onClick={() => go(n + 1)}>›</button></div>}</div>
}
/** Which page one is on, of how many: slid there. The last page is having read it. */
export function Place({ r, title }: { r: any, title: string }) {
  const of = Number(r.of.one) || 0, read = r.status.one === 'read', at = read ? of : Math.min(of, Number(r.at.one) || 0), [now, set] = useState<number>(), x = now ?? at
  const keep = () => { if (now === undefined) return; set(undefined); if (now === at) return; r.at.set(now); const s = now >= of ? 'read' : 'reading'; if ((r.status.one ?? 'reading') !== s) r.status.set(s) }
  // What was said before anyone knew how many there are, was in percent.
  const pages = (n: number) => { n = Math.round(n); if (!(n > 0) || n === of) return; const at = Number(r.at.one) || 0; if (!of && at) r.at.set(Math.round(Math.min(100, at) / 100 * n)); else if (at > n) r.at.set(n); r.of.set(n) }
  return <div className="flex place"><input type="range" className="slide grow" min={0} max={of || 1} value={x} disabled={!of} title={of ? undefined : 'Say how many pages it has first'} style={{ ['--at' as any]: (of ? x / of * 100 : 0) + '%' }} aria-label={`Where you are in ${title}`} aria-valuetext={`page ${x} of ${of || 'unknown'}`} onChange={e => set(+e.target.value)} onPointerUp={keep} onKeyUp={keep} onBlur={keep} />
    <span className="small dim"><span className="now" style={{ minWidth: `${String(of || 0).length + 3}ch` }}>p. {x}</span> of</span><input key={of} className={'many' + (of ? '' : ' ask')} inputMode="numeric" title="How many pages it has" aria-label="How many pages it has" placeholder="how many?" style={{ width: of ? `${String(of).length + .5}ch` : '9.5ch' }} defaultValue={of || ''} onBlur={e => pages(+e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></div>
}

export function AddReading({ at, close, done }: { at: string, close: () => void, done?: (at: string) => void }) {
  const [text, set] = useState(''), [kind, setKind] = useState<Reading['kind']>('book'), [found, setFound] = useState<Awaited<ReturnType<Programs['work']>>>([]), [busy, setBusy] = useState(false), link = /^https?:\/\//.test(text.trim()), shelf = useRay(at + '/reading', 2), here = text.trim().length > 1 && !link ? shelf.each.where((r: any) => bare(`${r.title.one} ${r.by.one ?? ''}`).includes(bare(text))).first(5).values as any[] : []
  useEffect(() => { if (text.trim().length < 3 || link) return setFound([]); let gone = false; setBusy(true); const t = setTimeout(() => nexus.run('@public', 'work', { text, kind }).then(x => { if (!gone) setFound(x) }, () => {}).finally(() => { if (!gone) setBusy(false) }), kind === 'paper' ? 700 : 500); return () => { gone = true; clearTimeout(t) } }, [text, kind])
  const has = (id: string) => { const p = where(id); nexus.say(`Already on your shelf${p && `: ${p}`}`); done?.(id); close() }
  const add = (x: { title: string, by?: string, url?: string, image?: string, pages?: number }, as = kind) => { const had = onShelf(at, x); if (had) return has(had); const id = `${at}/reading/${uuid().slice(0, 12)}`; nexus.commit(...commits(nexus.graph, id, { title: x.title, by: x.by || undefined, url: x.url || undefined, image: x.image || undefined, of: x.pages || undefined, kind: as, status: 'reading' })); done?.(id); close() }
  const byLink = async () => { setBusy(true); try { const url = text.trim(); if (/arxiv\.org\/|\b10\.\d{4,9}\//i.test(url)) { const [x] = await nexus.run('@public', 'work', { text: url, kind: 'paper' }).catch(() => []); if (x) return add(x, 'paper') } const p = await nexus.run('@public', 'preview', { url: text.trim() }); add({ title: p.title || text, by: p.site, url: text.trim(), image: p.image }) } catch (e) { nexus.say((e as Error).message); setBusy(false) } }
  return <Dialog title="Add what you read" close={close}><div className="seg" style={{ marginBottom: 10 }}>{(['book', 'paper', 'post', 'video'] as const).map(k => <button key={k} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{k}</button>)}</div>
    <input className="field" autoFocus placeholder="A title, an author, or a link" value={text} onChange={e => set(e.target.value)} onKeyDown={e => e.key === 'Enter' && text.trim() && (link ? byLink() : add({ title: text.trim() }))} />
    <div className="table" style={{ marginTop: 10 }}>{here.map(r => <button key={r.$.id} className="line" onClick={() => has(r.$.at)}><Cover src={r.image.one || r.wikipedia.one?.image} title={String(r.title.one)} /><span className="grow"><span className="name">{r.title.one}</span><br /><span className="small link">On your shelf{where(r.$.at) && ` · ${where(r.$.at)}`}</span></span></button>)}{link ? <button className="line" onClick={byLink} disabled={busy}>{busy ? 'Looking at it…' : `Add ${text}`}</button> : <>{found.map((f, i) => <button key={i} className="line" onClick={() => add(f)}><Cover src={f.image} title={f.title || '?'} /><span className="grow"><span className="name">{f.title}</span><br /><span className="dim small">{f.by} {f.about && `· ${f.about}`}</span></span></button>)}{text.trim() && <button className="line" onClick={() => add({ title: text.trim() })}><span className="dim">{busy ? 'Looking… or add' : 'Add'} “{text.trim()}” as it is</span></button>}</>}</div>
    <p className="small dimmer">Its Wikipedia article is linked by itself, if there is one. People who read the same thing are shown together.</p></Dialog>
}

/** Who read what: things by how many read them, and the people against each other. */
export function Everyone() {
  const { value } = useRun('@public', 'readers', {}), me = useMe(), [only, set] = useState<string>(); useVersion('~me')
  const people = new Map<string, { name: string, works: Set<string> }>()
  for (const w of value ?? []) for (const r of w.readers) { const p = people.get(r.who) ?? { name: r.name, works: new Set<string>() }; p.works.add(w.work); people.set(r.who, p) }
  const mine = me ? people.get(me)?.works : undefined, ordered = [...people].sort((a, b) => (b[0] === me ? 1e3 : mine ? b[1].works.intersection(mine).size : 0) - (a[0] === me ? 1e3 : mine ? a[1].works.intersection(mine).size : 0) || b[1].works.size - a[1].works.size).slice(0, 14)
  const shown = (value ?? []).filter(w => !only || w.readers.some(r => r.who === only))
  return <><h1>What everyone reads</h1><p className="dim">{mine ? 'People who share the most with you come first. Choose someone to see only what they read.' : 'Choose someone to see only what they read.'}</p>
    <div className="flex wrap" style={{ margin: '16px 0' }}>{ordered.map(([at, p]) => <button key={at} className={'btn' + (only === at ? ' on' : '')} onClick={() => set(only === at ? undefined : at)}>{p.name} <span className="dimmer">{mine && at !== me ? `${p.works.intersection(mine).size} shared` : p.works.size}</span></button>)}</div>
    {value && !value.length && <div className="none">Nobody shares what they read with you yet.{me && <> <Go className="link" to={`/${me}/reading`}>Add yours</Go></>}</div>}
    <div className="table">{shown.map(w => <div key={w.work} className="line" style={{ alignItems: 'flex-start' }}><Cover src={w.image} title={w.title} /><div className="grow"><div><span className="name">{w.title}</span> <span className="dim small">{w.by}</span> {safe(w.wikipedia) && <a className="tag" href={safe(w.wikipedia)} target="_blank" rel="noopener noreferrer">Wikipedia</a>}</div>
      {w.readers.map(r => <div key={r.reading} style={{ marginTop: 8 }}><div className="flex"><span style={{ width: 170 }} className="cut"><Who at={r.who} /></span><Far at={r.at} of={r.of} status={r.status} />{!r.of && <span className="small dimmer">{STATUS[r.status]}</span>}</div>{r.thoughts && <div className="small dim" style={{ margin: '3px 0 0 26px' }}>{r.thoughts}</div>}</div>)}</div></div>)}</div></>
}
