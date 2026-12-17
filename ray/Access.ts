// Who may: only *who*, at a location (Ray's Access.ray). What a location does not say, the one above it says, at the same
// method; above everything the policy, which is private: only the player whose location it is.
import type { Commit, Graph, Value } from './Graph.ts'
import { type Location, type Method, WHO, join, root, upwards, parent, name } from './Location.ts'
import { Many } from './Many.ts'

/** A caller is a superposition of names: `@ada`, the groups they are in, `@public`, the links they hold. Verified by the server. */
export type Caller = { me?: string, names: ReadonlySet<string> }
/** Who, optionally narrowed: `{until}` a time. */
export type Accessor = string | { who: string, until?: number }

export const SYSTEM = '@nexus'
export const system: Caller = { me: SYSTEM, names: new Set([SYSTEM]) }
/** Never read by anyone, the owner included: tokens. Only the server uses them. */
const SECRET = 'secret'
/** What a player can't say about themselves. */
const ISSUED = new Set(['accounts', 'handle', 'groups'])

export const who = (accessor: Value | Accessor): string =>
  typeof accessor === 'string' ? accessor : accessor && typeof accessor === 'object' && 'who' in accessor ? String(accessor.who) : ''
const holds = (accessor: Value, caller: Caller, now: number) => {
  const until = accessor && typeof accessor === 'object' && 'until' in accessor ? Number(accessor.until) : Infinity
  return caller.names.has(who(accessor)) && now < until
}

/** Where who may is said for this location: the nearest one above that says it. */
export function said(graph: Graph, at: Location, method: Method = ''): { at: Location, who: Many<Value> } | undefined {
  for (const x of upwards(at)) {
    const here = graph.at(join(x, method, WHO))
    if (here.count) return { at: x, who: here.map(e => e.value) }
  }
}
const secret = (at: Location) => at.split('/').includes(SECRET)
const isWho = (at: Location) => at.split('/').includes(WHO)
/** The value a `.who` location is about. */
const subject = (at: Location) => {
  let x = at.slice(0, at.indexOf('/' + WHO))
  while (['=', '&=', '()'].includes(name(x))) x = parent(x)
  return x
}

export function allows(graph: Graph, caller: Caller, at: Location, method: Method = '', now = Date.now()): boolean {
  if (caller.me === SYSTEM) return true
  if (secret(at)) return method === '=' && caller.me === root(at)
  if (isWho(at)) {
    if (method === '') return allows(graph, caller, subject(at), '', now)
    // Who may say who may: the owner, or who `x/.who/=` names. A writer can't share further.
    if (caller.me === root(at)) return true
    for (const x of upwards(subject(at))) {
      const here = graph.at(join(x, WHO, '=', WHO))
      if (here.count) return here.some(e => holds(e.value, caller, now))
    }
    return false
  }
  if (method !== '' && ISSUED.has(at.split('/')[1])) return false
  if (caller.me && caller.me === root(at)) return true
  return !!said(graph, at, method)?.who.some(x => holds(x, caller, now))
}

/** Everyone a value is visible to, as accessors, its owner included. */
export const readers = (graph: Graph, at: Location): Many<Value> =>
  new Many<Value>([root(at)]).and((said(graph, at)?.who ?? new Many()).where(x => !['@none', root(at)].includes(who(x))))

/** Who an accessor stands for: a player with the groups the server says they are in, a group, the public, a link. */
export function caller(graph: Graph, name: string): Caller {
  const names = new Set([name, '@public'])
  if (name === '@public' || name.startsWith('#')) return { names }
  if (name.startsWith('@semf')) { names.add('@semf.discord'); return { names } }
  for (const group of graph.at(`${name}/groups`)) names.add(String(group.value))
  return { me: name, names }
}
/** Data derived from something is seen by no one who couldn't see that something. */
export const visibleToAll = (graph: Graph, source: Location, audience: Many<Value>) =>
  audience.every(x => allows(graph, caller(graph, who(x)), source))

export function mayCommit(graph: Graph, caller: Caller, { at, drop }: Commit): boolean {
  if (caller.me === SYSTEM) return true
  if (!caller.me) return false
  const places = drop ? [...graph.walk(at)] : [at]
  return places.every(x => allows(graph, caller, x, '=') || (!isWho(x) && mayAdd(graph, caller, x)))
}
/** With only `x/&=` one adds to x, and changes what one added. */
function mayAdd(graph: Graph, caller: Caller, at: Location) {
  if (!allows(graph, caller, at, '&=')) return false
  const place = said(graph, at, '&=')!.at
  if (at === place) return graph.at(at).every(e => e.who === caller.me)
  const node = join(place, at.slice(place.length + 1).split('/')[0])
  return [...graph.walk(node)].every(x => graph.at(x).every(e => e.who === caller.me || e.who === SYSTEM))
}
