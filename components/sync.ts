'use client'
// Notes that are files on this computer. The page reads them and says which there are; the server says which of those it
// doesn't have as they are, and only those are sent. A folder can be held on to: then it is looked at again whenever
// this is open, and what changed there changes here.
import { isNote } from '../nexus/notes.ts'
import { typeOf } from '../nexus/files.ts'
import { unzip } from '../nexus/archive.ts'
import { nexus, upload } from './client.ts'

export type Found = { path: string, file: () => Promise<Blob>, stamp?: string }
const LARGEST = 500e6, skip = (name: string) => /^(\.|~\$|desktop\.ini$|thumbs\.db$)/i.test(name) || name === 'node_modules' || name === '__MACOSX'
async function open(all: Found[]): Promise<Found[]> {
  const out: Found[] = []
  for (const f of all) {
    if (!/\.zip$/i.test(f.path)) { out.push(f); continue }
    const inner = unzip(new Uint8Array(await (await f.file()).arrayBuffer())).map(x => ({ path: x.path, file: async () => new Blob([await x.bytes()], { type: typeOf(x.path) }) }))
    out.push(...await open(inner)) // Notion puts a zip in a zip
  }
  return out
}
export const files = (list: Iterable<File>): Found[] => [...list].map(f => ({ path: f.webkitRelativePath || f.name, file: async () => f }))
/** What was let go of over the page: folders as such, when the browser can hold on to them. */
export async function dropped(data: DataTransfer): Promise<{ found: Found[], folder?: FileSystemDirectoryHandle }> {
  const items = [...data.items].filter(x => x.kind === 'file'), handles = items.map(x => (x as any).getAsFileSystemHandle?.() as Promise<FileSystemHandle | null> | undefined), entries = items.map(x => x.webkitGetAsEntry()).filter(Boolean)
  const only = handles.length === 1 ? await handles[0]?.catch(() => null) : undefined; if (only?.kind === 'directory') return { found: [], folder: only as FileSystemDirectoryHandle }
  const out: Found[] = [], walk = async (x: any): Promise<void> => {
    if (x.isFile) out.push({ path: x.fullPath.replace(/^\//, ''), file: () => new Promise((f, fail) => x.file(f, fail)) })
    else { const r = x.createReader(); for (;;) { const some: any[] = await new Promise((f, fail) => r.readEntries(f, fail)); if (!some.length) break; for (const s of some) if (!skip(s.name)) await walk(s) } }
  }
  for (const x of entries) await walk(x)
  return { found: out }
}
/** As many as still lie next to each other on a board. */
export const MANY = 100
/** Files by themselves belong where one is; a folder or an export is something of its own. */
export const isLoose = (found: Found[]) => found.length > 0 && found.length <= MANY && found.every(f => !f.path.includes('/') && !/\.zip$/i.test(f.path))
/** Whether files are something to import, rather than to put on a board one by one. */
export const isMany = (data: DataTransfer) => [...data.items].some(x => x.webkitGetAsEntry?.()?.isDirectory) || [...data.files].some(f => /\.zip$/i.test(f.name)) || [...data.files].length > MANY

type How = { at?: string, topics?: boolean, whole: boolean, folder?: string, quiet?: boolean, sure?: boolean, say?: (x: string) => void }
/** Makes an import the same as these files. The same ones again are the same import. */
export async function bring(kind: string, title: string, some: Found[], how: How): Promise<{ at: string, had: boolean, changed: number }> {
  const say = how.say ?? (() => {}), all = (await open(some)).filter(f => !f.path.split('/').some(skip)), page = (f: Found) => isNote(f.path) || /\.html?$/i.test(f.path)
  const notes = all.filter(page), others = all.filter(f => !page(f)); if (!all.length && !how.at) throw new Error('There is nothing in there')
  say('Seeing what is new'); for (let i = 0; i < all.length; i++) { const f = all[i]; if (!f.stamp) { const b = await f.file(); f.stamp = b instanceof File ? `${b.lastModified}:${b.size}` : `0:${b.size}:${page(f) ? (await b.text()).length : ''}` } }
  const got = await nexus.run('@public', 'sync', { at: how.at, kind, title, whole: how.whole, folder: how.folder, files: [...notes, ...others].map(f => [f.path, f.stamp!.startsWith('0:') ? '' : f.stamp!]) })
  if (!got.at) return { at: '', had: false, changed: 0 }
  const byPath = new Map(all.map(f => [f.path, f])), n = got.want.length; let batch: { path: string, stamp: string, text?: string }[] = [], size = 0, done = 0
  const send = async () => { if (batch.length) await nexus.run(got.at, 'take', { pages: batch }); batch = []; size = 0; say(`${done} of ${n} notes`) }
  for (const path of got.want) {
    const f = byPath.get(path)!, text = await (await f.file()).text(); done++
    if (text.length > 5e6) continue
    batch.push({ path, stamp: f.stamp!, text }); size += text.length; if (size > 2e6 || batch.length >= 200) await send()
  }
  await send()
  // Papers, books, images: everything else that is kept there.
  const shown = others.length ? await nexus.run(got.at, 'pictures', { files: others.map(f => [f.path, f.stamp!]) }) : []; done = 0
  for (const [path, id] of shown) {
    const f = byPath.get(path)!, blob = await f.file(), name = path.split('/').pop()!; say(`${++done} of ${shown.length} files`); if (blob.size > LARGEST) continue
    try { await upload(`${got.at}/pages/${id}/content/file`, blob.type ? blob : new Blob([blob], { type: typeOf(path) }), name); batch.push({ path, stamp: f.stamp! }) } catch {}
    if (batch.length >= 50) await nexus.run(got.at, 'take', { pages: batch }).then(() => { batch = [] })
  }
  if (batch.length) await nexus.run(got.at, 'take', { pages: batch })
  const changed = n + shown.length + got.gone
  if (changed || !how.quiet) await nexus.run(got.at, 'indexed', { topics: how.topics, sure: how.sure })
  return { at: got.at, had: got.had, changed }
}

// ---- Folders that are held on to ----
export const canLink = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window
export type Link = { at: string, name: string, handle: FileSystemDirectoryHandle, state: 'ask' | 'here' | 'busy' | 'gone', when: number }
/** By import. Which folders this browser holds is only in this browser. */
export const links = new Map<string, Link>()
const told = () => nexus.tell('links')
const db = <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((done, fail) => {
  const o = indexedDB.open('nexus', 1); o.onupgradeneeded = () => o.result.createObjectStore('folders', { keyPath: 'at' }); o.onerror = () => fail(o.error)
  o.onsuccess = () => { const r = f(o.result.transaction('folders', mode).objectStore('folders')); r.onsuccess = () => { done(r.result); o.result.close() }; r.onerror = () => { fail(r.error); o.result.close() } }
})
async function list(of: FileSystemDirectoryHandle): Promise<Found[]> {
  const out: Found[] = [], walk = async (dir: FileSystemDirectoryHandle, before: string): Promise<void> => {
    const some: Promise<void>[] = []
    for await (const [name, h] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
      if (skip(name)) continue; const path = before + name
      if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, path + '/')
      else some.push((h as FileSystemFileHandle).getFile().then(f => { out.push({ path, stamp: `${f.lastModified}:${f.size}`, file: () => (h as FileSystemFileHandle).getFile() }) }, () => {}))
    }
    await Promise.all(some)
  }
  await walk(of, ''); return out
}
/** A folder becomes an import that stays the same as it. */
export async function link(handle: FileSystemDirectoryHandle, topics: boolean, say: (x: string) => void): Promise<{ at: string, had: boolean, changed: number }> {
  let at: string | undefined; for (const x of links.values()) if (await x.handle.isSameEntry(handle)) at = x.at
  const got = await bring('obsidian', handle.name, await list(handle), { at, topics, whole: true, folder: handle.name, say })
  if (!got.at) { links.delete(at!); await db('readwrite', s => s.delete(at!)); return link(handle, topics, say) }
  links.set(got.at, { at: got.at, name: handle.name, handle, state: 'here', when: Date.now() }); await db('readwrite', s => s.put({ at: got.at, name: handle.name, handle })); watch(links.get(got.at)!); told(); return got
}
export async function unlink(at: string) { links.delete(at); told(); await db('readwrite', s => s.delete(at)) }
/** Looks at it again. Asking whether it may be read is only possible when someone just pressed something. */
export async function look(at: string, asked = false, sure = false): Promise<void> {
  const l = links.get(at); if (!l || l.state === 'busy' || !nexus.me || at.split('/')[0] !== nexus.me || nexus.state !== 'open') return
  const may = { mode: 'read' }, h = l.handle as any, is = asked ? await h.requestPermission(may) : await h.queryPermission(may)
  const state = (x: Link['state']) => { if (l.state !== x) { l.state = x; told() } }
  if (is !== 'granted') return state('ask')
  // One window does it.
  await navigator.locks.request('folder ' + at, { ifAvailable: true }, async lock => {
    if (!lock) return
    const was = l.state; if (asked) state('busy'); else l.state = 'busy'
    try {
      const got = await bring('obsidian', l.name, await list(l.handle), { at, whole: true, quiet: !asked, sure }); if (!got.at) return void unlink(at)
      l.when = Date.now(); l.state = was; state('here'); if (asked || got.changed) told()
    } catch (e) { l.state = 'busy'; state((e as Error).name === 'NotFoundError' ? 'gone' : 'here'); if (asked) nexus.say((l.state as string) === 'gone' ? `The folder ${l.name} isn't there any more` : (e as Error).message) }
  })
}
const watched = new WeakSet<object>(), soon = new Map<string, ReturnType<typeof setTimeout>>()
/** Told by the browser when something changes in it, where that exists. */
function watch(l: Link) {
  const Observer = (window as any).FileSystemObserver; if (!Observer || watched.has(l.handle)) return
  watched.add(l.handle); try { void new Observer(() => { clearTimeout(soon.get(l.at)); soon.set(l.at, setTimeout(() => void look(l.at), 1500)) }).observe(l.handle, { recursive: true }).catch(() => watched.delete(l.handle)) } catch {}
}
let on = false
/** From when someone is here: every folder they held on to, now and from time to time. */
export async function follow() {
  if (on || !canLink()) return; on = true
  for (const x of await db<any[]>('readonly', s => s.getAll()).catch(() => [])) links.set(x.at, { ...x, state: 'here', when: 0 })
  const all = () => { if (document.visibilityState === 'visible') for (const l of links.values()) void look(l.at).then(() => l.state === 'here' && watch(l)) }
  all(); told(); setInterval(all, 45_000); addEventListener('focus', all); document.addEventListener('visibilitychange', all)
}
