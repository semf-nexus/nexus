'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { commits } from '../ray/Ray.ts'
import { fileUrl, type FileAbout, type Programs, type Reading } from '../nexus/Nexus.ts'
import { FileCover, Leaves, PdfPage } from './Files.tsx'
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
  const it = useRay(at + '/reading', 2), own = useMe() === at, [share, setShare] = useState(false), { value: shared } = useRun(at, 'readers', {}, [it.each.count])
  const all = it.each.where((r: any) => r.title.one).by((r: any) => -(r.title.$.entries.one?.when ?? 0))
  return <>{own && <div className="flex" style={{ marginBottom: 14 }}><button className="btn main" onClick={() => travel.read?.()}><Icon name="plus" /> Add what you read</button><span className="right"><Access at={at + '/reading'} open={() => setShare(true)} /></span></div>}
    {all.none && <div className="none">{own ? 'What are you reading?' : 'Nothing you can see.'}</div>}
    {['reading', 'read', 'want', 'stopped'].map(s => { const some = all.where((r: any) => (r.status.one ?? 'reading') === s); return some.count > 0 && <section key={s}><h2>{STATUS[s]} <span className="dimmer">{some.count}</span></h2><div className="table">{some.map((r: any) => <Row key={r.$.id} at={r.$.at} own={own} others={shared?.find(w => w.readers.some(x => x.reading === r.$.at))?.readers.filter(x => x.who !== at) ?? []} />).values}</div></section> })}
    {share && <Share at={at + '/reading'} close={() => setShare(false)} />}</>
}
type Readers = Awaited<ReturnType<Programs['readers']>>[number]['readers']
function Row({ at, own, others }: { at: string, own: boolean, others: Readers }) {
  const r = useRay<Reading>(at, 1), [share, setShare] = useState(false), w = r.wikipedia.one, title = r.title.one ?? '', read = r.status.one === 'read'
  return <div className="line reads" data-row={at}><Paper at={at} title={title} image={r.image.one || w?.image} own={own} /><div className="grow">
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
  const r = useRay<Reading>(at, 1), f = r.file.one, about = useRay(f ? at + '/file' : '', 1).about.one as FileAbout | undefined, box = useRef<HTMLDivElement>(null), z = useVersion('~zoom'), [wide, setWide] = useState(0), seen = useRef<number>(undefined), soon = useRef<ReturnType<typeof setTimeout>>(undefined)
  useLayoutEffect(() => setWide(box.current?.getBoundingClientRect().width ?? 0), [z, !!f, about?.drawn])
  if (!f || !about?.drawn && f.type !== 'application/pdf') return f && about ? <FileCover at={at + '/file'} title={title} image={image} /> : <Cover src={image} title={title} />
  const of = about?.pages || Number(r.of.one) || 1, own_ = Math.min(of, Math.max(1, r.status.one === 'read' ? 1 : Number(r.at.one) || 1)), n = seen.current ?? own_, large = wide > 240
  // Where one stops for a moment is where one is.
  const go = (to: number) => { seen.current = to; clearTimeout(soon.current); soon.current = setTimeout(() => { if (own && to > (Number(r.at.one) || 0) && r.status.one !== 'read' && (!r.of.one || Number(r.of.one) === of)) r.at.set(to) }, 1200) }
  return <div ref={box} className="cover paper" style={{ aspectRatio: `${about?.w ?? 612} / ${about?.h ?? 792}` }} onClick={e => { if (!large) { e.stopPropagation(); travel.near?.(box.current!) } }} title={large ? undefined : 'Look at it'} role={large ? undefined : 'button'}>
    {large && about ? <Leaves at={at + '/file'} about={{ ...about, pages: of }} title={title} px={wide} start={n} on={go} free /> : <PdfPage at={at + '/file'} n={n} px={wide} about={about} title={title} />}</div>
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
  const [text, set] = useState(''), [list, setList] = useState(false), [kind, setKind] = useState<Reading['kind']>('book'), [found, setFound] = useState<Awaited<ReturnType<Programs['work']>>>([]), [busy, setBusy] = useState(false), link = /^https?:\/\//.test(text.trim()), shelf = useRay(at + '/reading', 2), here = text.trim().length > 1 && !link ? shelf.each.where((r: any) => bare(`${r.title.one} ${r.by.one ?? ''}`).includes(bare(text))).first(5).values as any[] : []
  useEffect(() => { if (text.trim().length < 3 || link) return setFound([]); let gone = false; setBusy(true); const t = setTimeout(() => nexus.run('@public', 'work', { text, kind }).then(x => { if (!gone) setFound(x) }, () => {}).finally(() => { if (!gone) setBusy(false) }), kind === 'paper' ? 700 : 500); return () => { gone = true; clearTimeout(t) } }, [text, kind])
  const has = (id: string) => { const p = where(id); nexus.say(`Already on your shelf${p && `: ${p}`}`); done?.(id); close() }
  const add = (x: { title: string, by?: string, url?: string, image?: string, pages?: number }, as = kind) => { const had = onShelf(at, x); if (had) return has(had); const id = `${at}/reading/${uuid().slice(0, 12)}`; nexus.commit(...commits(nexus.graph, id, { title: x.title, by: x.by || undefined, url: x.url || undefined, image: x.image || undefined, of: x.pages || undefined, kind: as, status: 'reading' })); done?.(id); close() }
  const byLink = async () => { setBusy(true); try { const url = text.trim(); if (/arxiv\.org\/|\b10\.\d{4,9}\//i.test(url)) { const [x] = await nexus.run('@public', 'work', { text: url, kind: 'paper' }).catch(() => []); if (x) return add(x, 'paper') } const p = await nexus.run('@public', 'preview', { url: text.trim() }); add({ title: p.title || text, by: p.site, url: text.trim(), image: p.image }) } catch (e) { nexus.say((e as Error).message); setBusy(false) } }
  if (list) return <ReadList at={at} close={close} first={text} as={kind} />
  return <Dialog title="Add what you read" close={close}><div className="flex" style={{ marginBottom: 10 }}><span className="small dim grow">One thing, or many at once:</span><button className="btn" onClick={() => setList(true)}><Icon name="note" />Paste a list</button></div><div className="seg" style={{ marginBottom: 10 }}>{(['book', 'paper', 'post', 'video'] as const).map(k => <button key={k} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{k}</button>)}</div>
    <input className="field" autoFocus placeholder="A title, an author, or a link" value={text} onChange={e => set(e.target.value)} onPaste={e => { const x = e.clipboardData.getData('text/plain'); if (x.trim().split('\n').filter(y => y.trim()).length > 2) { e.preventDefault(); set(x); setList(true) } }} onKeyDown={e => e.key === 'Enter' && text.trim() && (link ? byLink() : add({ title: text.trim() }))} />
    <div className="table" style={{ marginTop: 10 }}>{here.map(r => <button key={r.$.id} className="line" onClick={() => has(r.$.at)}><Cover src={r.image.one || r.wikipedia.one?.image} title={String(r.title.one)} /><span className="grow"><span className="name">{r.title.one}</span><br /><span className="small link">On your shelf{where(r.$.at) && ` · ${where(r.$.at)}`}</span></span></button>)}{link ? <button className="line" onClick={byLink} disabled={busy}>{busy ? 'Looking at it…' : `Add ${text}`}</button> : <>{found.map((f, i) => <button key={i} className="line" onClick={() => add(f)}><Cover src={f.image} title={f.title || '?'} /><span className="grow"><span className="name">{f.title}</span><br /><span className="dim small">{f.by} {f.about && `· ${f.about}`}</span></span></button>)}{text.trim() && <button className="line" onClick={() => add({ title: text.trim() })}><span className="dim">{busy ? 'Looking… or add' : 'Add'} “{text.trim()}” as it is</span></button>}</>}</div>
    <p className="small dimmer">Its Wikipedia article is linked by itself, if there is one. People who read the same thing are shown together.</p></Dialog>
}

type Hit = Awaited<ReturnType<Programs['books']>>[number]
type Line = { id: number, text: string, hit?: Hit, error?: string, /** Which of what was found is meant, by address. */ on: string[], edit?: boolean, /** Written otherwise here: it stays in sight whatever comes of it. */ changed?: boolean }
/** What was pasted, a thing on each line. A table (as Goodreads and others give it) is its titles and who they are by. */
export function linesOf(source: string): string[] {
  // References as programs keep them.
  if (/^\s*@\w+\s*\{/m.test(source)) { const field = (x: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:\\{((?:[^{}]|\\{[^{}]*\\})*)\\}|"([^"]*)")`, 'i').exec(x)?.slice(1).find(y => y !== undefined)?.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim(); const all = source.split(/^\s*@(?=\w+\s*\{)/m).map(x => [field(x, '(?<!book)title'), (field(x, 'author') ?? '').split(/ and /)[0], field(x, 'doi')]).filter(x => x[0]); if (all.length) return all.map(([title, by, doi]) => [title, by, doi && `doi:${doi}`].filter(Boolean).join(' - ')).slice(0, 1000) }
  const rows = source.replaceAll('\r\n', '\n').split('\n'), head = rows.findIndex(x => x.trim()), by = rows[head]?.includes('\t') ? '\t' : ','
  const cells = (row: string) => { const out: string[] = []; let x = '', quoted = false; for (let i = 0; i < row.length; i++) { const c = row[i]; if (c === '"') { if (quoted && row[i + 1] === '"') { x += c; i++ } else quoted = !quoted } else if (c === by && !quoted) { out.push(x); x = '' } else x += c } return [...out, x].map(c => c.trim()) }
  const names = cells(rows[head] ?? '').map(x => x.toLowerCase()), title = names.indexOf('title'), author = names.findIndex(x => /^authors?$/.test(x)), shelf = names.indexOf('exclusive shelf')
  const all = title >= 0 && author >= 0 ? rows.slice(head + 1).map(cells).filter(x => x[title] && (shelf < 0 || x[shelf] === 'read')).map(x => `${x[title].replace(/\s*\([^()]*#[^()]*\)$/, '')} - ${x[author]}`) : rows
  return all.map(x => x.trim()).filter(x => /[\p{L}\p{N}]/u.test(x)).slice(0, 1000)
}
/** Many at once: every line as it was written, and next to it what it was taken for. */
const MANY = { book: ['book', 'books'], paper: ['paper', 'papers'], post: ['post', 'posts'], video: ['video', 'videos'] } as const
const SAMPLE = { book: 'One book on each line, however you wrote it down:\n\nGödel, Escher, Bach - Hofstadter\n1984 (orwell) 5/5\nThe Order of Time, read in march', paper: 'One paper on each line: a title, a reference, a DOI or an arXiv number. BibTeX works as well.\n\nAttention is all you need\nShannon 1948, A mathematical theory of communication\narXiv:2203.02155', post: 'One link on each line. What is written next to it can stay.\n\nhttps://…', video: 'One link on each line. What is written next to it can stay.\n\nhttps://…' }
function ReadList({ at, close, first, as }: { at: string, close: () => void, first: string, as: Reading['kind'] }) {
  const [text, set] = useState(first), [what, setWhat] = useState(as), [lines, setLines] = useState<Line[]>(), [status, setStatus] = useState<'read' | 'want'>('read'), [only, setOnly] = useState<'found' | 'unsure' | 'none'>(), [guessing, setGuessing] = useState(false), going = useRef(0), model = !!useRun('@public', 'audience', {}).value?.model.chat
  useRay(at + '/reading', 2); useEffect(() => () => { going.current++ }, [])
  const put = (id: number, x: Partial<Line>) => setLines(all => all?.map(l => l.id === id ? { ...l, ...x } : l)), picked = (hit: Hit) => hit.state === 'found' ? hit.books.map(b => b.url) : []
  // Only what was said of the line as it is now: it can have been written otherwise since.
  const said = (l: { id: number, text: string }, run: number, x: Partial<Line>) => { if (run === going.current) setLines(all => all?.map(y => y.id === l.id && y.text === l.text ? { ...y, ...x } : y)) }
  const look = async (l: { id: number, text: string }, run: number) => { try { const [hit] = await nexus.run('@public', 'books', { lines: [l.text], kind: what }); said(l, run, { hit, on: picked(hit), error: undefined }); return hit } catch (e) { said(l, run, { error: (e as Error).message }) } }
  const guess = async (some: { id: number, text: string }[], run: number) => { const got = await nexus.run('@public', 'books', { lines: some.map(l => l.text), kind: what, guess: true }).catch(() => []); got.forEach((hit, j) => { if (hit.state !== 'none') said(some[j], run, { hit, on: picked(hit) }) }) }
  /** A line written otherwise is looked up again, all the way. */
  const again = async (l: Line, text: string) => { const now = { id: l.id, text }, run = going.current; put(l.id, { text, edit: false, changed: true, hit: undefined, error: undefined, on: [] }); const hit = await look(now, run); if (model && hit && hit.state !== 'found') await guess([now], run) }
  const start = async () => {
    const run = ++going.current, all = linesOf(text).map((text, id): Line => ({ id, text, on: [] })), next = [...all], left: Line[] = []; setLines(all); setOnly(undefined)
    await Promise.all(Array.from({ length: 6 }, async () => { for (let l; run === going.current && (l = next.shift());) { const hit = await look(l, run); if (hit && hit.state !== 'found') left.push(l) } }))
    if (!model || run !== going.current) return
    // What is only described, a model may know.
    setGuessing(true); for (let i = 0; i < left.length && run === going.current; i += 20) await guess(left.slice(i, i + 20), run); setGuessing(false)
  }
  // Each book once: it counts where it is said first.
  const taken = new Map<string, number>(), name = (b: Hit['books'][number]) => bare(b.title.split(/:\s/)[0]) + '/' + bare(b.by[0]).split(' ').at(-1)
  for (const l of lines ?? []) for (const b of l.hit?.books ?? []) if (l.on.includes(b.url) && !taken.has(b.url) && !taken.has(name(b))) { taken.set(b.url, l.id); taken.set(name(b), l.id) }
  const had = (b: Hit['books'][number]) => onShelf(at, { title: b.title, by: b.by.join(', '), url: b.url }), twice = (l: Line, b: Hit['books'][number]) => { const id = taken.get(b.url) ?? taken.get(name(b)); return id !== undefined && id !== l.id ? id : undefined }
  const chosen = (lines ?? []).flatMap(l => (l.hit?.books ?? []).filter(b => l.on.includes(b.url) && twice(l, b) === undefined && !had(b))), looked = (lines ?? []).filter(l => l.hit || l.error).length, busy = !!lines && looked < lines.length
  const kind = (l: Line) => l.on.length || l.hit?.state === 'found' ? 'found' : l.hit?.state ?? (l.error ? 'none' : undefined), count = (k: string) => (lines ?? []).filter(l => kind(l) === k).length
  const many = chosen.length === 1 ? 'one ' + MANY[what][0] : `${chosen.length} ${MANY[what][1]}`
  const add = () => {
    nexus.commit(...chosen.flatMap(b => commits(nexus.graph, `${at}/reading/${uuid().slice(0, 12)}`, { title: b.title, by: b.by.slice(0, 3).join(', ') || undefined, url: b.url, image: b.image || undefined, of: b.pages, at: status === 'read' ? b.pages : undefined, kind: b.kind ?? what, status })))
    nexus.say(`${many[0].toUpperCase() + many.slice(1)} added to your shelf`); close()
  }
  if (!lines) return <Dialog title="Paste a list" wide close={close}><div className="seg" style={{ marginBottom: 10 }}>{(['book', 'paper', 'post', 'video'] as const).map(k => <button key={k} className={k === what ? 'on' : ''} onClick={() => setWhat(k)}>{MANY[k][1]}</button>)}</div><textarea className="editor lists" autoFocus placeholder={SAMPLE[what]} value={text} onChange={e => set(e.target.value)} />
    <div className="flex" style={{ marginTop: 12 }}><span className="small dimmer grow">{what === 'book' ? 'Numbers, dates, ratings and remarks can stay. A Goodreads export works as well.' : what === 'paper' ? 'Looked up at Crossref, OpenAlex and arXiv.' : ''}</span><button className="btn main" disabled={!linesOf(text).length} onClick={() => void start()}>Look them up</button></div></Dialog>
  const Mark = ({ l }: { l: Line }) => { const out = [], x = l.text; let i = 0; for (const [a, b] of l.hit?.state === 'none' ? [] : l.hit?.words ?? []) { if (a > i) out.push(x.slice(i, a)); out.push(<mark key={a}>{x.slice(a, b)}</mark>); i = b } out.push(x.slice(i)); return <>{out}</> }
  return <Dialog title="Paste a list" wide close={close}><div className="found-bar"><div className="bar"><i style={{ width: looked / lines.length * 100 + '%' }} /></div>
      <div className="flex wrap">{([['found', 'found'], ['unsure', 'to choose'], ['none', `not a ${MANY[what][0]} I know`]] as const).map(([k, say]) => <button key={k} className={`chip ${k}${only === k ? ' on' : ''}`} aria-pressed={only === k} onClick={() => setOnly(only === k ? undefined : k)}><i />{count(k)} {say}</button>)}<span className="small dimmer grow" role="status">{busy ? `Looking, ${looked} of ${lines.length}` : guessing ? 'Thinking about the rest' : ''}</span><button className="btn bare" onClick={() => { going.current++; setGuessing(false); setLines(undefined) }}>Change the list</button></div></div>
    <div className="lined">{lines.filter(l => !only || l.changed || l.edit || kind(l) === only).map(l => { const k = kind(l); return <div key={l.id} className={`row ${k ?? 'busy'}`}>
      <div className="said">{l.edit ? <input className="field" autoFocus defaultValue={l.text} aria-label="Write it otherwise" onKeyDown={e => { const x = e.currentTarget.value.trim(); if (e.key === 'Enter' && x) void again(l, x); if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = l.text; put(l.id, { edit: false }) } }} onBlur={e => { const x = e.target.value.trim(); if (x && x !== l.text) void again(l, x); else put(l.id, { edit: false }) }} /> : <button title="Write it otherwise and look again" onClick={() => put(l.id, { edit: true })}><Mark l={l} /></button>}</div>
      <span className="sign" aria-label={k === 'found' ? 'Found' : k === 'unsure' ? 'Choose' : k ? 'Nothing found' : 'Looking'}>{k === 'found' ? '✓' : k === 'unsure' ? '?' : k ? '–' : '…'}</span>
      <div className="got">{l.hit?.state !== 'none' && l.hit?.books.map(b => { const there = had(b), other = twice(l, b), on = l.on.includes(b.url) && !there && other === undefined; return <button key={b.url} role="checkbox" aria-checked={on} disabled={!!there || l.on.includes(b.url) && other !== undefined} className={'book' + (on ? ' on' : '')} onClick={() => put(l.id, { on: l.on.includes(b.url) ? l.on.filter(x => x !== b.url) : l.hit!.state === 'unsure' ? [b.url] : [...l.on, b.url] })}>
        <span className="tick" aria-hidden>{on ? '✓' : ''}</span><Cover src={b.image.replace('-M.jpg', '-S.jpg')} title={b.title} /><span className="grow"><b>{b.title}</b><span className="small dim">{[b.by.slice(0, 2).join(', ') + (b.by.length > 2 ? ' and others' : ''), b.venue, b.year].filter(Boolean).join(' · ')}</span>{there ? <span className="small link">Already on your shelf</span> : l.on.includes(b.url) && other !== undefined ? <span className="small link">The same as “{(lines.find(x => x.id === other)?.text ?? '').slice(0, 40)}”</span> : null}</span></button> })}
        {k === 'none' && <span className="small dimmer">{l.error ?? ((what === 'post' || what === 'video') && !/https?:/.test(l.text) ? 'Left out: it needs a link.' : 'Left out. Press the line to write it otherwise.')}</span>}{!k && l.changed && <span className="small dimmer">Looking again…</span>}</div></div> })}</div>
    <div className="flex found-end"><div className="seg">{(['read', 'want'] as const).map(x => <button key={x} className={status === x ? 'on' : ''} onClick={() => setStatus(x)}>{x === 'read' ? 'I read these' : 'I want to read these'}</button>)}</div><button className="btn main right" disabled={!chosen.length} onClick={add}>Add {many}</button></div></Dialog>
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
    <div className="table">{shown.map(w => <div key={w.readers[0]?.reading ?? w.work} className="line" style={{ alignItems: 'flex-start' }}><Cover src={w.image} title={w.title} /><div className="grow"><div><span className="name">{w.title}</span> <span className="dim small">{w.by}</span> {safe(w.wikipedia) && <a className="tag" href={safe(w.wikipedia)} target="_blank" rel="noopener noreferrer">Wikipedia</a>}</div>
      {w.readers.map(r => <div key={r.reading} style={{ marginTop: 8 }}><div className="flex"><span style={{ width: 170 }} className="cut"><Who at={r.who} /></span><Far at={r.at} of={r.of} status={r.status} />{!r.of && <span className="small dimmer">{STATUS[r.status]}</span>}</div>{r.thoughts && <div className="small dim" style={{ margin: '3px 0 0 26px' }}>{r.thoughts}</div>}</div>)}</div></div>)}</div></>
}
