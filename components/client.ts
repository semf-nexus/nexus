'use client'
// This page's instance: a mirror of what it may read, kept the same as the server's. What is assigned here is there at
// once, and sent; if the server refuses it, it is undone.
import { typeOf } from '../nexus/files.ts'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Graph, type Commit, type Entry, type Value } from '../ray/Graph.ts'
import { allows, mayCommit, type Caller } from '../ray/Access.ts'
import { WHO, join, uuid } from '../ray/Location.ts'
import { ray as rayAt, type Instance, type Ray } from '../ray/Ray.ts'
import type { Programs } from '../nexus/Nexus.ts'

export type Presence = { id: string, at: string, who: string, name: string, x: number, y: number, selected: string[], seen: number }
type Sessions = { welcome: (a: { handle: string, name: string, see: string, reading: string }) => { at: string }, hold: (a: { link: string }) => { ok: true } }
type All = Programs & Sessions
type Inverse = { at: string, add: Value[], remove: string[] }[]

class Client implements Instance {
  graph = new Graph()
  me?: string
  names: ReadonlySet<string> = new Set(['@public'])
  pending?: { name: string, handle?: string, avatar?: string, provider: string }
  state: 'connecting' | 'open' | 'closed' = 'connecting'
  people = new Map<string, Presence>()
  private socket?: WebSocket
  private watches = new Map<string, Map<number, number>>()
  private loaded = new Set<string>()
  private sent = new Map<string, { commit: Commit, inverse: Inverse }>()
  private answers = new Map<string, { done: (x: any) => void, fail: (e: Error) => void }>()
  private waiting: string[] = []
  private retry = 500
  private started = false

  // `~` names what is only here.
  tell(key: string) { this.graph.touch('~' + key) }
  get caller(): Caller { return { me: this.me, names: this.names } }
  may(at: string, method: '' | '=' | '&=' | '()' = '=') { return !!this.me && allows(this.graph, this.caller, at, method) }

  async start() {
    if (this.started) return
    this.started = true
    await this.connect()
    addEventListener('online', () => { if (this.state === 'closed') void this.connect() })
  }
  private async connect() {
    try {
      await fetch('/session')
      const socket = this.socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ray')
      socket.onmessage = e => { this.heard.push(e.data); if (!this.due) { this.due = true; const wait = Math.min(300, this.cost * 2) - (performance.now() - this.last); wait > 0 ? setTimeout(() => this.take(), wait) : this.take() } }
      socket.onclose = () => { this.take(); this.loaded.clear(); this.people.clear(); for (const x of this.answers.values()) x.fail(new Error('The connection was lost')); this.answers.clear(); this.again() }
      socket.onopen = () => {
        this.retry = 500; this.state = 'open'
        for (const [at, depths] of this.watches) socket.send(JSON.stringify({ watch: at, depth: Math.max(...depths.keys()) }))
        if (this.sent.size) socket.send(JSON.stringify({ commits: [...this.sent.values()].map(x => x.commit) }))
        for (const x of this.waiting.splice(0)) socket.send(x)
        this.tell('state')
      }
    } catch { this.again() }
  }
  private again() { if (this.state !== 'closed') { this.state = 'closed'; this.tell('state') } setTimeout(() => this.connect(), this.retry = Math.min(this.retry * 1.7, 15_000)) }
  private send(x: object) { const s = JSON.stringify(x); if (this.socket?.readyState === 1) this.socket.send(s); else this.waiting.push(s) }

