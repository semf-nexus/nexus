// The SEMF Discord: its roles say who is in which group, and what is said in its public channels can be searched and shown.
// Public is what everyone in the server sees; here it is seen by them only. Whoever doesn't want that says so with
// `/nexus forget`, or in their settings, and what they said is gone.
import { allows } from '../../ray/Access.ts'
import type { Channel, Message } from '../../nexus/Nexus.ts'
import type { Value } from '../../ray/Graph.ts'
import { config, log } from '../config.ts'
import { can, inLine, quiet, ray, store, text, when } from '../programs.ts'
import { accountOf, playerWith, say } from '../Auth.ts'
import { value } from './search.ts'

const { graph, db } = store, { token, guild, member: memberRole, days } = config.discord
const API = process.env.DISCORD_API ?? 'https://discord.com/api/v10', HOME = '@semf/discord'
db.exec('create table if not exists unheard (id text primary key)')
const heard = (id: string) => !store.prepared('select 1 from unheard where id = ?').get(id)

async function call(path: string, o: { method?: string, body?: object } = {}): Promise<any> {
  for (let tries = 0; ; tries++) {
    const got = await fetch(API + path, { method: o.method ?? 'GET', body: o.body && JSON.stringify(o.body), signal: AbortSignal.timeout(30_000), headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' } })
    if (got.status === 429 && tries < 8) { const { retry_after = 2 } = await got.json() as any; await new Promise(f => setTimeout(f, retry_after * 1000 + 100)); continue }
    if (!got.ok) throw Object.assign(new Error(`Discord answered ${got.status} to ${path}`), { status: got.status })
    return got.status === 204 ? null : got.json()
  }
}

// ---- Who is in which group ----
type Role = { id: string, name: string, color: number, position: number, permissions: string }
const roles = new Map<string, Role>(), members = new Map<string, { name: string, avatar?: string, roles: string[] }>()
const slug = (x: string) => x.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const groupsOf = (has: string[]) => [...new Set(['@semf.discord', ...!memberRole || has.includes(memberRole) ? ['@semf'] : [],
  ...has.flatMap(id => { const r = roles.get(id), s = r && slug(r.name); return s && s !== 'discord' && id !== guild ? [`@semf.${s}`] : [] })])]
const keep = (m: any) => members.set(m.user.id, { name: m.nick ?? m.user.global_name ?? m.user.username, avatar: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=80` : undefined, roles: m.roles })
async function groups(player: string) {
  const id = accountOf(player, 'discord')
  if (!id) return
  try { const m = await call(`/guilds/${guild}/members/${id}`); keep(m); say(player, groupsOf(m.roles)) }
  catch (e) { if ((e as any).status === 404) say(player, []); else log('discord groups:', (e as Error).message) }
}
const color = (has: string[]) => { const r = has.flatMap(x => roles.get(x) ?? []).filter(x => x.color).sort((a, b) => b.position - a.position)[0]; return r && '#' + r.color.toString(16).padStart(6, '0') }

// ---- What is said ----
const VIEW = 1n << 10n
const open = new Map<string, string>() // a channel or thread, to the channel it is kept under
const isPublic = (c: any) => {
  const o = c.permission_overwrites?.find((x: any) => x.id === guild)
  return !(BigInt(o?.deny ?? 0) & VIEW) && (!!(BigInt(o?.allow ?? 0) & VIEW) || !!(BigInt(roles.get(guild!)?.permissions ?? 0) & VIEW))
}
const categories = new Map<string, string>()
function channel(c: any): boolean {
  if (c.type === 4) { categories.set(c.id, c.name); return false }
  const thread = [10, 11, 12].includes(c.type), at = `${HOME}/${c.id}`
  if (![0, 5, 10, 11, 15].includes(c.type)) return false
  if (thread ? c.type === 12 || !open.has(c.parent_id) : !isPublic(c)) {
    open.delete(c.id)
    if (graph.has(at + '/name')) ray(at)['.who'].set('@none')
    return false
  }
  open.set(c.id, c.id)
  const it = ray<Channel>(at), put = (f: 'name' | 'topic' | 'category' | 'server', x: string) => { if (it[f].one !== x) it[f].set(x) }
  put('name', c.name); put('topic', c.topic ?? ''); put('server', guild!)
  put('category', thread ? value(`${HOME}/${c.parent_id}/name`)[0] ?? '' : categories.get(c.parent_id) ?? '')
  if (graph.at(at + '/.who').one?.value !== '@semf.discord') ray(at)['.who'].set('@semf.discord')
  return c.type !== 15
}
const cdn = (x: any) => typeof x === 'string' && /^https:\/\//.test(x) ? x : undefined
function message(m: any) {
  if (!open.has(m.channel_id) || ![0, 19, 20].includes(m.type ?? 0) || !m.author || !heard(m.author.id) || m.webhook_id && !m.content) return
  const at = `${HOME}/${m.channel_id}/messages/${m.id}`, known = members.get(m.author.id), has = m.member?.roles ?? known?.roles ?? []
  // What was passed on is what it was, and what isn't text says what it is.
  const on = m.message_snapshots?.[0]?.message, files = [...m.attachments ?? [], ...on?.attachments ?? []], embeds = [...m.embeds ?? [], ...on?.embeds ?? []]
  const also = [on && (on.content ? on.content.split('\n').map((x: string) => '> ' + x).join('\n') : files.length || embeds.length ? '*Forwarded*' : '*A forwarded message*'), ...(m.sticker_items ?? on?.sticker_items ?? []).map((x: any) => `*Sticker: ${x.name}*`), m.poll && `**${m.poll.question?.text ?? 'Poll'}**\n${(m.poll.answers ?? []).map((x: any) => `• ${x.poll_media?.text ?? ''}`).join('\n')}`]
  const said: Message = {
    text: [m.content, ...also].filter(Boolean).join('\n'), id: m.author.id, when: Date.parse(m.timestamp), by: m.member?.nick ?? known?.name ?? m.author.global_name ?? m.author.username,
    avatar: m.author.avatar ? `https://cdn.discordapp.com/avatars/${m.author.id}/${m.author.avatar}.png?size=80` : undefined, color: color(has),
    edited: m.edited_timestamp ? Date.parse(m.edited_timestamp) : undefined, reply: m.message_reference?.message_id,
    files: files.length ? files.map((f: any) => ({ name: f.filename, url: cdn(f.url) ?? '', type: f.content_type, width: f.width, height: f.height })) : undefined,
    embeds: embeds.length ? embeds.slice(0, 4).map((e: any) => ({ title: e.title, url: cdn(e.url), text: e.description?.slice(0, 1000), image: cdn(e.image?.proxy_url ?? e.thumbnail?.proxy_url), site: e.provider?.name ?? e.author?.name, color: e.color ? '#' + e.color.toString(16).padStart(6, '0') : undefined })) : undefined,
    reactions: m.reactions?.length ? m.reactions.map((r: any) => ({ emoji: r.emoji.id ? `:${r.emoji.name}:` : r.emoji.name, count: r.count })) : undefined,
    mentions: m.mentions?.length ? Object.fromEntries(m.mentions.map((u: any) => [u.id, members.get(u.id)?.name ?? u.global_name ?? u.username])) : undefined,
  }
  const plain = JSON.parse(JSON.stringify(said)) as Value
  if (JSON.stringify(graph.at(at).one?.value) !== JSON.stringify(plain)) { store.commit(graph.set(at, plain)); changed(m.channel_id) }
}
const order = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
/** What was said up to now: from the latest back to where it was known to be whole, so nothing said in between is missed. */
async function backfill(id: string) {
  const at = `${HOME}/${id}`, upto = text(graph.at(at + '/upto').one?.value), least = Date.now() - days * 864e5
  try {
    let before = '', newest = ''
    for (;;) {
      const got = await call(`/channels/${id}/messages?limit=100${before ? `&before=${before}` : ''}`) as any[], ids = got.map(x => x.id as string).sort(order), here = new Set(ids)
      got.forEach(message)
      // What was removed meanwhile is removed here.
      const last = before || ids.at(-1) || ''; if (last) for (const x of graph.children(at + '/messages')) if (!here.has(x) && order(x, last) < 0 && (got.length < 100 || order(x, ids[0]) > 0)) store.forget(`${at}/messages/${x}`)
      newest ||= ids.at(-1) ?? ''; before = ids[0]
      if (got.length < 100 || upto && order(before, upto) <= 0 || Date.parse(got.at(-1).timestamp) < least) break
    }
    if (newest && newest !== upto) ray(at).upto.set(newest)
  } catch (e) { log(`discord channel ${id}:`, (e as Error).message) }
}
/** Says that something is different there, to whoever is looking at it. */
const changed = (id: string) => quiet('discord ' + id, 250, () => { if (graph.has(`${HOME}/${id}/name`)) ray(`${HOME}/${id}`).changed.set(Date.now()) })

// Discord's addresses of files work for a day: then a new one is asked for.
const renewed = new Map<string, string>(), until = (url: string) => { const x = /^https:\/\/(?:cdn|media)\.discordapp\.(?:com|net)\/.*[?&]ex=([0-9a-f]+)/.exec(url)?.[1]; return x ? parseInt(x, 16) * 1000 : /^https:\/\/(cdn|media)\.discordapp\.(com|net)\/(ephemeral-)?attachments\//.test(url) ? 0 : Infinity }
async function renew(all: Message[]): Promise<Message[]> {
  const good = (url: string) => until(url) > Date.now() + 6e5, now = (url: string) => good(url) ? url : renewed.get(url) ?? url
  const old = token ? [...new Set(all.flatMap(m => [...(m.files ?? []).map(f => f.url), ...(m.embeds ?? []).flatMap(e => e.image ?? [])]))].filter(x => x && !good(now(x))) : []
  if (renewed.size > 5000) renewed.clear()
  for (let i = 0; i < old.length; i += 50) try { const got = await call('/attachments/refresh-urls', { method: 'POST', body: { attachment_urls: old.slice(i, i + 50) } }); for (const x of got.refreshed_urls ?? []) if (x.refreshed) renewed.set(x.original, x.refreshed) } catch (e) { log('discord files:', (e as Error).message); break }
  return all.map(m => ({ ...m, files: m.files?.map(f => ({ ...f, url: now(f.url) })), embeds: m.embeds?.map(e => e.image ? { ...e, image: now(e.image) } : e) }))
}

function forget(id: string, stop: boolean) {
  if (!stop) return void store.prepared('delete from unheard where id = ?').run(id)
  store.prepared('insert or ignore into unheard (id) values (?)').run(id)
  for (const c of graph.children(HOME)) for (const m of graph.children(`${HOME}/${c}/messages`)) { const at = `${HOME}/${c}/messages/${m}`; if ((graph.at(at).one?.value as any)?.id === id) store.forget(at) }
}

// ---- The connection ----
let wait = 1000
function connect(resume?: { url: string, session: string, at: number }) {
  const socket = new WebSocket(`${resume?.url ?? process.env.DISCORD_GATEWAY ?? 'wss://gateway.discord.gg'}/?v=10&encoding=json`)
  let at = resume?.at ?? 0, beat: NodeJS.Timeout | undefined, heardBack = true, now = resume
  const send = (op: number, d: unknown) => socket.readyState === 1 && socket.send(JSON.stringify({ op, d }))
  socket.onmessage = ({ data }) => {
    const { op, d, s, t } = JSON.parse(String(data))
    if (s) { at = s; if (now) now.at = s }
    if (op === 10) {
      beat = setInterval(() => { if (!heardBack) return socket.close(4000); heardBack = false; send(1, at || null) }, d.heartbeat_interval)
      // Guilds, members, messages, and what is in them.
      if (resume) send(6, { token, session_id: resume.session, seq: resume.at })
      else send(2, { token, intents: 1 | 1 << 1 | 1 << 9 | 1 << 15, properties: { os: 'linux', browser: 'nexus', device: 'nexus' } })
    } else if (op === 11) heardBack = true
    else if (op === 1) send(1, at || null)
    else if (op === 7) socket.close(4000)
    else if (op === 9) { now = undefined; socket.close(4000) }
    else if (op === 0) try { event(t, d); if (t === 'READY') { now = { url: d.resume_gateway_url, session: d.session_id, at }; wait = 1000 } } catch (e) { log('discord', t, e) }
  }
  socket.onerror = () => {}
  socket.onclose = ({ code }) => {
    clearInterval(beat)
    if ([4004, 4010, 4011, 4012, 4013].includes(code)) return log(`discord refused the bot (${code}): check its token`)
    if (code === 4014) return log('discord refused the bot: turn on "Server Members Intent" and "Message Content Intent" in its settings')
    setTimeout(() => connect([4007, 4009].includes(code) ? undefined : now), wait = Math.min(wait * 2, 60_000))
  }
}
function event(t: string, d: any) {
  if (t === 'READY') void call(`/applications/${d.application.id}/guilds/${guild}/commands`, { method: 'PUT', body: [{ name: 'nexus', description: 'What SEMF\'s project board keeps of what you say', options: [
    { type: 1, name: 'forget', description: 'Remove everything you said, and don\'t keep what you say' }, { type: 1, name: 'remember', description: 'Keep what you say from now on' }] }] as any }).catch(e => log(e.message))
  if (t === 'INTERACTION_CREATE' && d.data?.name === 'nexus') {
    const stop = d.data.options?.[0]?.name === 'forget'; forget(d.member?.user.id ?? d.user.id, stop)
    void call(`/interactions/${d.id}/${d.token}/callback`, { method: 'POST', body: { type: 4, data: { flags: 64, content: stop ? 'Everything you said is removed, and nothing you say is kept.' : 'What you say in public channels is kept from now on.' } } }).catch(e => log(e.message))
  }
  if ((d?.guild_id ?? d?.id) !== guild) return
  if (t === 'GUILD_CREATE') {
    for (const r of d.roles) roles.set(r.id, r)
    const channels = [...d.channels].sort((a, b) => Number(b.type === 4) - Number(a.type === 4))
    const read = [...channels, ...d.threads ?? []].filter(channel).sort((a, b) => order(b.last_message_id ?? '0', a.last_message_id ?? '0')).map(c => c.id)
    void inLine('discord', async () => {
      try { for (let after = '0'; ;) { const some = await call(`/guilds/${guild}/members?limit=1000&after=${after}`) as any[]; some.forEach(keep); if (some.length < 1000) break; after = some.at(-1).user.id } } catch (e) { log((e as Error).message) }
      for (const [id, m] of members) { const p = playerWith('discord', id); if (p) say(p, groupsOf(m.roles)) }
      for (const id of read) await backfill(id)
      log(`discord: ${read.length} public channels read`)
    })
  }
  if (t === 'GUILD_ROLE_CREATE' || t === 'GUILD_ROLE_UPDATE') { roles.set(d.role.id, d.role); void everyone() }
  if (t === 'GUILD_ROLE_DELETE') { roles.delete(d.role_id); void everyone() }
  if (t === 'GUILD_MEMBER_ADD' || t === 'GUILD_MEMBER_UPDATE') { keep(d); const p = playerWith('discord', d.user.id); if (p) say(p, groupsOf(d.roles)) }
  if (t === 'GUILD_MEMBER_REMOVE') { members.delete(d.user.id); const p = playerWith('discord', d.user.id); if (p) say(p, []) }
  if (t === 'CHANNEL_CREATE' || t === 'CHANNEL_UPDATE' || t === 'THREAD_CREATE') { const was = open.has(d.id); if (channel(d) && !was) void inLine('discord', () => backfill(d.id)) }
  if (t === 'CHANNEL_DELETE' || t === 'THREAD_DELETE') { open.delete(d.id); store.commit(graph.drop(`${HOME}/${d.id}`)) }
  if (t === 'MESSAGE_CREATE' || t === 'MESSAGE_UPDATE' && d.author) message(d)
  if (t === 'MESSAGE_DELETE') { store.forget(`${HOME}/${d.channel_id}/messages/${d.id}`); changed(d.channel_id) }
  if (t === 'MESSAGE_DELETE_BULK') { for (const id of d.ids) store.forget(`${HOME}/${d.channel_id}/messages/${id}`); changed(d.channel_id) }
}
const everyone = async () => { for (const p of graph.children('')) if (accountOf(p, 'discord')) { const m = members.get(accountOf(p, 'discord')!); if (m) say(p, groupsOf(m.roles)) } }

if (token && guild) {
  connect()
  when('@{p}/accounts/discord', ({ p }) => groups('@' + p))
  setInterval(async () => { for (const p of graph.children('')) await groups(p) }, 3_600_000).unref()
} else log('discord: not set up (DISCORD_BOT_TOKEN, DISCORD_GUILD_ID)')

can({
  channels: ({ caller }) => graph.children(HOME).map(c => `${HOME}/${c}`).filter(c => graph.has(c + '/name') && allows(graph, caller, c + '/name')).map(at => ({ at, name: value(at + '/name')[0], category: value(at + '/category')[0] ?? '' })),
  chat: async ({ at, caller }, a) => {
    const link = /discord(?:app)?\.com\/channels\/(\d+)\/(\d+)(?:\/(\d+))?/.exec(text(a.url)), home = link ? `${HOME}/${link[2]}` : at
    if (!home.startsWith(HOME + '/') || !graph.has(home + '/name') || !allows(graph, caller, home + '/messages')) throw new Error('That conversation isn\'t here, or you can\'t see it')
    const all = graph.children(home + '/messages').sort(order), from = link?.[3] ?? a.from, count = Math.min(Math.max(1, Number(a.count) || 15), 300)
    // From where it is asked, or else the latest.
    const from_ = from ? all.findIndex(x => order(x, from) >= 0) : -1, i = from_ < 0 ? Math.max(0, all.length - count) : from_, some = all.slice(i, i + count)
    const messages = some.flatMap(id => { const m = graph.at(`${home}/messages/${id}`).one?.value as Message | undefined; return m ? [{ ...m, reply: m.reply && quote(home, m.reply) }] : [] })
    return { channel: home, name: value(home + '/name')[0], first: some[0] ?? '', last: some.at(-1) ?? '', earlier: i > 0 ? all[Math.max(0, i - count)] : undefined, later: all[i + count], messages: await renew(messages) }
  },
  heard: ({ caller }, a) => {
    const id = caller.me && accountOf(caller.me, 'discord')
    if (id && a.stop !== undefined) forget(id, !!a.stop)
    return { linked: !!id, heard: !!id && heard(id) }
  },
})
const quote = (home: string, id: string) => { const m = graph.at(`${home}/messages/${id}`).one?.value as Message | undefined; return m ? `${m.by}: ${m.text.slice(0, 120)}` : undefined }
