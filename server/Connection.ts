// One open page. It follows locations, and is sent what its caller may read of them, as it changes.
import { allows, mayCommit, system, who } from '../ray/Access.ts'
import type { Commit, Entry } from '../ray/Graph.ts'
import { WHO, depth, join, parent, under, upwards, valid } from '../ray/Location.ts'
import { sessionOf, session as sessionRuns, changed, type Session } from './Auth.ts'
import { log } from './config.ts'
import { programs, store } from './programs.ts'
import type { Socket } from './Socket.ts'

const connections = new Set<Connection>()
const COSTLY: Record<string, number> = { ask: 6, answer: 6, import: 10, boards: 10, work: 1, search: 1, preview: 1 }
const ANYONE = new Set(['search', 'map', 'people', 'related', 'readers', 'audience', 'backlinks', 'chat', 'channels', 'followers'])

export class Connection {
  readonly id = crypto.randomUUID().slice(0, 8)
  private watches = new Map<string, number>()
  private budget = 60; private refilled = Date.now()
  private presence?: { at: string }
  private socket: Socket
  session: Session
  constructor(socket: Socket, session: Session) {
    this.socket = socket; this.session = session
    connections.add(this)
    socket.onmessage = text => { try { this.receive(JSON.parse(text)) } catch (e) { log('connection:', (e as Error).message); socket.close(1003) } }
    socket.onclose = () => { connections.delete(this); clearTimeout(this.soon); if (this.presence) this.tell(this.presence.at, { presence: { id: this.id, gone: true } }) }
    this.hello()
  }
  get caller() { return this.session.caller }
  send(message: object) { this.flush(); this.socket.send(JSON.stringify(message)) }
  /** What changes at about the same time is sent together, and before anything that is sent after it. */
  private held: Commit[] = []
  private soon?: NodeJS.Timeout
  private flush() { clearTimeout(this.soon); this.soon = undefined; if (!this.held.length) return; const commits = this.held; this.held = []; this.socket.send(JSON.stringify({ commits })) }
  private change(commit: Commit) { this.held.push(commit); if (this.held.length >= 3000) this.flush(); else this.soon ??= setTimeout(() => this.flush(), this.held.length > 40 ? 150 : 12) }
  hello() { this.send({ me: this.session.player ?? null, names: [...this.caller.names], session: sessionRuns.whoami(this.session) }) }

  private receive(m: any) {
    if (valid(m.watch)) { if (this.watches.size < 6000) { this.watches.set(m.watch, Math.min(Number(m.depth) || 0, 48)); this.snapshot(m.watch) } }
    else if (typeof m.unwatch === 'string') this.watches.delete(m.unwatch)
    else if (Array.isArray(m.commits)) this.commit(m.commits)
    else if (typeof m.run === 'string') void this.run(m)
    else if (m.presence && valid(m.presence.at)) this.present(m.presence)
  }
  snapshot(at: string) {
    const max = this.watches.get(at)
    if (max === undefined) return
    const caller = this.caller, entries: [string, Entry][] = []
    for (const x of store.graph.walk(at, max)) if (allows(store.graph, caller, x)) for (const e of store.graph.at(x)) entries.push([x, e])
    // What is said above it about who may, so that a page knows what it can do here.
    const above: [string, Entry][][] = []
    if (allows(store.graph, caller, at)) for (const x of upwards(parent(at))) for (const m of ['', '=', '&='] as const) { const place = join(x, m, WHO); above.push([[place, null as any], ...store.graph.at(place).map(e => [place, e] as [string, Entry])]) }
    this.send({ snapshot: at, depth: max, entries, above })
  }
  /** Who may has changed here: what is followed around it is sent again, which takes away what may no longer be read. */
  again(around?: string) { for (const at of this.watches.keys()) if (!around || under(at, around) || under(around, at)) this.snapshot(at) }

