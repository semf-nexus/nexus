'use client'
import { useEffect, useState } from 'react'
import { NAME } from '../nexus/Nexus.ts'
import { go, nexus, useMe, usePath, useRay, useRun, useVersion } from './client.ts'
import { Avatar, Dialog, Go, Icon, Menu, picture, ago } from './ui.tsx'
import { Home } from './Home.tsx'
import { Profile } from './Profile.tsx'
import { Board } from './Board.tsx'
import { NotePage, ImportPage, ChannelPage } from './Notes.tsx'
import { ReadingPage } from './Reading.tsx'
import { SearchBox, SearchPage } from './Search.tsx'
import { Settings, Welcome } from './Settings.tsx'

export function App() {
  const path = usePath(), [ready, set] = useState(false)
  useVersion('~me')
  useEffect(() => {
    void nexus.start(); set(true)
    // A shared link: hold what it says, and take it out of the address.
    const take = () => { const key = /[#&]key=([\w-]+)/.exec(location.hash)?.[1]; if (key) { history.replaceState(null, '', location.pathname + location.search); nexus.run('@public', 'hold', { link: key }).catch(e => nexus.say(e.message)) } }
    take(); addEventListener('hashchange', take)
    if (/login=failed/.test(location.search)) { nexus.say('Logging in didn\'t work, try again'); go('/', true) }
    return () => removeEventListener('hashchange', take)
  }, [])
  useEffect(() => { if (nexus.pending && path !== '/welcome') go('/welcome', true) }, [path, nexus.pending])
  if (!ready || !path) return null
  return <><Page path={path} /><Status /></>
}
function Page({ path }: { path: string }) {
  const url = new URL(path, 'http://x'), parts = url.pathname.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x) } catch { return x } }), at = parts.join('/'), [first, kind] = parts
  useEffect(() => { if (!first) document.title = `${NAME} · SEMF` }, [first])
  if (!first) return <Home />
  if (first === 'welcome') return <Welcome />
  if (first === 'settings') return <Framed here="settings"><Settings /></Framed>
  if (first === 'reading') return <Framed here="reading"><ReadingPage /></Framed>
  if (first === 'search') return <Framed here="search"><SearchPage query={url.searchParams.get('q') ?? ''} /></Framed>
  if (first === '@semf' && kind === 'discord' && parts[2]) return <Framed here="discord"><ChannelPage at={parts.slice(0, 3).join('/')} from={url.searchParams.get('from') ?? (parts[3] === 'messages' ? parts[4] : undefined)} /></Framed>
  if (first.startsWith('@')) {
    if (kind === 'projects' && parts.length >= 3 && parts.length % 2) return <Board key={at} at={at} open={url.searchParams.get('at') ?? undefined} />
    if (kind === 'notes' && parts[3] === 'pages' && parts[4]) return <Framed at={first} here="note"><NotePage key={at} at={parts.slice(0, 5).join('/')} /></Framed>
    if (kind === 'notes' && parts[2]) return <Framed at={first} here="notes"><ImportPage key={at} at={parts.slice(0, 3).join('/')} /></Framed>
    return <Framed at={first}><Profile key={first} at={first} tab={kind ?? url.searchParams.get('tab') ?? ''} /></Framed>
  }
  return <Framed><div className="page"><h1>Nothing here</h1><p className="dim"><Go to="/" className="link">Back to the start</Go></p></div></Framed>
}
function Framed({ at, here, children }: { at?: string, here?: string, children: React.ReactNode }) { return <><Top crumbs={<>{at && <Go to={'/' + at}>{at}</Go>}{at && here && <span className="sep">/</span>}{here && <span className="here">{here}</span>}</>} />{children}</> }