  // What arrives while the page is still busy with what came before is taken in together, so that it is drawn once.
  private heard: string[] = []; private due = false; private cost = 0; private last = 0
  private take() {
    const all = this.heard, start = performance.now(); this.heard = []; this.due = false
    for (const x of all) this.hear(JSON.parse(x))
    // Including the drawing that follows from it.
    setTimeout(() => { this.last = performance.now(); this.cost = this.last - start }); this.last = performance.now()
  }
  private hear(m: any) {
    if ('me' in m) { this.me = m.me ?? undefined; this.names = new Set(m.names); this.pending = m.session?.pending; this.known = true; this.tell('me') }
    if (m.snapshot) {
      this.graph.replace(m.snapshot, m.depth, m.entries as [string, Entry][])
      for (const [[place], ...said] of (m.above ?? []) as [string, Entry][][]) this.graph.replace(place, 0, said)
      for (const { commit } of this.sent.values()) this.graph.apply({ ...commit, who: this.me })
      this.loaded.add(m.snapshot); this.tell('loaded/' + m.snapshot)
    }
    for (const c of (m.commits ?? []) as Commit[]) {
      const mine = this.sent.get(c.id)
      this.sent.delete(c.id)
      // What was removed here since stays removed.
      if (mine) { c.add = c.add?.filter(x => this.graph.at(c.at).some(e => e.id === x.id)); c.remove = []; c.drop = undefined }
      this.graph.apply(c)
      if (mine && !this.sent.size) this.tell('state')
    }
    if (m.ack && !m.reject) { for (const id of m.ack) this.sent.delete(id); this.tell('state') }
    if (m.reject) {
      for (const id of [...m.reject].reverse()) { const x = this.sent.get(id); if (x) { this.sent.delete(id); this.back(x.inverse) } }
      this.say(m.why)
    }
    if (m.answer) { const x = this.answers.get(m.answer); this.answers.delete(m.answer); m.error ? x?.fail(new Error(m.error)) : x?.done(m.value) }
    if (m.presence) { const p = m.presence; p.gone ? this.people.delete(p.id) : this.people.set(p.id, { ...p, seen: Date.now() }); this.tell('people') }
  }
  known = false
  get saving() { return this.sent.size > 0 }

  // ---- Following ----
  watch(at: string, depth: number) {
    let depths = this.watches.get(at)
    if (!depths) this.watches.set(at, depths = new Map())
    const before = Math.max(-1, ...depths.keys())
    depths.set(depth, (depths.get(depth) ?? 0) + 1)
    if (depth > before && this.socket?.readyState === 1) this.send({ watch: at, depth })
    return () => setTimeout(() => {
      const n = depths.get(depth)! - 1
      n ? depths.set(depth, n) : depths.delete(depth)
      if (depths.size || this.watches.get(at) !== depths) return
      this.watches.delete(at); this.loaded.delete(at)
      if (this.socket?.readyState === 1) this.send({ unwatch: at })
    }, 4000)
  }
  has(at: string) { return this.loaded.has(at) }
  /** Nothing asked for is still to come. */
  get idle() { return !this.answers.size && [...this.watches.keys()].every(x => this.loaded.has(x)) }

