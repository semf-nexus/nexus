// Who someone is. Logging in only ever happens elsewhere (Google, Discord, …): there are no passwords and no email here.
// One player may have many accounts.
import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Caller } from '../ray/Access.ts'
import { caller as callerOf } from '../ray/Access.ts'
import { alone, anyone, config, log } from './config.ts'
import { json } from './net.ts'
import { ray, store, can, when } from './programs.ts'

type Account = { id: string, name: string, handle?: string, avatar?: string, groups?: string[] }
type Provider = { name: string, id?: string, secret?: string, authorize: string, token: string, scope: string, who: (token: any) => Promise<Account> }
const bearer = (t: any) => ({ headers: { authorization: `Bearer ${t.access_token}`, accept: 'application/json' } })
const env = process.env
export const providers: Record<string, Provider> = {
  google: {
    name: 'Google', id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET, scope: 'openid profile',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    who: async t => { const x = await json('https://openidconnect.googleapis.com/v1/userinfo', bearer(t)); return { id: x.sub, name: x.name, avatar: x.picture } },
  },
  discord: {
    name: 'Discord', id: env.DISCORD_CLIENT_ID, secret: env.DISCORD_CLIENT_SECRET, scope: 'identify',
    authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token',
    who: async t => { const x = await json('https://discord.com/api/v10/users/@me', bearer(t)); return { id: x.id, name: x.global_name ?? x.username, handle: x.username, avatar: x.avatar ? `https://cdn.discordapp.com/avatars/${x.id}/${x.avatar}.png?size=256` : undefined } },
  },
  github: {
    name: 'GitHub', id: env.GITHUB_CLIENT_ID, secret: env.GITHUB_CLIENT_SECRET, scope: 'read:user',
    authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token',
    who: async t => { const x = await json('https://api.github.com/user', bearer(t)); return { id: String(x.id), name: x.name ?? x.login, handle: x.login, avatar: x.avatar_url } },
  },
  orcid: {
    name: 'ORCID', id: env.ORCID_CLIENT_ID, secret: env.ORCID_CLIENT_SECRET, scope: '/authenticate',
    authorize: 'https://orcid.org/oauth/authorize', token: 'https://orcid.org/oauth/token',
    who: async t => ({ id: t.orcid, name: t.name ?? t.orcid }),
  },
}
export const available = () => Object.entries(providers).filter(([, p]) => p.id && p.secret).map(([id, p]) => ({ id, name: p.name }))

const hash = (x: string) => createHash('sha256').update(x).digest('hex')
export class Session {
  readonly id: string
  player?: string
  /** Links this browser was given. */
  holds: string[] = []
  /** Logged in somewhere, but not a player yet. */
  pending?: Account & { provider: string }
  constructor(id: string) { this.id = id }
  get caller(): Caller {
    const links = this.holds.map(x => '#' + x)
    if (!this.player) return { names: new Set(['@public', ...links]) }
    const { me, names } = callerOf(store.graph, this.player)
    return { me, names: new Set([...names, ...links]) }
  }
  save() { store.prepared('insert into sessions (id, player, holds, seen) values (?, ?, ?, ?) on conflict (id) do update set player = excluded.player, holds = excluded.holds, seen = excluded.seen').run(this.id, this.player ?? null, JSON.stringify(this.holds), Date.now()) }
}
const sessions = new Map<string, Session>()
store.prepared('delete from sessions where seen < ?').run(Date.now() - 60 * 864e5)

const cookie = (request: IncomingMessage) => /(?:^|;\s*)nexus=([\w-]{43})/.exec(request.headers.cookie ?? '')?.[1]
export function sessionOf(request: IncomingMessage): Session | undefined {
  const token = cookie(request)
  if (!token) return
  const id = hash(token)
  let session = sessions.get(id)
  if (!session) {
    const row = store.prepared('select * from sessions where id = ?').get(id) as any
    if (!row) return
    session = new Session(id); session.player = row.player ?? undefined; session.holds = JSON.parse(row.holds)
    sessions.set(id, session); session.save()
  }
  return session
}
export function open(response: ServerResponse, from?: Session): Session {
  const token = randomBytes(32).toString('base64url'), session = new Session(hash(token))
  if (from) { session.holds = from.holds; forget(from) }
  sessions.set(session.id, session); session.save()
  response.appendHeader('set-cookie', `nexus=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 86400}${config.url.startsWith('https:') ? '; Secure' : ''}`)
  return session
}
export function forget(session: Session) { sessions.delete(session.id); store.prepared('delete from sessions where id = ?').run(session.id) }

