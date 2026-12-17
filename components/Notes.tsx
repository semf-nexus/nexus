'use client'
import { Fragment, useEffect, useRef, useState, useMemo } from 'react'
import { fileUrl, pageUrl, type Import as ImportShape, type Note } from '../nexus/Nexus.ts'
import { isPart, untitled } from '../nexus/notes.ts'
import { ago, Access, Edit, Go, Icon, Tags } from './ui.tsx'
import { go, nexus, safe, travel, useLoaded, useRay, useRun, useVersion } from './client.ts'
import { bring, canLink, dropped, files, link, links, look, unlink, type Found, isLoose } from './sync.ts'
import { Markdown, type Resolve } from './Markdown.tsx'
import { Messages } from './Discord.tsx'
import { Share } from './Share.tsx'
import { FileView } from './Files.tsx'
import { typeOf } from '../nexus/files.ts'
import { laid, see, isBio, isProject, onOf, titleOf } from './board/spaces.ts'
import { Emblem } from './board/Panel.tsx'
import { finding, WAYS } from './board/ways.ts'
import { hue } from './board/Field.tsx'

const KINDS: Record<string, { name: string, about: string, ask?: string, token?: string, files?: 'folder' | 'files', hint?: string }> = {
  obsidian: { name: 'Obsidian', about: 'Link your vault\'s folder', files: 'folder' },
  repository: { name: 'Repository', about: 'GitHub, GitLab or Codeberg', ask: 'owner/name, or its address', token: 'A token that can read it, if it is private', hint: 'Every note, image, PDF, document and notebook in it, not its code. A large one may take a few minutes. What is pushed to it shows here within the hour.' },
  notion: { name: 'Notion', about: 'Directly, or an export', token: 'Integration token', hint: 'In Notion: Settings → Connections → Develop integrations, make an internal one, and add it to the pages to import (··· → Connections). What changes there changes here within ten minutes. Or export as “Markdown & CSV” and choose the .zip under Files.' },
  website: { name: 'Website', about: 'All of its pages', ask: 'https://…', hint: 'Up to 200 pages, following its links and respecting its robots.txt. Looked at again daily. To only show a site, paste its address on a board.' },
  feed: { name: 'Blog or feed', about: 'RSS: Substack, Medium, …', ask: 'https://…', hint: 'New posts are added within hours.' },
  files: { name: 'Files', about: 'Notes, PDFs, images, a .zip', files: 'files', hint: 'Notes, PDFs, ebooks, images, anything: they are put on the board itself. A .zip (a Notion, Logseq, Bear or Roam export), or more than a hundred at once, becomes a Space of its own.' },
}
const LINKED = 'It stays linked: what you change in Obsidian changes here by itself while this site is open in this browser, and is caught up with when you come back. Your vault itself is only read, never written to. A vault on GitHub can be linked as a repository instead: that also goes on while you are away.'
const UNLINKED = 'This browser can read a folder only once. Choose it again to bring it up to date, or use Chrome or Edge to keep it linked. A vault on GitHub can be linked as a repository, and then stays up to date by itself.'
const NAMES = { obsidian: 'Obsidian', files: 'Files' } as Record<string, string>
export type Given = Awaited<ReturnType<typeof dropped>>
export function Import({ at, close, given }: { at: string, close: () => void, given?: Given }) {
  const [kind, setKind] = useState('obsidian'), [source, setSource] = useState(''), [token, setToken] = useState(''), [topics, setTopics] = useState(true), [busy, setBusy] = useState(''), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null), k = KINDS[kind], [into, setInto] = useState(() => travel.into?.() ?? at)
  useRay(at + '/notes', 2)
  // A project, or the project of the import one is in.
  const project = isProject(into) && !isBio(into) ? into : onOf(into)
  const done = async (x: { at: string, had?: boolean, changed?: number }) => { if (project) await nexus.run(x.at, 'into', { into: project }).catch(e => nexus.say(e.message)); setBusy(''); close(); if (x.had) nexus.say(x.changed ? 'You had this already: it is brought up to date' : 'You had this already, and nothing changed'); go('/' + x.at) }, fail = (e: Error) => { setBusy(''); if (e.name !== 'AbortError') nexus.say(e.message) }
  const start = (found: Found[], as = kind) => {
    if (isLoose(found)) {
      setBusy('Reading…'); return void Promise.all(found.map(async f => { const b = await f.file(); return new File([b], f.path, { type: typeOf(f.path, b.type) }) })).then(all => { setBusy(''); close(); if (travel.put?.(all, into)) return; travel.waiting = { files: all, into }; go('/' + into) }, fail)
    }
    const tops = new Set(found.map(f => f.path.split('/')[0])), folder = tops.size === 1 && found.some(f => f.path.includes('/')) ? [...tops][0] : found.length === 1 ? found[0].path.replace(/\.\w+$/, '') : 'Files', strip = found.every(f => f.path.startsWith(folder + '/')), zip = found.some(f => /\.zip$/i.test(f.path))
    setBusy('Reading…'); bring(as === 'obsidian' ? 'obsidian' : 'files', folder, strip ? found.map(f => ({ ...f, path: f.path.slice(folder.length + 1) })) : found, { topics, whole: strip || zip && found.length === 1, say: setBusy }).then(done, fail)
  }
  const hold = (h: FileSystemDirectoryHandle) => { setBusy('Reading…'); link(h, topics, setBusy).then(done, fail) }
  const take = (x: Given) => { if (busy) return; if (x.folder) hold(x.folder); else if (x.found.length) start(x.found, x.found.some(f => f.path.includes('/')) ? 'obsidian' : 'files') }
  useEffect(() => { if (given) take(given) }, [given])
  const choose = () => { if (k.files === 'folder' && canLink()) return void (window as any).showDirectoryPicker({ mode: 'read', id: 'notes' }).then(hold, fail); const i = input.current!; i.toggleAttribute('webkitdirectory', k.files === 'folder'); i.value = ''; i.click() }
  return <div onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void dropped(e.dataTransfer).then(take) }}>
    <p className="dim" style={{ marginTop: 0 }}>Bring what you have. It is private until you share it, and what you bring again is brought up to date, never doubled.</p>
    <div className="choices">{Object.entries(KINDS).map(([id, x]) => <button key={id} className={'choice' + (id === kind ? ' on' : '')} onClick={() => setKind(id)}><b>{x.name}</b><span>{x.about}</span></button>)}</div>
    <label className="flex" style={{ marginTop: 18 }}><span className="dim">Into</span><Into at={into} me={at} set={setInto} /></label>
    <form style={{ marginTop: 14 }} onSubmit={e => { e.preventDefault(); setBusy('Starting…'); nexus.run('@public', 'import', { kind, source, token: token || undefined, topics }).then(done, fail) }}>
      {k.files ? <button type="button" className="none" style={{ width: '100%', padding: 34, background: over ? 'rgba(24,168,186,.12)' : 'none', borderColor: over ? 'var(--teal)' : undefined, cursor: 'pointer' }} disabled={!!busy} onClick={choose}>{busy || (k.files === 'folder' ? canLink() ? 'Link your vault\'s folder, or drop it here' : 'Choose the folder, or drop it here' : 'Choose files, or drop them here')}</button> : <>
        {k.ask && <label className="row">Where<input className="field" required placeholder={k.ask} value={source} onChange={e => setSource(e.target.value)} /></label>}
        {k.token && <label className="row">{k.token}<input className="field" type="password" autoComplete="off" required={!k.ask} value={token} onChange={e => setToken(e.target.value)} /></label>}
        {k.token && <p className="small dimmer">Kept encrypted. Nobody can read it back, you included.</p>}</>}
      <input ref={input} type="file" multiple hidden onChange={e => { const all = [...e.target.files ?? []]; if (all.length) start(files(all)) }} />
      <p className="small dim">{k.files === 'folder' ? canLink() ? LINKED : UNLINKED : k.hint}</p>
      <label className="flex small" style={{ margin: '14px 0' }}><input type="checkbox" checked={topics} onChange={e => setTopics(e.target.checked)} /> Sort it into topics</label>
      {!k.files && <button className="btn main" disabled={!!busy}>{busy || `Import from ${k.name}`}</button>}
    </form></div>
}
/** Which project something is in: any of one's own, or where one is now. */
function Into({ at, me, set }: { at: string, me: string, set: (at: string) => void }) {
  const all = useRay(me + '/projects', 2), own = [...all.each.where((p: any) => p.title.one).map((p: any) => [p.$.at as string, String(p.title.one)] as [string, string])], more = at !== me && !own.some(([x]) => x === at)
  return <select className="field grow" style={{ width: 'auto', minWidth: 0 }} aria-label="Into" value={at} onChange={e => set(e.target.value)}><option value={me}>Your own place</option>{more && <option value={at}>{titleOf(nexus.graph, at) || at}</option>}{own.map(([x, title]) => <option key={x} value={x}>{title}</option>)}</select>
}
export const DOING: Record<string, string> = { uploading: 'Reading…', importing: 'Bringing it in…', linking: 'Linking notes…', thinking: 'Sorting into topics…', failed: 'Failed', done: '' }
const Icon18 = ({ name }: { name: string }) => <span style={{ width: 18, display: 'grid' }} className="dim"><Icon name={name} /></span>