  // ---- Writing ----
  private done: Inverse[][] = []
  private undone: Inverse[][] = []
  private together = false
  commit(...commits: Commit[]) { this.step(commits) }
  /** Nothing someone did by hand, so nothing to take back: bringing notes in, having seen something. */
  quietly(...commits: Commit[]) { this.step(commits, 'none') }
  step(commits: Commit[], record: 'new' | 'undo' | 'redo' | 'none' = 'new') {
    if (!commits.length) return
    const refused = commits.find(c => !mayCommit(this.graph, this.caller, c))
    if (refused) return this.say(this.me ? 'You can\'t change this' : 'Log in to change things')
    const inverses = commits.map(commit => {
      const gone = this.graph.apply({ ...commit, who: this.me }), by = new Map<string, Value[]>()
      for (const { at, entry } of gone) by.set(at, [entry.value, ...by.get(at) ?? []])
      const inverse: Inverse = [...by].map(([at, add]) => ({ at, add, remove: at === commit.at ? commit.add?.map(x => x.id) ?? [] : [] }))
      if (!by.has(commit.at) && commit.add?.length) inverse.push({ at: commit.at, add: [], remove: commit.add.map(x => x.id) })
      this.sent.set(commit.id, { commit, inverse }); return inverse
    })
    // Who may see something is never changed back by accident: that is only undone along with what it was part of.
    if (record !== 'none' && (record !== 'new' || commits.some(c => !/\/(\.who|links|secret)(\/|$)/.test(c.at)))) {
      if (record === 'new') {
        // What happens at once was one thing to whoever did it.
        if (this.together) this.done.at(-1)!.push(...inverses); else { this.done.push(inverses); this.together = true; setTimeout(() => { this.together = false }) }
        this.undone = []; if (this.done.length > 300) this.done.shift()
      } else (record === 'undo' ? this.undone : this.done).push(inverses)
    }
    for (let i = 0; i < commits.length; i += 2000) if (this.socket?.readyState === 1) this.send({ commits: commits.slice(i, i + 2000) })
    this.tell('state')
  }
  private back(inverse: Inverse) { for (const { at, add, remove } of inverse) this.graph.apply({ id: uuid(), at, remove, add: add.map(value => ({ id: uuid(), value })), who: this.me }) }
  private turn(from: Inverse[][], as: 'undo' | 'redo') {
    const last = from.pop(); this.together = false
    if (last) this.step(last.flat().reverse().map(x => ({ id: uuid(), at: x.at, remove: x.remove, add: x.add.map(value => ({ id: uuid(), value })) })), as)
    return last?.flat()[0]?.at
  }
  /** Gives where it was. */
  undo() { return this.turn(this.done, 'undo') }
  redo() { return this.turn(this.undone, 'redo') }
  get can() { return { undo: this.done.length > 0, redo: this.undone.length > 0 } }

  // ---- Executing ----
  run<K extends keyof All>(at: string, run: K, args: Parameters<All[K]>[0] = {} as any): Promise<ReturnType<All[K]>> {
    const id = uuid()
    return new Promise((done, fail) => { this.answers.set(id, { done, fail }); this.send({ run, at, args, id }) })
  }
  present(at: string, x: number, y: number, selected: string[]) { if (this.socket?.readyState === 1) this.send({ presence: { at, x: Math.round(x), y: Math.round(y), selected } }) }
  /** Settles when everything written is with the server. */
  async settled() { while (this.sent.size) await new Promise(f => setTimeout(f, 50)) }

  message = ''
  say(text: string) { this.message = text; this.tell('message'); clearTimeout(this.quiet); this.quiet = setTimeout(() => { this.message = ''; this.tell('message') }, 4500) }
  private quiet?: ReturnType<typeof setTimeout>
}
export const nexus = new Client()
export const ray = <T = any>(at: string): Ray<T> => rayAt<T>(nexus, at)
if (typeof window !== 'undefined') (window as any).nexus = nexus

// ---- In components ----
export const useVersion = (key: string) => useSyncExternalStore(useMemo(() => f => nexus.graph.follow(key, f), [key]), () => nexus.graph.version(key), () => 0)
/** A location, followed this deep: the component is drawn again when anything there changes. */
export function useRay<T = any>(at: string, depth = 1): Ray<T> {
  useVersion(at || '~none')
  useEffect(() => at ? nexus.watch(at, depth) as unknown as () => void : undefined, [at, depth])
  return useMemo(() => ray<T>(at || '~none'), [at])
}
/** As it is held already, without asking for it. */
export function useHeld<T = any>(at: string): Ray<T> { useVersion(at || '~none'); return useMemo(() => ray<T>(at || '~none'), [at]) }
export const useLoaded = (at: string) => { useVersion('~loaded/' + at); return nexus.has(at) }
export const useMe = () => { useVersion('~me'); return nexus.me }
/** What a program gives back, again whenever what it depends on changes. */
export function useRun<K extends keyof Programs>(at: string | undefined, name: K, args: Parameters<Programs[K]>[0], on: unknown[] = []) {
  const [got, set] = useState<{ value?: Awaited<ReturnType<Programs[K]>>, error?: string, busy: boolean }>({ busy: true }), last = useRef(0), me = useMe()
  const again = () => {
    if (!at) return
    const n = ++last.current; set(x => ({ ...x, busy: true }))
    nexus.run(at, name, args as any).then(value => n === last.current && set({ value: value as any, busy: false }), e => n === last.current && set({ error: e.message, busy: false }))
  }
  useEffect(again, [at, name, me, JSON.stringify(args), ...on])
  return { ...got, again }
}

