'use client'
// A file, shown as what it is: pages of a PDF, an ebook to read, sound and video that play, the words of a document, and
// for whatever else its name. Any of them can be downloaded as it is.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { fileUrl, type File, type FileAbout } from '../nexus/Nexus.ts'
import { bytes, ending, epub, isEpub, typeOf, type Book } from '../nexus/files.ts'
import { useLoaded, useRay } from './client.ts'
import { Markdown } from './Markdown.tsx'
import { Icon } from './ui.tsx'

const STEPS = [200, 480, 1000, 2000, 3200]
/** Whether the browser itself can show a PDF within a page. On a phone none can: at most its first page. */
const viewer = () => typeof navigator !== 'undefined' && (navigator as any).pdfViewerEnabled && !matchMedia('(pointer: coarse)').matches
/** One page. Its picture is as large as it is looked at; where the server can't make those the browser shows it. */
export function PdfPage({ at, n, px, about, title }: { at: string, n: number, px: number, about?: FileAbout, title: string }) {
  const dense = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, want = STEPS.find(s => s >= px * Math.min(2, dense) * 0.9) ?? 3200, url = fileUrl(at), of = about?.of.slice(0, 8), src = (w: number) => `${url}?page=${n}&w=${w}&${of}`, [had, setHad] = useState('')
  // A sharper one takes the place of what is there once it is here.
  useEffect(() => { if (!about?.drawn) return; const i = new Image(), to = src(want); let on = true; i.onload = () => { if (on) setHad(to) }; i.src = to; return () => { on = false } }, [want, n, of, about?.drawn])
  if (about?.drawn) return <img src={had && had.includes(`page=${n}&`) ? had : src(want < 480 ? want : 480)} alt={`${title}, page ${n}`} draggable={false} style={{ width: '100%', aspectRatio: `${about.w ?? 612} / ${about.h ?? 792}`, objectFit: 'contain', display: 'block', background: '#fff' }} />
  if (!about) return <div className="in dimmer" style={{ display: 'grid', placeItems: 'center', height: '100%' }}>{px > 120 ? 'Reading it…' : ''}</div>
  return px > 200 && viewer() ? <iframe title={title} src={`${url}#page=${n}&toolbar=0&navpanes=0&view=FitH`} style={{ width: '100%', height: '100%', border: 0, pointerEvents: 'none' }} /> : px > 130 && about.words ? <div className="in"><Words at={at} most={1500} /></div> : <div className="in" style={MIDDLE}><div className="kind">PDF</div></div>
}
/** All of its pages under each other, each loaded when one gets to it. */
function Pages({ at, about, title, px }: { at: string, about: FileAbout, title: string, px: number }) {
  const n = about.pages ?? 1, ratio = `${about.w ?? 612} / ${about.h ?? 792}`, want = STEPS.find(s => s >= px) ?? 3200, url = fileUrl(at)
  return <div className="sheets">{Array.from({ length: n }, (_, i) => <img key={i} src={`${url}?page=${i + 1}&w=${want}&${about.of.slice(0, 8)}`} loading="lazy" alt={`${title}, page ${i + 1}`} draggable={false} style={{ aspectRatio: ratio }} />)}</div>
}
/** An ebook, a chapter at a time. Where one is in it is kept in this browser. */
function Reader({ at, f }: { at: string, f: File }) {
  const [book, setBook] = useState<Book>(), [bad, setBad] = useState(''), key = 'chapter ' + f.file, [n, set] = useState(() => { try { return Number(localStorage.getItem(key)) || 0 } catch { return 0 } }), [text, setText] = useState('')
  useEffect(() => { let on = true; setBook(undefined); fetch(fileUrl(at)).then(x => x.arrayBuffer()).then(x => epub(new Uint8Array(x))).then(b => { if (on) setBook(b) }).catch(e => { if (on) setBad((e as Error).message) }); return () => { on = false } }, [f.file])
  // Its pictures are in the book: each gets an address for as long as it is open.
  const pictures = useMemo(() => new Map<string, string>(), [book]), [, again] = useState(0); useEffect(() => () => pictures.forEach(x => URL.revokeObjectURL(x)), [pictures])
  const i = Math.min(n, (book?.chapters.length ?? 1) - 1), go = (to: number, e?: React.SyntheticEvent) => { set(to); try { localStorage.setItem(key, String(to)) } catch {} (e?.currentTarget as HTMLElement | undefined)?.closest('.book')?.scrollIntoView({ block: 'start' }) }
  useEffect(() => { let on = true; setText(''); void book?.chapters[i]?.text().then(async t => {
    for (const [, path] of t.matchAll(/!\[\[([^\]]+)\]\]/g)) { const x = book.image(path); if (x && !pictures.has(path)) pictures.set(path, URL.createObjectURL(new Blob([await x.bytes()], { type: typeOf(path) }))) }
    if (on) { setText(t); again(x => x + 1) } }).catch(e => setBad(e.message)); return () => { on = false } }, [book, i])
  if (bad) return <p className="dim">{bad}. It can be downloaded.</p>
  if (!book) return <p className="dim">Opening the book…</p>
  const turn = <div className="flex" style={{ margin: '10px 0 18px' }}><button className="btn" disabled={i <= 0} onClick={e => go(i - 1, e)}>‹</button><select className="field grow" style={{ minWidth: 0 }} value={i} aria-label="Chapter" onChange={e => go(+e.target.value)}>{book.chapters.map((c, j) => <option key={j} value={j}>{c.title}</option>)}</select><span className="small dim" style={{ whiteSpace: 'nowrap' }}>{i + 1} of {book.chapters.length}</span><button className="btn" disabled={i >= book.chapters.length - 1} onClick={e => go(i + 1, e)}>›</button></div>
  return <div className="book">{turn}<Markdown text={text} resolve={(x, image) => image ? pictures.get(x) : undefined} />{text.length > 1500 && turn}</div>
}
/** The front of it, small. */
export function FileCover({ at, title, image }: { at: string, title: string, image?: unknown }) {
  const it = useRay(at, 1), c = it.cover.one as File | undefined
  return c || typeof image === 'string' && image ? <img className="cover" src={c ? `${fileUrl(at + '/cover')}?${c.file.slice(0, 8)}` : String(image)} alt="" loading="lazy" draggable={false} /> : <span className="cover" aria-hidden>{title[0]}</span>
}
const Words = ({ at, most }: { at: string, most: number }) => { const w = useRay(at + '/in', 1).words.one; return <pre className="plain">{String(w ?? '').slice(0, most)}</pre> }
const MIDDLE = { display: 'grid', placeItems: 'center', textAlign: 'center' } as const

