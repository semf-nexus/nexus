'use client'
import { sha256 } from '../nexus/sha256.ts'
import { useState } from 'react'
import type { Value } from '../ray/Graph.ts'
import { said, who as whoOf } from '../ray/Access.ts'
import { WHO, join } from '../ray/Location.ts'
import { isRef } from '../ray/Ray.ts'
import { pageUrl } from '../nexus/Nexus.ts'
import { grant, nexus, ray, useHeld, useMe, useRay, useRun, useVersion } from './client.ts'
import { Dialog, Icon, Who } from './ui.tsx'

type Level = 'read' | 'comment' | 'edit'
const GROUPS: Record<string, [string, string]> = { '@public': ['Everyone', 'globe'], '@semf.discord': ['Everyone in the SEMF Discord', 'group'], '@semf': ['SEMF members', 'group'] }
const nameOf = (who: string) => GROUPS[who]?.[0] ?? (who.startsWith('@semf.') ? `SEMF · ${who.slice(6)}` : who)

/** Who may read, comment on, or change what is here. */
export function Share({ at, close, board }: { at: string, close: () => void, board?: boolean }) {
  useVersion(at); const me = useMe(), [find, set] = useState(''), [level, setLevel] = useState<Level>('read'), people = useRun('@public', 'people', { text: find })
  const it = useRay(at, 0), links = useRay(`${me}/links`, 2)
  const who = (method: '' | '=' | '&=', x = at) => (said(nexus.graph, x, method)?.who ?? [])
  const reading = [...who('')], editing = new Set([...who('=')].map(x => whoOf(x))), commenting = new Set([...who('&=', at + '/comments')].map(x => whoOf(x)))
  const all = [...new Map(reading.map(x => [whoOf(x), x])).values()].filter(x => !['@none', me].includes(whoOf(x)))
  const own = nexus.graph.has(join(at, WHO)), levelOf = (x: string): Level => editing.has(x) ? 'edit' : commenting.has(x) ? 'comment' : 'read'
  const places = (l: Level): [string, '' | '=' | '&='][] => [[at, ''], ...l === 'comment' ? [[at + '/comments', '&=']] as any : [], ...l === 'edit' ? [[at, '=']] as any : []]
  const take = (x: string) => nexus.commit(...[join(at, WHO), join(at, '=', WHO), join(at, 'comments', '&=', WHO)].flatMap(p => { const gone = nexus.graph.at(p).where(e => whoOf(e.value) === x); return gone.count ? [{ id: crypto.randomUUID(), at: p, remove: [...gone.map(e => e.id)] }] : [] }),
    ...nexus.graph.at(join(at, WHO)).every(e => whoOf(e.value) === x) && nexus.graph.has(join(at, WHO)) ? [nexus.graph.add(join(at, WHO), '@none')] : [])
  const give = (x: Value, l: Level) => { const name = whoOf(x); if (own && all.some(a => whoOf(a) === name)) for (const p of [join(at, '=', WHO), join(at, 'comments', '&=', WHO)]) { const gone = nexus.graph.at(p).where(e => whoOf(e.value) === name); if (gone.count) nexus.commit({ id: crypto.randomUUID(), at: p, remove: [...gone.map(e => e.id)] }) } for (const [p, m] of places(l)) grant(p, x, m) }

  // What a board shows keeps its own access: say so, rather than let others see empty cards.
  const shown = board ? [...new Set(ray(at).items.each.values.map((i: any) => i.of.one).filter(isRef).map((r: any) => r['@'] as string))].filter((x: any) => me && x.startsWith(me + '/')) as string[] : []
  const hidden = shown.filter(x => { const may = new Set([...said(nexus.graph, x)?.who ?? []].map(y => whoOf(y))); return all.some(a => !may.has(whoOf(a)) && !may.has('@public')) })

  const [days, setDays] = useState(30), [uses, setUses] = useState(0), [url, setUrl] = useState(''), [copied, setCopied] = useState(false)
  const make = async () => {
    const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_')
    const id = sha256(key).slice(0, 40)
    const it = ray(`${me}/links/${id}`)
    it.of.set({ '@': at }); it.edit.set(level === 'edit'); if (uses) it.uses.set(uses); if (days) it.until.set(Date.now() + days * 864e5)
    give(days ? { who: '#' + id, until: Date.now() + days * 864e5 } : { who: '#' + id }, level)
    // After the #: browsers don't send it anywhere.
    setUrl(`${location.origin}${pageUrl(at)}#key=${key}`); setCopied(false)
  }
  const Levels = ({ value, set, comments = board }: { value: Level, set: (x: Level) => void, comments?: boolean }) => <select className="field" aria-label="What they can do" style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }} value={value} onChange={e => set(e.target.value as Level)}><option value="read">can view</option>{comments && <option value="comment">can comment</option>}<option value="edit">can edit</option></select>
  const groups = ['@public', '@semf.discord', '@semf', ...[...nexus.names].filter(x => x.startsWith('@semf.') && x !== '@semf.discord')].filter(x => !all.some(a => whoOf(a) === x) && (!find || nameOf(x).toLowerCase().includes(find.toLowerCase()) || x.includes(find.toLowerCase())))
  void it
  return <Dialog title="Who may" close={close}>
    <div className="flex"><input autoFocus className="field grow" placeholder="Someone, or a group" value={find} onChange={e => set(e.target.value)} /><Levels value={level} set={setLevel} /></div>
    <div className="table" style={{ margin: '8px 0 0', maxHeight: 190, overflow: 'auto' }}>
      {groups.map(g => <button key={g} className="line" onClick={() => give(g, level)}><Icon name={GROUPS[g]?.[1] ?? 'group'} /><span className="name">{nameOf(g)}</span><span className="dimmer small right">{g}</span></button>)}
      {find && people.value?.filter(p => p.at !== me && !all.some(a => whoOf(a) === p.at)).map(p => <button key={p.at} className="line" onClick={() => { give(p.at, level); set('') }}><Who at={p.at} link={false} /><span className="dimmer small right">{p.at}</span></button>)}
    </div>
    <h3>{own ? 'Now' : all.length ? 'Now, from what it is in' : 'Now'}</h3>
    <div className="table"><div className="line">{me && <Who at={me} link={false} />}<span className="dimmer small right">owner</span></div>
      {all.map(x => { const name = whoOf(x), link = name.startsWith('#'), until = typeof x === 'object' && x && 'until' in x ? Number(x.until) : 0, info = link ? links[name.slice(1)] : undefined
        return <div key={name} className="line">{link ? <><Icon name="ref" /><span>Anyone with a link<span className="dimmer small"> {until ? until < Date.now() ? '· expired' : `· until ${new Date(until).toLocaleDateString()}` : ''}{info?.uses.one ? ` · ${info.uses.one} uses` : ''}</span></span></> : GROUPS[name] || name.startsWith('@semf') ? <><Icon name={GROUPS[name]?.[1] ?? 'group'} />{nameOf(name)}</> : <Who at={name} link={false} />}
          <span className="flex right">{own && !link ? <Levels value={levelOf(name)} set={l => give(x, l)} /> : <span className="small dim">can {levelOf(name) === 'read' ? 'view' : levelOf(name)}</span>}{own && <button className="btn bare bad" aria-label={`Remove ${nameOf(name)}`} onClick={() => { take(name); if (link) links[name.slice(1)].drop() }}><Icon name="close" /></button>}</span></div> })}</div>
    {!own && <p className="small dimmer">Changing this here makes it say so itself, apart from what it is in.</p>}
    {hidden.length > 0 && <div className="flex" style={{ marginTop: 14, padding: 10, border: '1px dashed var(--private)', borderRadius: 6 }}><span className="grow small">{hidden.length} {hidden.length === 1 ? 'thing' : 'things'} shown on this board can't be seen by everyone here.</span><button className="btn" onClick={() => hidden.forEach(x => all.forEach(a => grant(x, a)))}>Share those too</button></div>}
    <h3>Share with a link</h3>
    <div className="flex wrap"><span className="small dim">Whoever has it {level === 'read' ? 'can view' : level === 'edit' ? 'can edit, once logged in' : 'can comment, once logged in'},</span>
      <select className="field" aria-label="How long" style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }} value={days} onChange={e => setDays(+e.target.value)}><option value={1}>for a day</option><option value={7}>for a week</option><option value={30}>for a month</option><option value={0}>until removed</option></select>
      <select className="field" aria-label="How often" style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }} value={uses} onChange={e => setUses(+e.target.value)}><option value={0}>by anyone</option><option value={1}>by one person</option><option value={10}>by 10 people</option><option value={50}>by 50 people</option></select>
      <button className="btn main" onClick={make}>Make a link</button></div>
    {url && <div className="flex" style={{ marginTop: 10 }}><input className="field grow small" readOnly value={url} onFocus={e => e.target.select()} /><button className="btn" onClick={e => { const field = e.currentTarget.parentElement!.querySelector('input')!; field.select(); if (navigator.clipboard) void navigator.clipboard.writeText(url); else document.execCommand('copy'); setCopied(true) }}>{copied ? 'Copied' : 'Copy'}</button></div>}
    {url && <p className="small dimmer">It is shown only now: only its hash is kept.</p>}
  </Dialog>
}
export { useHeld }
