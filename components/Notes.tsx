'use client'
import { useRef, useState, type DragEvent } from 'react'
import { commits } from '../ray/Ray.ts'
import type { Commit } from '../ray/Graph.ts'
import { fileUrl, pageUrl, type Import as ImportShape, type Note } from '../nexus/Nexus.ts'
import { unzip } from '../nexus/archive.ts'
import { fromHtml, isNote, parse, untitled } from '../nexus/notes.ts'
import { ago, Access, Edit, Go, Icon, Tags } from './ui.tsx'
import { go, nexus, ray, safe, upload, uuid, useLoaded, useMe, useRay, useRun } from './client.ts'
import { Markdown, type Resolve } from './Markdown.tsx'
import { Messages } from './Discord.tsx'
import { Share } from './Share.tsx'

const KINDS: Record<string, { name: string, about: string, ask?: string, token?: string, files?: 'folder' | 'files', hint?: string }> = {
  obsidian: { name: 'Obsidian', about: 'Choose your vault\'s folder', files: 'folder', hint: 'Your vault stays where it is: its notes and images are read once, here. Choose it again later to bring it up to date. A vault you keep on GitHub can be imported as a repository, and then stays up to date by itself.' },
  repository: { name: 'Repository', about: 'GitHub, GitLab or Codeberg', ask: 'owner/name, or its address', token: 'A token that can read it, if it is private', hint: 'Every markdown file and image in it. Looked at again daily.' },
  notion: { name: 'Notion', about: 'Directly, or an export', token: 'Integration token', hint: 'In Notion: Settings → Connections → Develop integrations, make an internal one, and add it to the pages to import (··· → Connections). Or export as “Markdown & CSV” and choose the .zip under Files.' },
  website: { name: 'Website', about: 'All of its pages', ask: 'https://…', hint: 'Up to 200 pages, following its links and respecting its robots.txt. Looked at again daily. To only show a site, paste its address on a board.' },
  feed: { name: 'Blog or feed', about: 'RSS: Substack, Medium, …', ask: 'https://…', hint: 'New posts are added daily.' },
  files: { name: 'Files', about: '.md, .txt, .html, or a .zip', files: 'files', hint: 'Any number of notes, or a .zip of them: a Notion, Logseq, Bear or Roam export.' },
}
type Found = { path: string, file: () => Promise<Blob> }
const IMAGE = /\.(png|jpe?g|gif|webp|svg|pdf)$/i, TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf' }
async function open(all: Found[]): Promise<Found[]> {
  const out: Found[] = []
  for (const f of all) {
    if (!/\.zip$/i.test(f.path)) { out.push(f); continue }
    const inner = unzip(new Uint8Array(await (await f.file()).arrayBuffer())).map(x => ({ path: x.path, file: async () => new Blob([await x.bytes()], { type: TYPES[x.path.split('.').pop()!.toLowerCase()] }) }))
    out.push(...await open(inner)) // Notion puts a zip in a zip
  }
  return out
}
async function dropped(e: DragEvent): Promise<Found[]> {
  const out: Found[] = [], walk = async (x: any): Promise<void> => {
    if (x.isFile) out.push({ path: x.fullPath.replace(/^\//, ''), file: () => new Promise((f, fail) => x.file(f, fail)) })
    else { const r = x.createReader(); for (;;) { const some: any[] = await new Promise((f, fail) => r.readEntries(f, fail)); if (!some.length) break; for (const s of some) if (!s.name.startsWith('.')) await walk(s) } }
  }
  for (const x of [...e.dataTransfer.items].map(x => x.webkitGetAsEntry()).filter(Boolean)) await walk(x)
  return out
}
const pageId = async (path: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(path)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 16)

/** Files on this computer, written as an import: the server never sees the others. */
export async function bring(me: string, kind: string, title: string, some: Found[], boards: boolean, progress: (done: number, of: number) => void): Promise<string> {
  const all = (await open(some)).filter(f => !/(^|\/)(\.|__MACOSX|node_modules\/)/.test(f.path)), notes = all.filter(f => isNote(f.path) || /\.html?$/i.test(f.path)), images = all.filter(f => IMAGE.test(f.path))
  if (!notes.length) throw new Error('There are no notes in there')
  const known = ray(me + '/notes').each.values.find((x: any) => x.kind.one === kind && x.title.one === title), at = known?.$.at ?? `${me}/notes/${uuid().slice(0, 12)}`
  nexus.commit(...commits(nexus.graph, at, { kind, title, status: 'uploading' }))
  let list: Commit[] = [], n = 0; const g = nexus.graph, texts: string[] = []
  const flush = async () => { if (list.length) nexus.commit(...list); list = []; await nexus.settled() }
  for (const f of notes) {
    const source = await (await f.file()).text(), id = `${at}/pages/${await pageId(f.path)}`, html = /\.html?$/i.test(f.path) ? fromHtml(source) : undefined, p = parse(f.path, html?.text ?? source)
    list.push(...commits(g, id, { title: html?.title || p.title, path: f.path }), ...commits(g, id + '/content', { text: p.text.slice(0, 1e6) }), ...p.tags.filter(t => !g.at(id + '/tags').some(e => e.value === t)).map(t => g.add(id + '/tags', t)))
    texts.push(source); progress(++n, notes.length + images.length)
    if (list.length > 400) await flush()
  }
  await flush()
  const said = texts.join('\n').toLowerCase()
  for (const f of images) {
    n++; const file = f.path.split('/').pop()!
    // Only what a note shows.
    if (!said.includes(file.toLowerCase()) && !said.includes(encodeURIComponent(file).toLowerCase())) continue
    const blob = await f.file(), id = `${at}/pages/${await pageId(f.path)}`; if (blob.size > 25e6) continue
    nexus.commit(...commits(g, id, { title: file, path: f.path }))
    try { await upload(id + '/content/file', blob.type ? blob : new Blob([blob], { type: TYPES[file.split('.').pop()!.toLowerCase()] }), file) } catch {}
    progress(n, notes.length + images.length)
  }
  await flush(); await nexus.run(at, 'indexed', { boards }); return at
}

export function Import({ at, close }: { at: string, close: () => void }) {
  const [kind, setKind] = useState('obsidian'), [source, setSource] = useState(''), [token, setToken] = useState(''), [boards, setBoards] = useState(true), [busy, setBusy] = useState(''), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null), k = KINDS[kind]
  useRay(at + '/notes', 2)
  const done = (x: { at: string } | string) => { setBusy(''); close(); go('/' + (typeof x === 'string' ? x : x.at)) }, fail = (e: Error) => { nexus.say(e.message); setBusy('') }
  const start = (found: Found[], as = kind) => {
    const tops = new Set(found.map(f => f.path.split('/')[0])), folder = tops.size === 1 && found.some(f => f.path.includes('/')) ? [...tops][0] : found.length === 1 ? found[0].path.replace(/\.\w+$/, '') : 'Files', strip = found.every(f => f.path.startsWith(folder + '/'))
    setBusy('Reading…'); bring(at, as === 'obsidian' ? 'obsidian' : 'files', folder, strip ? found.map(f => ({ ...f, path: f.path.slice(folder.length + 1) })) : found, boards, (n, of) => setBusy(`${n} of ${of}`)).then(done, fail)
  }
  return <div onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void dropped(e).then(x => x.length && start(x, x.some(f => f.path.includes('/')) ? 'obsidian' : 'files')) }}>
    <p className="dim" style={{ marginTop: 0 }}>Bring what you have. It is private until you share it, can be searched at once, and project boards are suggested from it.</p>
    <div className="choices">{Object.entries(KINDS).map(([id, x]) => <button key={id} className={'choice' + (id === kind ? ' on' : '')} onClick={() => setKind(id)}><b>{x.name}</b><span>{x.about}</span></button>)}</div>
    <form style={{ marginTop: 20 }} onSubmit={e => { e.preventDefault(); setBusy('Starting…'); nexus.run('@public', 'import', { kind, source, token: token || undefined, boards }).then(done, fail) }}>
      {k.files ? <button type="button" className="none" style={{ width: '100%', padding: 34, background: over ? 'rgba(24,168,186,.12)' : 'none', borderColor: over ? 'var(--teal)' : undefined, cursor: 'pointer' }} disabled={!!busy} onClick={() => { const i = input.current!; i.toggleAttribute('webkitdirectory', k.files === 'folder'); i.value = ''; i.click() }}>{busy || (k.files === 'folder' ? 'Choose the folder, or drop it here' : 'Choose files, or drop them here')}</button> : <>
        {k.ask && <label className="row">Where<input className="field" required placeholder={k.ask} value={source} onChange={e => setSource(e.target.value)} /></label>}
        {k.token && <label className="row">{k.token}<input className="field" type="password" autoComplete="off" required={!k.ask} value={token} onChange={e => setToken(e.target.value)} /></label>}
        {k.token && <p className="small dimmer">Kept encrypted. Nobody can read it back, you included.</p>}</>}
      <input ref={input} type="file" multiple hidden onChange={e => { const all = [...e.target.files ?? []]; if (all.length) start(all.map(f => ({ path: f.webkitRelativePath || f.name, file: async () => f }))) }} />
      <p className="small dim">{k.hint}</p>
      <label className="flex small" style={{ margin: '14px 0' }}><input type="checkbox" checked={boards} onChange={e => setBoards(e.target.checked)} /> Suggest project boards and tags from it</label>
      {!k.files && <button className="btn main" disabled={!!busy}>{busy || `Import from ${k.name}`}</button>}
    </form></div>
}
const DOING: Record<string, string> = { uploading: 'Reading…', importing: 'Importing…', linking: 'Linking notes…', thinking: 'Making boards…', failed: 'Failed', done: '' }
const Icon18 = ({ name }: { name: string }) => <span style={{ width: 18, display: 'grid' }} className="dim"><Icon name={name} /></span>