const going = new Map<string, { provider: string, verifier: string, session: string, to: string, until: number }>()
const local = (to: string | null) => to && /^\/(?![\/\\])[^\\\u0000-\u001f]*$/.test(to) ? to : '/'
const redirect = (response: ServerResponse, to: string) => { response.writeHead(302, { location: to, 'cache-control': 'no-store' }).end() }

/** `/login/{provider}` goes there, `/login/{provider}/back` comes back. */
export async function login(request: IncomingMessage, response: ServerResponse, url: URL) {
  const [, , id, back] = url.pathname.split('/')
  let session = sessionOf(request) ?? open(response)
  if (id === 'dev' && alone(request.headers)) {
    const handle = (url.searchParams.get('as') ?? '').toLowerCase()
    if (!handleOk(handle)) return redirect(response, '/')
    session = open(response, session)
    const known = playerOf('dev', handle), groups = (url.searchParams.get('groups') ?? '').split(',').filter(x => x.startsWith('@semf'))
    if (known) { session.player = known; say(known, groups) }
    else session.pending = { provider: 'dev', id: handle, name: handle[0].toUpperCase() + handle.slice(1), handle, groups }
    session.save()
    return redirect(response, known ? local(url.searchParams.get('to')) : '/welcome')
  }
  const provider = Object.hasOwn(providers, id) ? providers[id] : undefined
  if (!provider?.id || !provider.secret) { response.writeHead(404).end('That login is not set up'); return }
  const redirect_uri = `${config.url}/login/${id}/back`
  if (back !== 'back') {
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(32).toString('base64url')
    for (const [k, x] of going) if (x.until < Date.now()) going.delete(k)
    going.set(state, { provider: id, verifier, session: session.id, to: local(url.searchParams.get('to')), until: Date.now() + 6e5 })
    return redirect(response, `${provider.authorize}?${new URLSearchParams({
      client_id: provider.id, redirect_uri, response_type: 'code', scope: provider.scope, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    })}`)
  }
  const state = url.searchParams.get('state') ?? '', was = going.get(state), code = url.searchParams.get('code')
  going.delete(state)
  if (!was || was.provider !== id || was.session !== session.id || was.until < Date.now() || !code) return redirect(response, '/?login=failed')
  try {
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri, client_id: provider.id, client_secret: provider.secret, code_verifier: was.verifier }).toString()
    const token = await json(provider.token, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'content-length': String(Buffer.byteLength(body)) } })
    const account = await provider.who(token)
    if (!account.id) throw new Error('no id')
    const known = playerOf(id, account.id), me = session.player
    if (me) {
      // Already a player: this is one more account of theirs, unless it is someone else's.
      if (known && known !== me) return redirect(response, '/settings?login=taken')
      if (!known) link(me, id, account)
      return redirect(response, was.to)
    }
    session = open(response, session)
    if (known) session.player = known; else session.pending = { ...account, provider: id }
    session.save()
    redirect(response, known ? was.to : '/welcome')
  } catch (e) { log('login with', id, 'failed:', (e as Error).message); redirect(response, '/?login=failed') }
}