type Props = { at: string, f: File, px: number, active?: boolean, title?: string, more?: ReactNode, whole?: boolean }
/** `whole`: all of it, as tall as it is, where there is room to read. Otherwise as a card, which scrolls when it is `active`. */
export function FileView({ at, f, px, active, title, more, whole }: Props) {
  const it = useRay(at, 1), about = it.about.one as FileAbout | undefined, loaded = useLoaded(at), name = title || String(f.name), type = typeOf(String(f.name), String(f.type)), url = fileUrl(at), kind = (ending(String(f.name)) || type.split('/').pop()!).slice(0, 8)
  const save = <a href={url + '?download'} download={f.name} title={`Download (${bytes(Number(f.size) || 0)})`} aria-label={`Download ${name}`} style={{ display: 'grid' }}><Icon name="import" /></a>
  if (/^image\/(?!vnd)/.test(type) && !whole) return title ? <div className="cardy"><header><Icon name="image" /><span className="cut grow">{name}</span>{more}{save}</header><img src={url} alt={name} draggable={false} loading="lazy" style={{ flex: 1, minHeight: 0, width: '100%', objectFit: 'contain' }} /></div> : <img src={url} alt={name} draggable={false} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block', borderRadius: 3 }} />
  const media = type.startsWith('video/') ? <video src={url} controls preload="metadata" style={{ width: '100%', height: whole ? undefined : '100%', maxHeight: whole ? '80vh' : undefined, background: '#000', borderRadius: 4 }} /> : type.startsWith('audio/') ? <audio src={url} controls preload="metadata" style={{ width: '100%' }} /> : undefined
  const unknown = <div style={{ ...MIDDLE, height: whole ? 260 : '100%' }}><div><div className="kind">{kind}</div>{px > 150 && <div className="small dim" style={{ marginTop: 8 }}>{bytes(Number(f.size) || 0)}</div>}</div></div>
  const pdf = type === 'application/pdf', sheet = about?.w && about.h ? about.h / about.w : 1.294
  if (whole) return <><div className="flex wrap small dim" style={{ marginBottom: 14 }}><span>{[about?.by, about?.pages && `${about.pages} ${pdf ? 'pages' : 'chapters'}`, bytes(Number(f.size) || 0)].filter(Boolean).join(' · ')}</span><span className="right flex">{(pdf || /^(image|video|audio)\//.test(type)) && <a className="btn" href={url} target="_blank" rel="noopener"><Icon name="open" /> Open</a>}<a className="btn" href={url + '?download'} download={f.name}><Icon name="import" /> Download</a></span></div>
    {/^image\/(?!vnd)/.test(type) ? <img src={url} alt={name} style={{ maxWidth: '100%', borderRadius: 4 }} /> : media ?? (pdf ? about?.drawn ? <Pages {...{ at, about, title: name }} px={1600} /> : about && !viewer() ? <><a className="btn main" href={url} target="_blank" rel="noopener" style={{ display: 'flex', justifyContent: 'center', padding: 14, marginBottom: 18 }}><Icon name="open" /> Open the PDF</a>{about.words ? <Words at={at} most={4e5} /> : <p className="dim">It is pictures only: there are no words in it to show here.</p>}</> : about || loaded ? <div style={{ height: 900 }}><iframe title={name} src={url} style={{ width: '100%', height: '100%', border: 0, borderRadius: 4 }} /></div> : null : isEpub(f.name, type) ? <Reader {...{ at, f }} /> : about?.words ? <Words at={at} most={4e5} /> : unknown)}</>
  const cover = it.cover.one as File | undefined
  return <div className="cardy"><header><Icon name="note" /><span className="cut grow">{name}</span>{px > 150 && <>{more}{save}</>}</header>
    {media ? <div style={{ flex: 1, minHeight: 0, display: 'grid', alignItems: 'center' }}>{media}</div>
      : pdf ? active && about?.drawn ? <div className="in scrolls" style={{ padding: 0 }}><Pages {...{ at, about, title: name }} px={px * 1.5} /></div> : active && about && viewer() ? <iframe title={name} src={url} style={{ flex: 1, border: 0 }} /> : active && about ? <div className="in scrolls"><a className="btn main" href={url} target="_blank" rel="noopener" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}><Icon name="open" /> Open the PDF</a><Words at={at} most={1e5} /></div> : <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', background: about?.drawn ? '#fff' : undefined }}><div style={{ height: about?.drawn ? undefined : '100%', aspectRatio: about?.drawn ? `1 / ${sheet}` : undefined }}><PdfPage {...{ at, about, px, title: name }} n={1} /></div></div>
      : isEpub(f.name, type) ? active ? <div className="in scrolls"><Reader {...{ at, f }} /></div> : cover ? <img src={`${fileUrl(at + '/cover')}?${cover.file.slice(0, 8)}`} alt={name} draggable={false} style={{ flex: 1, minHeight: 0, width: '100%', objectFit: 'contain', background: '#0a0a0a' }} /> : <div className="in" style={MIDDLE}><div><div style={{ font: '20px var(--title)', color: '#fff' }}>{about?.title || name}</div><div className="dim">{about?.by}</div></div></div>
      : about?.words && px > 130 ? <div className={'in' + (active ? ' scrolls' : '')}><Words at={at} most={active ? 1e5 : 1500} /></div> : unknown}</div>
}
/** A file that a note shows in its text. */
export function Shown({ at }: { at: string }) {
  const it = useRay(at, 0), f = it.one as unknown as File | undefined; if (!f?.file) return null
  return <div className="shown" style={{ height: /^audio/.test(typeOf(f.name, f.type)) ? 110 : 460 }}><FileView at={at} f={f} px={600} active /></div>
}
