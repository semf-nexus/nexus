'use client'
import { useEffect, useState } from 'react'
import { NAME } from '../nexus/Nexus.ts'
import { go, nexus, safe, useMe, useRay, useRun, useVersion } from './client.ts'
import { Access, Avatar, Icon } from './ui.tsx'
import { Share } from './Share.tsx'
import { localModel } from './Search.tsx'

const SEE: [string, string][] = [['@public', 'Everyone'], ['@semf.discord', 'People in the SEMF Discord'], ['@none', 'Only me']]
export function Welcome() {
  useVersion('~me'); const p = nexus.pending, [handle, setHandle] = useState(''), [name, setName] = useState(''), [see, setSee] = useState('@public'), [reading, setReading] = useState('@semf.discord'), [error, setError] = useState('')
  useEffect(() => { if (p) { setName(p.name); setHandle((p.handle ?? p.name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9_-]+/g, '').slice(0, 30)) } }, [p?.name])
  useEffect(() => { if (nexus.known && !p && nexus.me) go('/' + nexus.me, true) })
  const Choose = ({ value, set }: { value: string, set: (x: string) => void }) => <select className="field" value={value} onChange={e => set(e.target.value)}>{SEE.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
  return <div className="page" style={{ maxWidth: 480 }}><img src="/logo/semf.white.svg" alt="SEMF" width={84} /><h1 style={{ marginTop: 16 }}>Welcome to {NAME}</h1>{p ? <form onSubmit={e => { e.preventDefault(); nexus.run('@public', 'welcome', { handle, name, see, reading }).then(x => go('/' + x.at, true), x => setError(x.message)) }}>
    <div className="flex" style={{ margin: '20px 0' }}><Avatar src={safe(p.avatar)} name={name || '?'} size={56} /><span className="dim small">You logged in with {p.provider}.</span></div>
    <label className="row">Name<input className="field" required value={name} onChange={e => setName(e.target.value)} /></label>
    <label className="row">Handle: where your place is. It can't be changed later<input className="field" required pattern="[a-z0-9][a-z0-9_\-]{1,29}" value={handle} onChange={e => setHandle(e.target.value.toLowerCase())} /></label>
    <label className="row">Who sees you here: your name, picture and what you say about yourself<Choose value={see} set={setSee} /></label><label className="row">Who sees what you read, and who you follow<Choose value={reading} set={setReading} /></label>
    <p className="small dim">Everything else (projects, notes) is private until you share it.</p>{error && <p className="bad-text">{error}</p>}<button className="btn main" style={{ minHeight: 38 }}>Begin</button></form> : nexus.known && <p className="dim">Log in first, from the start.</p>}</div>
}
export function Settings() {
  const me = useMe(), it = useRay(me ?? '', 2), { value } = useRun('@public', 'audience', {}), heard = useRun(me ? '@public' : undefined, 'heard', {}), [share, setShare] = useState<string>(), own = localModel(), [url, setUrl] = useState(own?.url ?? 'http://localhost:11434/v1'), [model, setModel] = useState(own?.model ?? ''), [on, setOn] = useState(!!own)
  useEffect(() => { if (/login=taken/.test(location.search)) { nexus.say('That account belongs to someone else here'); go('/settings', true) } }, [])
  if (!me) return <div className="page"><h1>Settings</h1><p className="dim">Log in first.</p></div>
  const linked = it.accounts.each.map((x: any) => x.$.id).values
  return <div className="page" style={{ maxWidth: 720 }}><h1>Settings</h1><h2>Accounts</h2><div className="table">{it.accounts.each.map((x: any) => <div key={x.$.id} className="line"><span className="name">{x.$.id}</span><span className="dim">{x.one}</span></div>).values}{value?.providers.filter(p => !linked.includes(p.id)).map(p => <a key={p.id} className="line" href={`/login/${p.id}?to=/settings`}><Icon name="plus" /><span>Link {p.name}{p.id === 'discord' && <span className="dimmer small"> · gets you what is shared with SEMF</span>}</span></a>)}</div>
    <h2>Groups you are in</h2><div className="flex wrap">{it.groups.all.map((g: string) => <span key={g} className="tag">{g}</span>).values}{it.groups.all.none && <span className="dim small">None. Roles in the SEMF Discord give them.</span>}</div>
    <h2>Who sees</h2><div className="table">{[['name', 'You: your name'], ['avatar', 'Your picture'], ['about', 'What you say about yourself'], ['reading', 'What you read'], ['follows', 'Who you follow']].map(([f, label]) => <div key={f} className="line"><span className="grow">{label}</span><Access at={`${me}/${f}`} open={() => setShare(`${me}/${f}`)} /></div>)}</div>
    <h2>Discord</h2>{heard.value?.linked ? <><p className="small dim">What you say in public channels of the SEMF Discord can be found by others in that server.</p><button className="btn" onClick={() => nexus.run('@public', 'heard', { stop: heard.value!.heard }).then(heard.again)}>{heard.value.heard ? 'Remove what I said, and keep nothing' : 'Keep what I say again'}</button></> : <p className="small dim">Link Discord above to choose whether what you say there is kept. Without an account here, <code>/nexus forget</code> does the same in Discord.</p>}
    <h2>Your own model</h2><p className="small dim">Answer questions with a model on this computer (Ollama, LM Studio, llama.cpp). The server only finds the passages; your question and its answer are put together here. For Ollama, start it with <code>OLLAMA_ORIGINS={typeof location === 'undefined' ? '' : location.origin}</code>.</p>
    <div className="flex wrap"><input className="field" style={{ width: 260 }} aria-label="Where it is" value={url} onChange={e => setUrl(e.target.value)} /><input className="field" style={{ width: 190 }} placeholder="model name" value={model} onChange={e => setModel(e.target.value)} /><button className={'btn' + (on ? ' on' : '')} disabled={!model} onClick={() => { if (on) localStorage.removeItem('model'); else localStorage.setItem('model', JSON.stringify({ url, model })); setOn(!on) }}>{on ? 'In use. Stop' : 'Use it'}</button></div><p className="small dimmer">The server's: {value?.model.chat || 'no language model'} · search by {value?.model.embed || 'words only'}</p>
    <h2>Your data</h2><button className="btn" onClick={async () => { const at = me; const stop = nexus.watch(at, 48); await new Promise(f => setTimeout(f, 2500)); const out: Record<string, unknown> = {}; for (const x of nexus.graph.walk(at)) out[x] = nexus.graph.at(x).map(e => e.value).values; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' })); a.download = `${at.slice(1)}.json`; a.click(); stop() }}>Download everything</button>
    {share && <Share at={share} close={() => setShare(undefined)} />}</div>
}