export function Top({ crumbs, children }: { crumbs?: React.ReactNode, children?: React.ReactNode }) {
  const me = useMe(), [search, setSearch] = useState(false), [login, setLogin] = useState(false)
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setSearch(x => !x) } }; addEventListener('keydown', key); return () => removeEventListener('keydown', key) }, [])
  return <><header className="top"><Go to="/" className="mark" title="Back to the start"><img src="/logo/semf.white.svg" alt="SEMF" /><span className="word">{NAME}</span></Go><nav className="crumbs">{crumbs}</nav>
    <div className="side">{children}<button className="btn bare" title="Search or ask (Ctrl K)" aria-label="Search or ask" onClick={() => setSearch(true)}><Icon name="search" /></button><Go to="/reading" className="btn bare" title="What everyone reads"><Icon name="reading" /></Go>
      {me ? <Me me={me} /> : nexus.known && <button className="btn main" onClick={() => setLogin(true)}>Log in</button>}</div></header>
    {search && <SearchBox close={() => setSearch(false)} />}{login && <Login close={() => setLogin(false)} />}</>
}
function Me({ me }: { me: string }) {
  const it = useRay(me, 1), inbox = useRay(me + '/inbox', 2), all = inbox.each.by((n: any) => -(n.when.one ?? 0)), fresh = all.where((n: any) => n.seen.one !== true)
  const seen = () => nexus.commit(...fresh.values.map((n: any) => nexus.graph.set(n.$.at + '/seen', true)))
  return <><Menu title={`${fresh.count} new`} label={<span style={{ position: 'relative', display: 'grid' }}><Icon name="bell" />{fresh.count > 0 && <span className="dot">{Math.min(fresh.count, 99)}</span>}</span>}>
    <div style={{ width: 320, maxHeight: '60vh', overflow: 'auto' }}>{all.none && <div style={{ padding: 14 }} className="dimmer small">Follow people and projects, and what they do shows here.</div>}{all.first(60).map((n: any) => <Go key={n.$.id} to={'/' + (n.of.one?.['@'] ?? me)}><span className="grow" style={{ whiteSpace: 'normal' }}>{n.seen.one !== true && <span className="link">● </span>}{n.text.one}<span className="dimmer small"> {ago(n.when.one ?? 0)}</span></span></Go>).values}</div>
    {fresh.count > 0 && <><hr /><button onClick={seen}>Mark all as seen</button></>}</Menu>
    <Menu title="You" label={<Avatar src={picture(it.avatar.one, me + '/avatar')} name={String(it.name.one ?? me)} size={26} />}><Go to={'/' + me}>{me}</Go><Go to={`/${me}?tab=import`}><Icon name="import" /> Import</Go><Go to="/settings">Settings</Go><hr /><button onClick={async () => { await fetch('/logout', { method: 'POST' }); location.href = '/' }}>Log out</button></Menu></>
}
const COLORS: Record<string, string> = { google: '#fff', discord: '#5865f2', github: '#24292f', orcid: '#a6ce39' }
export function Login({ close }: { close: () => void }) {
  const { value } = useRun('@public', 'audience', {}), to = encodeURIComponent(location.pathname + location.search), [as, set] = useState('')
  return <Dialog title="Log in" close={close}>
    <div style={{ display: 'grid', gap: 8 }}>{value?.providers.map(p => <a key={p.id} className="btn" style={{ minHeight: 42, fontSize: 14, background: COLORS[p.id], borderColor: COLORS[p.id] === '#24292f' ? '#555' : COLORS[p.id], color: ['google', 'orcid'].includes(p.id) ? '#111' : '#fff' }} href={`/login/${p.id}?to=${to}`}>Continue with {p.name}</a>)}</div>
    {value && !value.providers.length && <p className="dim">No way of logging in is set up yet: see the README.</p>}
    <p className="small dimmer">Discord tells us your roles in the SEMF server, so that what is shared with SEMF is shared with you. You can link more accounts later.</p>
    {value?.dev && <form onSubmit={e => { e.preventDefault(); location.href = `/login/dev?as=${encodeURIComponent(as)}&groups=@semf,@semf.discord&to=${to}` }}><h3>In development: as anyone, in SEMF</h3><div className="flex"><input className="field" placeholder="ada" value={as} onChange={e => set(e.target.value)} /><button className="btn">Log in</button></div></form>}
  </Dialog>
}
function Status() {
  useVersion('~message'); useVersion('~state')
  return <>{nexus.state === 'closed' && <div className="offline" role="status">Not connected. What you do is kept on this page and sent once it is back</div>}{nexus.message && <div className="say" role="status">{nexus.message}</div>}</>
}