  private commit(list: any[]) {
    if (list.length > 5000) return this.send({ reject: list.map(x => x?.id), why: 'Too much at once' })
    const refused: string[] = [], why = new Set<string>()
    const caller = this.caller
    // One by one: what one commit does may be why the next one is allowed, or isn't.
    for (const c of list) {
      const problem = wrong(c) ?? (mayCommit(store.graph, caller, c) ? undefined : caller.me ? 'You can\'t change this' : 'Log in to change things')
      if (problem) { if (c?.id) refused.push(String(c.id)); why.add(problem) }
      else store.commit({ id: c.id, at: c.at, add: c.add?.map((x: any) => ({ id: x.id, value: x.value })), remove: c.remove, drop: c.drop ? true : undefined, who: caller.me })
    }
    if (refused.length) this.send({ reject: refused, why: [...why].join('. ') })
    this.send({ ack: list.map(c => c?.id) })
  }
  follow(commit: Commit & { unsaid?: boolean }) {
    const near = [...this.watches].some(([at, max]) => (under(commit.at, at) && depth(commit.at, at) <= max) || (commit.drop && under(at, commit.at)))
    if (near && allows(store.graph, this.caller, commit.at)) this.change(commit)
    if (commit.unsaid || commit.at.split('/').includes(WHO)) this.again(commit.at.split('/' + WHO)[0].replace(/\/(=|&=|\(\))$/, ''))
  }
  private async run({ run, at, args, id }: any) {
    const now = Date.now()
    this.budget = Math.min(60, this.budget + (now - this.refilled) / 1000); this.refilled = now
    try {
      const own = Object.hasOwn(sessionRuns, run) ? (sessionRuns as any)[run] : undefined
      const cost = own ? 3 : COSTLY[run] ?? 0.2
      if (this.budget < cost) throw new Error('Too many at once, try again in a moment')
      this.budget -= cost
      if (own) { const answer = own(this.session, args ?? {}); return this.send({ answer: id, value: answer }) }
      if (!Object.hasOwn(programs, run) || !valid(at)) throw new Error('There is no such program')
      if (!ANYONE.has(run) && !this.session.player) throw new Error('Log in first')
      this.send({ answer: id, value: await programs[run]({ at, caller: this.caller }, args ?? {}) ?? null })
    } catch (e) { this.send({ answer: id, error: (e as Error).message }) }
  }
  /** A person's place is there for whoever sees them. */
  private sees(at: string) { return allows(store.graph, this.caller, at) || (!at.includes('/') && allows(store.graph, this.caller, at + '/name')) }
  private present({ at, x, y, selected }: any) {
    if (!this.sees(at)) return
    if (this.presence && this.presence.at !== at) this.tell(this.presence.at, { presence: { id: this.id, gone: true } })
    this.presence = { at }
    const me = this.session.player
    this.tell(at, { presence: { id: this.id, at, who: me ?? '', name: me ? store.graph.at(me + '/name').one?.value ?? me : 'A visitor', x: Number(x), y: Number(y), selected: Array.isArray(selected) ? selected.slice(0, 50).map(String) : [] } })
  }
  private tell(at: string, message: object) {
    for (const c of connections) if (c !== this && c.watches.has(at) && c.sees(at)) c.send(message)
  }
}

const isId = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 64
export function wrong(c: any): string | undefined {
  if (!c || !isId(c.id) || !valid(c.at)) return 'That is not a commit'
  if (c.add !== undefined && (!Array.isArray(c.add) || c.add.length > 1000 || !c.add.every((x: any) => x && isId(x.id) && x.value !== undefined))) return 'That is not a commit'
  if (c.remove !== undefined && (!Array.isArray(c.remove) || !c.remove.every(isId))) return 'That is not a commit'
  if (JSON.stringify(c.add ?? []).length > 2e6) return 'That is too large'
  if (c.at.endsWith('/' + WHO) && (c.add ?? []).some((x: any) => !/^[@#][^\s\/]{1,100}$/.test(who(x.value)))) return 'That is not someone'
}

store.follow(commit => { for (const c of connections) c.follow(commit) })
changed.f = id => { for (const c of connections) if (c.session.id === id) { c.hello(); c.again() } }
/** Time passing can end an access: what is followed is looked at again now and then. */
setInterval(() => { for (const c of connections) if (c.session.holds.length) c.again() }, 5 * 60_000).unref()
export { sessionOf, system }
