// What the server does by itself. A program either follows a pattern of locations (a page writes an import, the server
// sees it), or can be executed at a location. There are no other endpoints.
import type { Commit, Value } from '../ray/Graph.ts'
import type { Caller } from '../ray/Access.ts'
import type { Programs } from '../nexus/Nexus.ts'
import { ray as at, type Ray } from '../ray/Ray.ts'
import { Store } from './Store.ts'
import { log } from './config.ts'

export const store = new Store()
export const ray = <T = any>(location: string): Ray<T> => at<T>(store, location)

export type Context = { at: string, caller: Caller }
type Run = { [K in keyof Programs]: (context: Context, args: Parameters<Programs[K]>[0]) => ReturnType<Programs[K]> | Promise<ReturnType<Programs[K]>> }
export const programs: { [name: string]: (context: Context, args: any) => unknown } = {}
/** Executable at any location: it decides itself who may, with the caller's names. */
export const can = (these: Partial<Run>) => { Object.assign(programs, these) }

type Match = Record<string, string>
const following: { pattern: RegExp, run: (match: Match, commit: Commit) => unknown }[] = []
/** `@{player}/imports/{id}`; a last `**` is anything under it. */
export const when = (pattern: string, run: (match: Match, commit: Commit) => unknown) => {
  const source = pattern.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\/\\\*\\\*$/, '(?:/.*)?').replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')
  following.push({ pattern: new RegExp(`^${source}$`), run })
}
store.follow(commit => {
  for (const { pattern, run } of following) {
    const match = pattern.exec(commit.at)
    if (match) queueMicrotask(async () => { try { await run({ ...match.groups }, commit) } catch (e) { log('program at', commit.at, 'failed:', e) } })
  }
})

/** Runs after things have been quiet for a while, once per key. */
const waiting = new Map<string, NodeJS.Timeout>()
export const quiet = (key: string, ms: number, f: () => unknown) => {
  clearTimeout(waiting.get(key))
  waiting.set(key, setTimeout(async () => { waiting.delete(key); try { await f() } catch (e) { log(key, 'failed:', e) } }, ms))
}
/** One at a time per key. */
const lines = new Map<string, Promise<unknown>>()
export const inLine = <T>(key: string, f: () => Promise<T>): Promise<T> => {
  const next = (lines.get(key) ?? Promise.resolve()).catch(() => {}).then(f)
  lines.set(key, next.catch(() => {})); return next
}
export const text = (x: Value | undefined, max = 1e6) => typeof x === 'string' ? x.slice(0, max) : typeof x === 'number' ? String(x) : ''