/** What an import is, beside its notes: where it comes from, what is in it, and what to look for. */
export function ImportInfo({ at }: { at: string }) {
  const it = useRay<ImportShape>(at, 3), own = nexus.may(at), [find, set] = useState(''), [share, setShare] = useState(false), status = it.status.one ?? '', l = links.get(at), kind = it.kind.one ?? '', local = kind === 'obsidian' || kind === 'files'; useVersion('~links'); useVersion('~layout')
  const all = it.pages.each.where(p => p.title.one && !isPart(String(p.path.one), p.loose.one)), low = find.trim().toLowerCase(), hits = all.where(p => !low || `${p.title.one} ${p.path.one} ${[...p.tags.all].join(' ')}`.toLowerCase().includes(low)).by(p => String(p.title.one).toLowerCase()), busy = !!DOING[status] && status !== 'failed'
  // What is looked for stands out wherever it lies.
  const light = (ids?: Set<string>) => { finding.at = at; finding.ids = ids; nexus.tell('layout') }
  useEffect(() => { light(low ? new Set(hits.map(p => p.$.id).values) : undefined) }, [low, hits.count]); useEffect(() => () => light(), [])
  const field = laid(nexus.graph, at), groups = field?.regions ?? []
  return <><Edit value={it.title.one ?? ''} set={x => x && it.title.set(x)} may={own}><h1>{it.title.one}</h1></Edit>
    <div className="flex wrap dim small">{KINDS[kind]?.name ?? NAMES[kind]}{safe(it.url.one) && <a className="link" href={safe(it.url.one)} target="_blank" rel="noopener noreferrer">{it.url.one}</a>}<span>{it.error.one ? <span className="bad-text">{it.error.one}</span> : it.doing.one || DOING[status] || `${all.count} notes`}</span><Access at={at} open={own ? () => setShare(true) : undefined} /></div>
    {own && <div className="small dim" style={{ marginTop: 8 }}>{l ? <><span className={l.state === 'here' || l.state === 'busy' ? 'link' : 'bad-text'}>● </span>{l.state === 'ask' ? `Your browser asks again before reading “${l.name}”` : l.state === 'gone' ? `The folder “${l.name}” isn't there any more` : l.state === 'busy' ? `Looking at “${l.name}”…` : `The same as the folder “${l.name}”, for as long as this is open`}</> : it.folder.one ? `Linked to the folder “${it.folder.one}” in another browser` : local ? 'Brought in once' : kind ? 'Kept up to date by itself' : ''}{it.synced.one ? <span className="dimmer"> · {ago(it.synced.one)}</span> : null}</div>}
    {own && nexus.me && <label className="flex small dim" style={{ marginTop: 10 }}><span>In</span><Into at={onOf(at) ?? nexus.me} me={nexus.me} set={x => void nexus.run(at, 'into', { into: x === nexus.me ? '' : x }).catch(e => nexus.say(e.message))} /></label>}
    {it.why.one && field && <div className="small dim" style={{ marginTop: 4 }}>{field.way === it.way.one ? it.why.one : `Suggested as ${(WAYS as any)[it.way.one!]?.[1].toLowerCase() ?? 'a map'}: ${it.why.one}`}</div>}
    {(own || !!it.icon.one) && <Emblem at={at} may={own} />}
    <input className="field" style={{ margin: '14px 0 0' }} placeholder="Find a note" value={find} onChange={e => set(e.target.value)} />
    {low ? <div className="table" style={{ marginTop: 8 }}>{hits.first(12).map(p => <Go key={p.$.id} to={pageUrl(p.$.at)} className="line"><span className="grow"><span className="name">{p.title.one}</span><span className="small dimmer cut" style={{ display: 'block' }}>{p.path.one}</span></span></Go>).values}</div>
      : groups.some(r => !r.level) && <div className="outline scrolls" onPointerLeave={() => light()}>{groups.filter(r => !r.level).map(r => <Fragment key={r.id}>{[r, ...groups.filter(k => k.level === 1 && k.x >= r.x && k.x + k.w <= r.x + r.w && k.y >= r.y && k.y + k.h <= r.y + r.h)].map(k => <button key={k.id} className={k.level ? 'inner' : ''} title={k.about} onPointerEnter={() => light(new Set(field!.things.filter(t => { const p = field!.spots.get(t.id)!; return p.x > k.x && p.x < k.x + k.w && p.y > k.y && p.y < k.y + k.h }).map(t => t.id)))} onClick={() => { light(); travel.see?.(k) }}><i style={{ background: hue(k.hue) }} /><span className="cut grow">{k.title}</span><span className="dimmer">{k.count}</span></button>)}</Fragment>)}</div>}
    {own && <div className="flex wrap" style={{ margin: '12px 0 0' }}>{(l || !local) && <button className={'btn' + (l?.state === 'ask' ? ' main' : '')} disabled={busy || l?.state === 'busy'} onClick={() => { if (l) void look(at, true); else nexus.run(at, 'indexed', {}).catch(e => nexus.say(e.message)) }}>{l?.state === 'ask' ? 'Allow it' : 'Look again now'}</button>}{!l && local && canLink() && <button className="btn" disabled={busy} onClick={() => (window as any).showDirectoryPicker({ mode: 'read', id: 'notes' }).then((h: FileSystemDirectoryHandle) => link(h, false, () => {})).then((x: { at: string }) => { if (x.at !== at) go('/' + x.at) }, (e: Error) => e.name !== 'AbortError' && nexus.say(e.message))}>Link its folder</button>}{l && <button className="btn" onClick={() => { void unlink(at); it.folder.remove() }}>Unlink</button>}
      <button className="btn" disabled={busy} onClick={() => { if (it.topics.each.count && !confirm('Sort everything into topics anew? The topics there are now are replaced, also where you moved notes to.')) return; see(at); nexus.run(at, 'topics', {}).catch(e => nexus.say(e.message)) }}>{it.topics.each.count ? 'Sort anew' : 'Sort into topics'}</button>
      <a className="btn" href={'/zip/' + at.split('/').map(encodeURIComponent).join('/')} download>Download all</a><button className="btn bad" onClick={() => { if (confirm('Remove this import and all its notes? What is on your boards from it goes too.')) { if (l) void unlink(at); go('/' + at.split('/')[0]); it.drop() } }}>Remove</button></div>}
    {share && <Share at={at} close={() => setShare(false)} />}</>
}
/** What the notes of an import are called, from all that could be meant by a name to the note: one list for all that show one, made again only when a name changes. */
const named = new Map<string, { names: Map<string, string>, sign: string }>()
function namesIn(home: string): Map<string, string> {
  const had = named.get(home); if (had) return had.names
  const it = { names: new Map<string, string>(), sign: '' }; let soon: ReturnType<typeof setTimeout> | undefined; named.set(home, it)
  const build = () => {
    soon = undefined; const g = nexus.graph, one = (at: string) => String(g.at(at).one?.value ?? '').toLowerCase(), all = g.children(home + '/pages').map(id => [`${home}/pages/${id}`, one(`${home}/pages/${id}/path`), one(`${home}/pages/${id}/title`)] as const), sign = JSON.stringify(all); if (sign === it.sign) return false
    // The same name in more than one folder: the one that is named most exactly.
    const best = new Map<string, number>(), names = new Map<string, string>(), say = (x: string, at: string, n: number) => { if (x && n > (best.get(x) ?? 0)) { best.set(x, n); names.set(x, at) } }
    for (const [at, path, title] of all) for (const [x, n] of [[path, 4], [path.replace(/\.(md|markdown)$/, ''), 4]] as const) { say(x, at, n); for (let i = x.indexOf('/'); i >= 0; i = x.indexOf('/', i + 1)) say(x.slice(i + 1), at, 3); say(title, at, 1) }
    it.names = names; it.sign = sign; return true
  }
  nexus.graph.follow(home, () => { soon ??= setTimeout(() => { if (build()) nexus.tell('names ' + home) }, 250) }); build(); return it.names
}
/** Links between notes, by the names they use for each other. */
export function useResolve(at: string): Resolve {
  const home = at.includes('/notes/') ? at.split('/').slice(0, 3).join('/') : ''; useEffect(() => home ? nexus.watch(home, 3) as unknown as () => void : undefined, [home]); useVersion('~names ' + home); const names = home ? namesIn(home) : undefined
  return useMemo(() => (name, image) => {
    let x = name.replace(/^\.?\//, ''); try { x = decodeURIComponent(x) } catch {}
    x = x.split('#')[0].toLowerCase(); const hit = names?.get(x) ?? names?.get(x.split('/').pop()!); return hit && (image ? fileUrl(hit + '/content/file') : pageUrl(hit))
  }, [names])
}
/** A note as the file it would be. */
const saveText = (title: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })); a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'note'}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000) }
export function NotePage({ at }: { at: string }) {
  const it = useRay<Note>(at, 2), file = it.content.file.one, may = nexus.may(at), resolve = useResolve(at), loaded = useLoaded(at), [edit, set] = useState<string>(), [share, setShare] = useState(false), back = useRun(at, 'backlinks', {}), texts = [...new Set(it.content.text.all.values)]
  if (loaded && !it.title.one) return <p className="dim">A note you can't see.</p>
  return <><Edit value={it.title.one ?? ''} set={x => x && it.title.set(x)} may={may}><h1>{it.title.one}</h1></Edit>
    <div className="flex wrap small dim"><Go to={'/' + at.split('/').slice(0, 3).join('/')}>{it.path.one}</Go><Access at={at} open={may ? () => setShare(true) : undefined} /><span className="right flex">{safe(it.url.one) && <a className="btn" href={safe(it.url.one)} target="_blank" rel="noopener noreferrer"><Icon name="open" /> Open on {new URL(safe(it.url.one)!, location.href).hostname.replace(/^www\./, '')}</a>}{it.content.text.one !== undefined && <button className="btn" title="Download" aria-label="Download" onClick={() => saveText(String(it.title.one), texts.join('\n\n'))}><Icon name="import" /></button>}{may && !file && (edit === undefined ? <button className="btn" onClick={() => set(it.content.text.one ?? '')}>Edit</button> : <><button className="btn main" onClick={() => { it.content.text.set(edit); set(undefined) }}>Save</button> <button className="btn" onClick={() => set(undefined)}>Cancel</button></>)}</span></div>
    <div style={{ margin: '14px 0 24px' }}><Tags at={at} may={may} /></div>
    {edit !== undefined ? <textarea className="editor" autoFocus value={edit} onChange={e => set(e.target.value)} /> : <>{file && <FileView at={at + '/content/file'} f={file} px={1000} whole />}{texts.length > 1 && <p className="small link">{texts.length} versions were written at the same time. Both are here: edit to make them one.</p>}{texts.map((t, i) => <div key={i} style={i ? { borderTop: '1px dashed var(--teal)', marginTop: 20, paddingTop: 20 } : undefined}><Markdown text={untitled(t, it.title.one)} resolve={resolve} /></div>)}</>}
    {back.value && back.value.length > 0 && <><h2>Points here</h2><div className="table">{back.value.map(b => <Go key={b.at} to={'/' + b.at} className="line"><Icon18 name={b.kind === 'project' ? 'space' : 'note'} /><span className="name">{b.title}</span></Go>)}</div></>}{share && <Share at={at} close={() => setShare(false)} />}</>
}
export function ChannelPage({ at, from }: { at: string, from?: string }) {
  const [start, set] = useState(from), { value, error } = useRun(at, 'chat', { from: start, count: 60 })
  return <>{error ? <p className="dim">{error}</p> : value && <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--line)' }}><Messages name={value.name} messages={value.messages} /></div>}{value?.last && <div className="flex" style={{ marginTop: 10 }}><button className="btn" onClick={() => set(value.last)}>Later</button><button className="btn" onClick={() => set(undefined)}>Latest</button></div>}</>
}
