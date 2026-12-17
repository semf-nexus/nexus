'use client'
// Things one uses, on the canvas: who someone is, what they read, a note. Each is as tall as what is
// in it: one moves the canvas, not a list inside it.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NAME, type Player } from '../../nexus/Nexus.ts'
import { go, nexus, safe, upload, useLoaded, useMe, usePath, useRay, useRun } from '../client.ts'
import { Avatar, Edit, Go, Icon, picture } from '../ui.tsx'
import { Markdown } from '../Markdown.tsx'
import { Shelf, Everyone } from '../Reading.tsx'
import { ChannelPage, ImportInfo, NotePage } from '../Notes.tsx'
import { Follow } from './projects.tsx'
import { measured } from './spaces.ts'
import type { View } from './geometry.ts'

export const PANELS: Record<string, [string, string]> = { about: ['group', 'About'], reading: ['reading', 'Reading'], everyone: ['reading', 'What everyone reads'], discord: ['chat', 'Discord'], info: ['note', 'Import'], page: ['note', 'Note'], bring: ['import', 'Import'] }

export function Panel({ v, px, board }: { v: View, px: number, board: string }) {
  const box = useRef<HTMLDivElement>(null), near = px > 150, name = v.text
  useLayoutEffect(() => { const e = box.current; if (!e || name === 'bring' || name === 'logo') return; const f = () => measured(name === 'page' ? v.at + '~' : v.at, e.offsetHeight); f(); const o = new ResizeObserver(f); o.observe(e); return () => o.disconnect() }, [near, v.at, name])
  if (name === 'logo') return <div className="centre"><img src="/logo/semf.white.svg" alt="Society for Multidisciplinary and Fundamental Research" draggable={false} /><h1>{NAME}</h1></div>
  if (name === 'bring') return <div className="bring"><button className="btn main" onClick={() => go(`/${board}/import`)}><Icon name="import" />Import</button><span>From Obsidian, Notion, GitHub, a website or files</span></div>
  const [icon, title] = PANELS[name] ?? ['note', '']
  // Too small to read: what it is, as large as fits.
  if (!near) return <div className="panel far"><Icon name={icon} /><span>{title}</span></div>
  return <div ref={box} className={'panel ' + name}>{inside(name, board, v)}</div>
}
function inside(name: string, board: string, v: View): ReactNode {
  switch (name) {
    case 'about': return <About at={board} />
    case 'reading': return <><h1>Reading</h1><Shelf at={board} /></>
    case 'everyone': return <Everyone />
    case 'discord': return <Channels />
    case 'info': return <ImportInfo at={board} />
    case 'page': return v.of ? <NotePage key={v.of} at={v.of} /> : null
  }
  return null
}
/** One's own is changed by pressing it. */
function Picture({ at, src, name, own }: { at: string, src?: string, name: string, own: boolean }) {
  const input = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false)
  const change = async (f?: File) => { if (!f) return; setBusy(true); try { await upload(at + '/avatar', await square(f), f.name) } catch (e) { nexus.say((e as Error).message) } setBusy(false) }
  if (!own) return <Avatar src={src} name={name} size={84} />
  return <><button className={'portrait' + (busy ? ' busy' : '')} title="Change your picture" aria-label="Change your picture" disabled={busy} onClick={() => { input.current!.value = ''; input.current!.click() }}><Avatar src={src} name={name} size={84} /><span><Icon name="draw" /></span></button>
    <input ref={input} type="file" accept="image/*" hidden onChange={e => void change(e.target.files?.[0])} /></>
}
/** The middle of it, no larger than it is ever shown. */
async function square(f: File): Promise<Blob> {
  const image = await createImageBitmap(f).catch(() => undefined); if (!image) throw new Error('That isn\'t a picture this browser can read')
  const s = Math.min(image.width, image.height), c = document.createElement('canvas'); c.width = c.height = Math.min(512, s)
  c.getContext('2d')!.drawImage(image, (image.width - s) / 2, (image.height - s) / 2, s, s, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('That picture could not be read')), 'image/png'))
}
function About({ at }: { at: string }) {
  const it = useRay<Player>(at, 1), own = useMe() === at, name = String(it.name.one ?? ''), loaded = useLoaded(at), { value: related } = useRun(at, 'related', {})
  const put = (field: 'name' | 'about' | 'sites') => (x: string) => x ? it[field].set(x) : it[field].remove()
  return <><div className="face"><Picture at={at} src={picture(it.avatar.one, at + '/avatar')} name={name || at} own={own} />
      <div className="grow"><Edit value={name} set={put('name')} may={own}><h1>{loaded || name ? name : ''}</h1></Edit><div className="dim">{at}</div></div></div>
    <div style={{ margin: '4px 0 12px' }}><Follow at={at} /></div>
    <Edit value={it.about.one ?? ''} set={put('about')} may={own} many placeholder="Say something about yourself"><Markdown text={it.about.one ?? ''} /></Edit>
    <div style={{ marginTop: 12 }}><Edit value={it.sites.one ?? ''} set={put('sites')} may={own} many placeholder="Your sites, one per line">{(it.sites.one ?? '').split('\n').filter(x => safe(x)).map(x => <div key={x} className="cut small"><a className="link" href={safe(x)} target="_blank" rel="noopener noreferrer me">{x.replace(/^https?:\/\/(www\.)?/, '')}</a></div>)}</Edit></div>
    {!!related?.length && <><h2>Thinks about similar things</h2>{related.slice(0, 5).map(p => <Go key={p.at} to={'/' + p.at} className="flex" style={{ padding: '5px 0' }}><Avatar src={p.avatar} name={p.name} size={26} /><span className="grow cut">{p.name}{p.shared.length > 0 && <span className="dimmer small"> · also read {p.shared[0]}{p.shared.length > 1 ? ` +${p.shared.length - 1}` : ''}</span>}</span></Go>)}</>}</>
}
function Channels() {
  const path = usePath(), at = /^\/(@semf\/discord\/[^/?]+)(?:\/messages\/([^/?]+))?/.exec(decodeURIComponent(path)), { value } = useRun('@public', 'channels', {})
  const from = new URL(path || '/', 'http://x').searchParams.get('from') ?? at?.[2]
  return <><h1>Discord</h1><div className="flex wrap" style={{ margin: '4px 0 14px' }}>{value?.map(c => <Go key={c.at} to={'/' + c.at} className={'btn' + (at?.[1] === c.at ? ' on' : '')}># {c.name}</Go>)}</div>
    {at ? <ChannelPage key={at[1] + from} at={at[1]} from={from} /> : <p className="dim">{value?.length ? 'Choose a channel. What is shown here is what everyone in the SEMF Discord can see there.' : 'Nothing from Discord you can see.'}</p>}</>
}
