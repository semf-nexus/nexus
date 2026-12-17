'use client'
import { useEffect, useState } from 'react'
import { NAME } from '../nexus/Nexus.ts'
import { go, nexus, step, travel, useMe, usePath, useRay, useRun, useVersion } from './client.ts'
import { Avatar, Dialog, Go, Icon, Menu, picture, ago } from './ui.tsx'
import { Board } from './Board.tsx'
import { SearchBox } from './Search.tsx'
import { Settings, Welcome } from './Settings.tsx'
import { Import, type Given } from './Notes.tsx'
import { follow, links, look } from './sync.ts'
import { loadHome, route } from './board/spaces.ts'

/** There are no pages: an address is a place on the canvas. */
export function App() {
  const path = usePath(), [ready, set] = useState(false), [search, setSearch] = useState<string>(), [tool, setTool] = useState<'import' | 'settings'>(), [given, give] = useState<Given>()
  useVersion('~me'); const me = nexus.me, known = nexus.known
  useEffect(() => {
    void nexus.start(); set(true)
    // A shared link: hold what it says, and take it out of the address.
    const take = () => { const key = /[#&]key=([\w-]+)/.exec(location.hash)?.[1]; if (key) { history.replaceState(null, '', location.pathname + location.search); nexus.run('@public', 'hold', { link: key }).catch(e => nexus.say(e.message)) } }
    take(); addEventListener('hashchange', take)
    if (/login=failed/.test(location.search)) { nexus.say('Logging in didn\'t work, try again'); step('/', true) }
    if (/login=taken/.test(location.search)) { nexus.say('That account belongs to someone else here'); step('/settings', true) }
    travel.show = (what, x) => { give(x); setTool(what) }; travel.ask = setSearch; if (location.pathname === '/search') { setSearch(new URLSearchParams(location.search).get('q') ?? ''); step('/', true) }
    const key = (e: KeyboardEvent) => { const cmd = e.metaKey || e.ctrlKey, writing = (e.target as HTMLElement).closest?.('input:not([type=range], [type=checkbox], [type=file]), textarea, select, [contenteditable]'), open = !!document.querySelector('[aria-label=Search][role=dialog]')
      // Pressed again, the browser's own finding is what opens.
      if (cmd && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'f') ? !open : e.key === '/' && !cmd && !writing && !document.querySelector('.veil')) { e.preventDefault(); setSearch('') } else if (cmd && e.key === 'k') { e.preventDefault(); setSearch(undefined) }
    }; addEventListener('keydown', key)
    return () => { removeEventListener('hashchange', take); removeEventListener('keydown', key) }
  }, [])
  // Folders held on to are looked at from when someone is here.
  useEffect(() => { if (me) void follow() }, [me]); useVersion('~links'); const asks = [...links.values()].filter(l => l.state === 'ask' && l.at.startsWith(me + '/'))
  // The outermost Space, as this caller may see it, and again now and then.
  useEffect(() => { if (!known) return; const load = () => void loadHome().catch(() => {}); load(); const t = setInterval(load, 120_000); return () => clearInterval(t) }, [me, known])
  useEffect(() => { if (nexus.pending && path !== '/welcome') step('/welcome', true) }, [path, nexus.pending])
  // An address for these (where logging in comes back to) opens them over one's own place.
  useEffect(() => { const x = /^\/(?:(@[^/]+)\/)?(import|settings)$/.exec(path.split('?')[0]); if (!x || !known || (x[1] && x[1] !== me)) return; if (me) setTool(x[2] as 'import'); step(me ? '/' + me : '/', true) }, [path, me, known])
  if (!ready || !path || (path.startsWith('/settings') && !known)) return null
  const place = route(path) ?? { board: '' }
  return <><Board key={place.board} at={place.board} open={place.open} row={place.row} />{path === '/welcome' ? <Welcome /> : me && (!place.board || place.board.split('/')[0] === me) && <div className="controls">{asks.map(l => <button key={l.at} className="btn wide" title="Your browser asks again before it may be read" onClick={() => void look(l.at, true)}><Icon name="folder" />Sync {l.name}</button>)}<button className="btn" title="Settings" aria-label="Settings" onClick={() => setTool('settings')}><Icon name="settings" /></button><button className="btn main" onClick={() => setTool('import')}><Icon name="import" />Import</button></div>}
    {tool && me && <Dialog wide title={tool === 'import' ? 'Import' : 'Settings'} close={() => setTool(undefined)}><div className="sheet">{tool === 'import' ? <Import at={me} given={given} close={() => { setTool(undefined); give(undefined) }} /> : <Settings />}</div></Dialog>}{search !== undefined && <SearchBox key={'search ' + search} start={search} here={place.board} close={() => setSearch(undefined)} />}<Status /></>
}

export function Top({ crumbs, children }: { crumbs?: React.ReactNode, children?: React.ReactNode }) {
  const me = useMe(), [login, setLogin] = useState(false)
  return <><header className="top"><Go to="/" className="mark" title="See everything"><img src="/logo/semf.white.svg" alt="SEMF" /><span className="word">{NAME}</span></Go><nav className="crumbs">{crumbs}</nav>
    <div className="side">{children}<button className="btn bare" title="Search or ask (/ or Ctrl F)" aria-label="Search or ask" onClick={() => travel.ask?.('')}><Icon name="search" /></button>
      {me ? <Me me={me} /> : nexus.known && <button className="btn main" onClick={() => setLogin(true)}>Log in</button>}</div></header>
    {login && <Login close={() => setLogin(false)} />}</>
}
function Me({ me }: { me: string }) {
  const it = useRay(me, 1), inbox = useRay(me + '/inbox', 2), all = inbox.each.by((n: any) => -(n.when.one ?? 0)), fresh = all.where((n: any) => n.seen.one !== true)
  const seen = () => nexus.quietly(...fresh.values.map((n: any) => nexus.graph.set(n.$.at + '/seen', true)))
  return <><Menu title={`${fresh.count} new`} label={<span style={{ position: 'relative', display: 'grid' }}><Icon name="bell" />{fresh.count > 0 && <span className="dot">{Math.min(fresh.count, 99)}</span>}</span>}>
    <div style={{ width: 320, maxHeight: '60vh', overflow: 'auto' }}>{all.none && <div style={{ padding: 14 }} className="dimmer small">Follow people and projects, and what they do shows here.</div>}{all.first(60).map((n: any) => <Go key={n.$.id} to={'/' + (n.of.one?.['@'] ?? me)}><span className="grow" style={{ whiteSpace: 'normal' }}>{n.seen.one !== true && <span className="link">● </span>}{n.text.one}<span className="dimmer small"> {ago(n.when.one ?? 0)}</span></span></Go>).values}</div>
    {fresh.count > 0 && <><hr /><button onClick={seen}>Mark all as seen</button></>}</Menu>
    <Menu title="You" label={<Avatar src={picture(it.avatar.one, me + '/avatar')} name={String(it.name.one ?? me)} size={26} />}><Go to={'/' + me}><Icon name="group" /> Your place</Go><Go to={`/${me}/reading`}><Icon name="reading" /> Reading</Go><Go to={`/${me}/import`}><Icon name="import" /> Import</Go><Go to={`/${me}/settings`}><Icon name="settings" /> Settings</Go><hr /><button onClick={async () => { await fetch('/logout', { method: 'POST' }); location.href = '/' }}>Log out</button></Menu></>
}
const COLORS: Record<string, string> = { google: '#fff', discord: '#5865f2', github: '#24292f', orcid: '#a6ce39' }
export function Login({ close }: { close: () => void }) {
  const { value } = useRun('@public', 'audience', {}), to = encodeURIComponent(location.pathname + location.search), [as, set] = useState('')
  return <Dialog title="Log in" close={close}>
    <div style={{ display: 'grid', gap: 8 }}>{value?.providers.map(p => <a key={p.id} className="btn" style={{ minHeight: 42, fontSize: 14, background: COLORS[p.id], borderColor: COLORS[p.id] === '#24292f' ? '#555' : COLORS[p.id], color: ['google', 'orcid'].includes(p.id) ? '#111' : '#fff' }} href={`/login/${p.id}?to=${to}`}>Continue with {p.name}</a>)}</div>
    {value && !value.providers.length && !value.dev && <p className="dim">No way of logging in is set up yet: see the README.</p>}
    <p className="small dimmer">Discord tells us your roles in the SEMF server, so that what is shared with SEMF is shared with you. You can link more accounts later.</p>
    {value?.dev && <form onSubmit={e => { e.preventDefault(); location.href = `/login/dev?as=${encodeURIComponent(as)}&groups=@semf,@semf.discord&to=${to}` }}><h3>In development: as anyone, in SEMF</h3><div className="flex"><input className="field" placeholder="ada" value={as} onChange={e => set(e.target.value)} /><button className="btn">Log in</button></div></form>}
  </Dialog>
}
function Status() {
  useVersion('~message'); useVersion('~state')
  return <>{nexus.state === 'closed' && <div className="offline" role="status">Not connected. What you do is kept on this page and sent once it is back</div>}{nexus.message && <div className="say" role="status">{nexus.message}</div>}</>
}