/** What an import is, beside its notes. */
export function ImportInfo({ at }: { at: string }) {
  const it = useRay<ImportShape>(at, 3), own = nexus.may(at), [find, set] = useState(''), [share, setShare] = useState(false), status = it.status.one ?? ''
  const all = it.pages.each.where(p => p.title.one && !/\.(png|jpe?g|gif|webp|svg|pdf)$/i.test(String(p.path.one)) && (!find || `${p.title.one} ${p.path.one} ${[...p.tags.all].join(' ')}`.toLowerCase().includes(find.toLowerCase()))).by(p => String(p.path.one ?? p.title.one).toLowerCase())
  const busy = !!DOING[status] && status !== 'failed'
  return <><Edit value={it.title.one ?? ''} set={x => x && it.title.set(x)} may={own}><h1>{it.title.one}</h1></Edit>
    <div className="flex wrap dim small">{KINDS[it.kind.one ?? '']?.name}{safe(it.url.one) && <a className="link" href={safe(it.url.one)} target="_blank" rel="noopener noreferrer">{it.url.one}</a>}<span>{it.error.one ? <span className="bad-text">{it.error.one}</span> : DOING[status] || `${all.count} notes`}</span><Access at={at} open={own ? () => setShare(true) : undefined} /></div>
    <input className="field" style={{ margin: '14px 0 0' }} placeholder="Find a note" value={find} onChange={e => set(e.target.value)} />
    {find && <div className="table" style={{ marginTop: 8 }}>{all.first(12).map(p => <Go key={p.$.id} to={pageUrl(p.$.at)} className="line"><span className="grow"><span className="name">{p.title.one}</span><span className="small dimmer cut" style={{ display: 'block' }}>{p.path.one}</span></span></Go>).values}</div>}
    {own && <div className="flex wrap" style={{ margin: '12px 0 0' }}>{!['obsidian', 'files'].includes(it.kind.one ?? '') && <button className="btn" disabled={busy} onClick={() => nexus.run(at, 'indexed', {}).catch(e => nexus.say(e.message))}>Look again</button>}
      <button className="btn" disabled={busy} onClick={() => { it.status.set('thinking'); nexus.run(at, 'boards', {}).then(x => { it.status.set('done'); nexus.say(`${x.count} boards suggested`); go('/' + at.split('/')[0]) }, e => { it.status.set('done'); nexus.say(e.message) }) }}>Suggest boards</button>
      <button className="btn bad" onClick={() => { if (confirm('Remove this import and all its notes? What is on your boards from it goes too.')) { go('/' + at.split('/')[0]); it.drop() } }}>Remove</button></div>}
    {share && <Share at={at} close={() => setShare(false)} />}</>
}
/** Links between notes, by the names they use for each other. */
export function useResolve(at: string): Resolve {
  const home = at.split('/').slice(0, 3).join('/'), pages = useRay(at.includes('/notes/') ? home : '', 3)
  return (name, image) => {
    let x = name.replace(/^\.?\//, ''); try { x = decodeURIComponent(x) } catch {}
    x = x.split('#')[0].toLowerCase(); const last = x.split('/').pop()!, bare = (y: string) => y.replace(/\.(md|markdown)$/, '')
    const hit = pages.pages.each.values.find((p: any) => { const path = String(p.path.one ?? '').toLowerCase(); return path === x || bare(path) === x || path.split('/').pop() === last || bare(path.split('/').pop()!) === last || String(p.title.one).toLowerCase() === x })
    return hit && (image ? fileUrl(hit.$.at + '/content/file') : pageUrl(hit.$.at))
  }
}
export function NotePage({ at }: { at: string }) {
  const it = useRay<Note>(at, 2), may = nexus.may(at), resolve = useResolve(at), loaded = useLoaded(at), [edit, set] = useState<string>(), [share, setShare] = useState(false), back = useRun(at, 'backlinks', {}), texts = [...new Set(it.content.text.all.values)]
  if (loaded && !it.title.one) return <p className="dim">A note you can't see.</p>
  return <><Edit value={it.title.one ?? ''} set={x => x && it.title.set(x)} may={may}><h1>{it.title.one}</h1></Edit>
    <div className="flex wrap small dim"><Go to={'/' + at.split('/').slice(0, 3).join('/')}>{it.path.one}</Go><Access at={at} open={may ? () => setShare(true) : undefined} /><span className="right flex">{safe(it.url.one) && <a className="btn" href={safe(it.url.one)} target="_blank" rel="noopener noreferrer"><Icon name="open" /> Open on {new URL(safe(it.url.one)!, location.href).hostname.replace(/^www\./, '')}</a>}{may && (edit === undefined ? <button className="btn" onClick={() => set(it.content.text.one ?? '')}>Edit</button> : <><button className="btn main" onClick={() => { it.content.text.set(edit); set(undefined) }}>Save</button> <button className="btn" onClick={() => set(undefined)}>Cancel</button></>)}</span></div>
    <div style={{ margin: '14px 0 24px' }}><Tags at={at} may={may} /></div>
    {edit !== undefined ? <textarea className="editor" autoFocus value={edit} onChange={e => set(e.target.value)} /> : <>{texts.length > 1 && <p className="small link">{texts.length} versions were written at the same time. Both are here: edit to make them one.</p>}{texts.map((t, i) => <div key={i} style={i ? { borderTop: '1px dashed var(--teal)', marginTop: 20, paddingTop: 20 } : undefined}><Markdown text={untitled(t, it.title.one)} resolve={resolve} /></div>)}</>}
    {back.value && back.value.length > 0 && <><h2>Points here</h2><div className="table">{back.value.map(b => <Go key={b.at} to={'/' + b.at} className="line"><Icon18 name={b.kind === 'project' ? 'space' : 'note'} /><span className="name">{b.title}</span></Go>)}</div></>}{share && <Share at={at} close={() => setShare(false)} />}</>
}
export function ChannelPage({ at, from }: { at: string, from?: string }) {
  const [start, set] = useState(from), { value, error } = useRun(at, 'chat', { from: start, count: 60 })
  return <>{error ? <p className="dim">{error}</p> : value && <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--line)' }}><Messages name={value.name} messages={value.messages} /></div>}{value?.last && <div className="flex" style={{ marginTop: 10 }}><button className="btn" onClick={() => set(value.last)}>Later</button><button className="btn" onClick={() => set(undefined)}>Latest</button></div>}</>
}