const playerOf = (provider: string, id: string) => (store.prepared('select player from accounts where provider = ? and id = ?').get(provider, id) as any)?.player as string | undefined
export const accountOf = (player: string, provider: string) => (store.prepared('select id from accounts where provider = ? and player = ?').get(provider, player) as any)?.id as string | undefined
export const playerWith = playerOf
function link(player: string, provider: string, account: Account) {
  store.prepared('insert into accounts (provider, id, player) values (?, ?, ?)').run(provider, account.id, player)
  ray(player).accounts[provider].set(account.handle ?? account.name)
  if (account.groups) say(player, account.groups)
}
/** The groups someone is in: said by the server, never by themselves. */
export function say(player: string, groups: string[]) {
  const now = store.graph.at(player + '/groups').map(e => String(e.value)).values
  for (const g of now) if (!groups.includes(g)) ray(player).groups.remove(g)
  for (const g of groups) ray(player).groups.add(g)
}

const RESERVED = /^(nexus|semf.*|public|none|everyone|here|me|local|private|npc|admin|anonymous|discord|google|github|orcid)$/
const handleOk = (x: string) => /^[a-z0-9][a-z0-9_-]{1,29}$/.test(x) && !RESERVED.test(x)

/** Who a session is now has changed: whatever it follows is told. */
export const changed: { f: (session: string) => void } = { f: () => {} }
export const session = {
  welcome(s: Session, a: { handle?: string, name?: string, see?: string, reading?: string }) {
    if (!s.pending) throw new Error('Log in first')
    const handle = String(a.handle ?? '').toLowerCase().replace(/^@/, '')
    if (!handleOk(handle)) throw new Error('A handle is 2 to 30 letters, digits, - or _')
    const me = '@' + handle
    if (store.graph.children(me).length) throw new Error(`${me} is taken`)
    const see = (x: unknown) => ['@public', '@semf.discord', '@semf'].includes(String(x)) ? String(x) : '@none'
    const player = ray(me)
    player.handle.set(handle)
    player.name.set(String(a.name || s.pending.name).slice(0, 100))
    if (s.pending.avatar) player.avatar.set(s.pending.avatar)
    for (const field of ['handle', 'name', 'avatar', 'about', 'sites']) player[field]['.who'].set(see(a.see))
    player.items['.who'].set(see(a.see))
    for (const field of ['reading', 'follows']) player[field]['.who'].set(see(a.reading))
    link(me, s.pending.provider, s.pending)
    s.player = me; s.pending = undefined; s.save()
    changed.f(s.id)
    return { at: me }
  },
  /** A link given to someone: from now on this browser holds it. It only says who may where the owner put its hash. */
  hold(s: Session, a: { link?: string }) {
    const key = String(a.link ?? '')
    if (!/^[\w-]{20,100}$/.test(key)) throw new Error('That is not a link')
    const id = hash(key).slice(0, 40)
    if (!s.holds.includes(id)) {
      const limit = limits.get(id)
      const used = (store.prepared('select count(*) n from uses where link = ?').get(id) as any).n
      const mine = store.prepared('select 1 from uses where link = ? and holder = ?').get(id, s.player ?? s.id)
      if (!mine && limit !== undefined && used >= limit) throw new Error('This link has been used as often as it may be')
      store.prepared('insert or ignore into uses (link, holder) values (?, ?)').run(id, s.player ?? s.id)
      s.holds = [...s.holds, id].slice(-100); s.save()
      changed.f(s.id)
    }
    return { ok: true }
  },
  whoami: (s: Session) => ({ me: s.player, pending: s.pending && { name: s.pending.name, handle: s.pending.handle, avatar: s.pending.avatar, provider: s.pending.provider } }),
}
/** How often a link may be used is kept where its owner made it: `@ada/links/{hash}/uses`. */
const limits = { get: (id: string): number | undefined => {
  for (const player of store.graph.children('')) { const n = store.graph.at(`${player}/links/${id}/uses`).one?.value; if (typeof n === 'number') return n }
} }

can({ audience: ({ caller }) => ({
  names: [...caller.names], providers: available(), dev: anyone, discord: !!(config.discord.token && config.discord.guild),
  model: { chat: config.model.url && config.model.chat || '', embed: config.model.embedUrl && config.model.embed || '' },
}) })
when('@{player}/groups', ({ player }) => { for (const s of sessions.values()) if (s.player === '@' + player) changed.f(s.id) })