// ---- Who may ----
/** Adds who may. The first time something says so itself, it keeps who could already through what is above it. */
export function grant(at: string, who: Value, method: '' | '=' | '&=' = '') {
  const place = join(at, method, WHO), list: Commit[] = []
  if (!nexus.graph.has(place)) for (let x = at; x.includes('/');) {
    x = x.slice(0, x.lastIndexOf('/'))
    const said = nexus.graph.at(join(x, method, WHO))
    if (said.count) { for (const e of said) list.push(nexus.graph.add(place, e.value)); break }
  }
  const now = nexus.graph.at(place).where(e => e.value === '@none')
  if (now.count) list.push({ id: uuid(), at: place, remove: now.map(e => e.id).values.slice() })
  if (![...nexus.graph.at(place)].some(e => JSON.stringify(e.value) === JSON.stringify(who)) && !list.some(c => JSON.stringify(c.add?.[0]?.value) === JSON.stringify(who))) list.push(nexus.graph.add(place, who))
  nexus.commit(...list)
}
export async function upload(at: string, file: File | Blob, name = 'name' in file ? file.name : 'image.png') {
  await nexus.settled()
  const got = await fetch('/file/' + at.split('/').map(encodeURIComponent).join('/'), { method: 'POST', body: file, headers: { 'content-type': typeOf(name, file.type), 'x-name': encodeURIComponent(name) } })
  if (!got.ok) throw new Error(await got.text())
  return got.json() as Promise<import('../nexus/Nexus.ts').File>
}

/** How near one is to what is on the canvas, in steps. */
export const nearness = { z: 1 }
// ---- Where this page is ----
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') addEventListener('popstate', () => listeners.forEach(f => f()))
/** Whoever draws the canvas flies there, if it can; asking is done over wherever one is. */
export const travel: { to?: (path: string) => boolean, ask?: (text: string) => void, show?: (what: 'import' | 'settings', given?: any) => void, /** Adding what one read: outside of the shelf, which can go out of sight. */ read?: () => void, see?: (b: { x: number, y: number, w: number, h: number }) => void, near?: (e: Element) => void
  /** Files, onto the board one is at; or kept until one is at one's own. */
  put?: (files: File[], into: string) => boolean, waiting?: { files: File[], into: string }
  /** Where what is brought in goes: the project that is selected, or else where one is. */
  into?: () => string | undefined } = {}
export function go(to: string, replace = false) {
  if (!replace && to.startsWith('/search') && travel.ask) return travel.ask(new URL(to, 'http://x').searchParams.get('q') ?? '')
  // These aren't somewhere: they open over wherever one is.
  const over = nexus.me && /^\/(?:@[^/]+\/)?(import|settings)$/.exec(to)?.[1]
  if (!replace && over && travel.show) return travel.show(over as 'import' | 'settings')
  if (!replace && travel.to?.(to)) return
  step(to, replace)
}
export function step(to: string, replace = false) { history[replace ? 'replaceState' : 'pushState'](null, '', to); listeners.forEach(f => f()) }
export const usePath = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f) } }, () => location.pathname + location.search, () => '')
/** Only addresses a browser may safely open. */
export const safe = (x: unknown) => { if (typeof x !== 'string') return undefined; if (/^\/(?![\/\\])/.test(x)) return x; try { const u = new URL(x); return ['https:', 'http:', 'mailto:'].includes(u.protocol) ? u.href : undefined } catch { return undefined } }
export { uuid }
