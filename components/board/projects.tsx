'use client'
import { ref } from '../../ray/Ray.ts'
import type { Graph } from '../../ray/Graph.ts'
import { nexus, useMe, useRay, useRun } from '../client.ts'

/** When it began: a title written again doesn't make it newer. */
export const made = (g: Graph, at: string) => Number(g.at(at + '/made').one?.value ?? g.at(at + '/title').one?.when ?? 0)
const began = (g: Graph, at: string) => g.has(at + '/made') || !g.has(at + '/title') ? [] : [g.set(at + '/made', made(g, at))]
export const rename = (at: string, title: string) => nexus.commit(...began(nexus.graph, at), nexus.graph.set(at + '/title', title))
/** A suggestion becomes one's own. */
export function keep(at: string) {
  const g = nexus.graph, title = g.at(at + '/title').one?.value ?? 'Untitled', who = g.at(at + '/.who').where(e => e.value === '@none')
  nexus.commit(...began(g, at), g.remove(at + '/draft'), ...who.count ? [g.remove(at + '/.who', '@none')] : [], { ...g.set(at + '/title', title) })
}
export function Follow({ at }: { at: string }) {
  const me = useMe(), it = useRay(me ? me + '/follows' : '', 0), on = !!me && it.all.some((x: any) => x?.['@'] === at), { value, again } = useRun(at, 'followers', {})
  if (me === at) return value?.length ? <span className="small dim">{value.length} {value.length === 1 ? 'follower' : 'followers'}</span> : null
  return <button className={'btn' + (on ? ' on' : '')} disabled={!me} title={me ? undefined : 'Log in to follow'} onClick={() => { on ? it.remove(ref(at)) : it.add(ref(at)); setTimeout(again, 400) }}>{on ? 'Following' : 'Follow'}{value?.length ? ` · ${value.length}` : ''}</button>
}
