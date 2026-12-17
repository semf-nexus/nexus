'use client'
import { useState } from 'react'
import { commits, ref } from '../ray/Ray.ts'
import type { Player } from '../nexus/Nexus.ts'
import { go, nexus, ray, safe, upload, uuid, useLoaded, useMe, useRay, useRun } from './client.ts'
import { Access, Avatar, Edit, Go, Icon, Tags, picture } from './ui.tsx'
import { Markdown } from './Markdown.tsx'
import { Share } from './Share.tsx'
import { Shelf } from './Reading.tsx'
import { Import, Imports } from './Notes.tsx'

export function newProject(at: string, title = 'Untitled', more: Record<string, any> = {}) {
  const p = `${at}/projects/${uuid().slice(0, 12)}`
  nexus.commit(...commits(nexus.graph, p, { title, ...more })); return p
}
export function Follow({ at }: { at: string }) {
  const me = useMe(), it = useRay(me ? me + '/follows' : '', 0), on = !!me && it.all.some((x: any) => x?.['@'] === at), { value, again } = useRun(at, 'followers', {})
  if (me === at) return value?.length ? <span className="small dim">{value.length} {value.length === 1 ? 'follower' : 'followers'}</span> : null
  return <button className={'btn' + (on ? ' on' : '')} disabled={!me} title={me ? undefined : 'Log in to follow'} onClick={() => { on ? it.remove(ref(at)) : it.add(ref(at)); setTimeout(again, 400) }}>{on ? 'Following' : 'Follow'}{value?.length ? ` · ${value.length}` : ''}</button>
}
export function Profile({ at, tab }: { at: string, tab: string }) {
  const it = useRay<Player>(at, 1), me = useMe(), own = me === at, projects = useRay(at + '/projects', 2), loaded = useLoaded(at)
  useRay(at + '/reading', 2); useRay(own ? at + '/notes' : '', 2)
  const [share, setShare] = useState<string>()
  if (loaded && !it.name.one) return <div className="page"><h1>Nobody here</h1><p className="dim">There is no {at}, or they don't show themselves to you.</p></div>
  const name = String(it.name.one ?? ''), all = projects.each.where((p: any) => p.title.one).by((p: any) => -(p.title.$.entries.one?.when ?? 0)), drafts = all.where((p: any) => p.draft.one === true), done = all.where((p: any) => p.draft.one !== true)
  const put = (field: 'name' | 'about' | 'sites') => (x: string) => x ? it[field].set(x) : it[field].remove()
  const tabs: [string, string][] = [['', `Projects ${done.count || ''}`], ['reading', 'Reading'], ...own ? [['notes', 'Notes'], ['import', 'Import']] as [string, string][] : []]
  return <div className="page"><div className="profile">
    <aside className="card">
      <label style={{ cursor: own ? 'pointer' : 'default', display: 'inline-block' }} title={own ? 'Change your picture' : undefined}><Avatar src={picture(it.avatar.one, at + '/avatar')} name={name || at} size={190} />{own && <input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void upload(at + '/avatar', f).catch(x => nexus.say(x.message)) }} />}</label>
      <Edit className="" value={name} set={put('name')} may={own}><h1>{name}</h1></Edit><div className="handle">{at}</div>
      <div className="flex wrap" style={{ marginBottom: 14 }}><Follow at={at} /></div>
      <Edit value={it.about.one ?? ''} set={put('about')} may={own} many placeholder="Say something about yourself"><Markdown text={it.about.one ?? ''} /></Edit>
      <div style={{ marginTop: 14 }}><Edit value={it.sites.one ?? ''} set={put('sites')} may={own} many placeholder="Your sites, one per line">{(it.sites.one ?? '').split('\n').filter(x => safe(x)).map(x => <div key={x} className="cut small"><a className="link" href={safe(x)} target="_blank" rel="noopener noreferrer me">{x.replace(/^https?:\/\/(www\.)?/, '')}</a></div>)}</Edit></div>
      <Related at={at} />
    </aside>
    <main>
      <nav className="tabs">{tabs.map(([id, label]) => <Go key={id} to={id ? `/${at}/${id}` : '/' + at} className={(tab === 'projects' ? '' : tab) === id ? 'on' : ''}>{label}</Go>)}</nav>
      {tab === 'reading' ? <Shelf at={at} /> : tab === 'notes' && own ? <Imports at={at} /> : tab === 'import' && own ? <Import at={at} /> : <>
        {own && <div className="flex" style={{ marginBottom: 12 }}><button className="btn main" onClick={() => go('/' + newProject(at))}><Icon name="plus" /> New project</button><Go to={`/${at}/import`} className="btn"><Icon name="import" /> Make projects from notes you have</Go></div>}
        {drafts.count > 0 && <><h2 style={{ marginTop: 10 }}>Suggested from your notes <span className="dimmer" style={{ fontWeight: 'normal' }}>only you see these</span></h2><div className="table">{drafts.map((p: any) => <Line key={p.$.id} at={p.$.at} own={own} draft />).values}</div><h2>Projects</h2></>}
        {done.none ? loaded && <div className="none">{own ? 'No projects yet. Each one is a Space: a board without end.' : 'No projects you can see.'}</div> : <div className="table">{done.map((p: any) => <Line key={p.$.id} at={p.$.at} own={own} share={() => setShare(p.$.at)} />).values}</div>}
      </>}
    </main>
  </div>{share && <Share at={share} board close={() => setShare(undefined)} />}</div>
}
export function keep(at: string) {
  const g = nexus.graph, title = g.at(at + '/title').one?.value ?? 'Untitled', who = g.at(at + '/.who').where(e => e.value === '@none')
  nexus.commit(g.remove(at + '/draft'), ...who.count ? [g.remove(at + '/.who', '@none')] : [], { ...g.set(at + '/title', title) })
}
function Line({ at, own, draft, share }: { at: string, own: boolean, draft?: boolean, share?: () => void }) {
  const p = ray(at)
  return <Go to={'/' + at} className="line"><span className="link" style={{ display: 'grid', width: 18 }}><Icon name="space" /></span><span className="grow"><span className="name">{p.title.one}</span>{p.about.one && <span className="dimmer small cut" style={{ display: 'block' }}>{p.about.one}</span>}</span>
    <span className="flex hide" style={{ gap: 4 }}>{p.tags.all.distinct.first(3).map((t: string) => <span key={t} className="tag">{t}</span>).values}</span>
    {draft ? <span className="flex" onClick={e => { e.preventDefault(); e.stopPropagation() }}><button className="btn" onClick={() => keep(at)}>Keep</button><button className="btn bad" onClick={() => p.drop()}>Discard</button></span> : own && <Access at={at} open={share} />}</Go>
}
function Related({ at }: { at: string }) {
  const { value } = useRun(at, 'related', {})
  return value?.length ? <><h2>Thinks about similar things</h2>{value.slice(0, 6).map(p => <Go key={p.at} to={'/' + p.at} className="flex" style={{ padding: '5px 0' }}><Avatar src={p.avatar} name={p.name} size={26} /><span className="grow cut">{p.name}{p.shared.length > 0 && <span className="dimmer small"> · also read {p.shared[0]}{p.shared.length > 1 ? ` +${p.shared.length - 1}` : ''}</span>}</span></Go>)}</> : null
}
export { Tags }
