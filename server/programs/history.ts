// Any location as it was: nothing is overwritten, so going back is assigning what was.
import { allows, mayCommit } from '../../ray/Access.ts'
import type { Commit } from '../../ray/Graph.ts'
import { uuid } from '../../ray/Location.ts'
import { can, store } from '../programs.ts'

const { graph } = store
const quietly = /\/(\.who|preview|work|secret)(\/|$)/
can({
  history: ({ at, caller }) => {
    if (!allows(graph, caller, at, '=')) throw new Error('Only who can change this sees its history')
    const steps: { when: number, start: number, who: string, count: number, what: Set<string> }[] = []
    const all = store.changes(at).filter(x => !quietly.test(x.at) && allows(graph, caller, x.at)).flatMap(x => [{ at: x.at, who: x.who, when: x.added }, ...x.removed ? [{ at: x.at, who: '', when: x.removed }] : []]).sort((a, b) => b.when - a.when)
    for (const x of all) {
      const last = steps.at(-1)
      // What happens within a few minutes is one step.
      if (last && last.start - x.when < 5 * 60_000 && last.when - x.when < 30 * 60_000 && (!x.who || !last.who || last.who === x.who)) { last.start = x.when; last.count++; last.who ||= x.who; last.what.add(what(at, x.at)) }
      else steps.push({ when: x.when, start: x.when, who: x.who, count: 1, what: new Set([what(at, x.at)]) })
    }
    return steps.slice(0, 200).map(({ when, who, count, what }) => ({ when, who, count, what: [...what].slice(0, 6) }))
  },
  restore: ({ at, caller }, { when }) => {
    const then = new Map<string, string[]>(), values = new Map<string, any>()
    for (const [x, e] of store.past(at, Number(when))) if (!quietly.test(x)) { const k = JSON.stringify(e.value); then.set(x, [...then.get(x) ?? [], k]); values.set(k, e.value) }
    const list: Commit[] = []
    for (const x of new Set([...then.keys(), ...graph.walk(at)])) {
      if (quietly.test(x)) continue
      const now = graph.at(x), was = then.get(x) ?? []
      const remove = now.where(e => !was.includes(JSON.stringify(e.value))).map(e => e.id).values, add = was.filter(k => !now.some(e => JSON.stringify(e.value) === k)).map(k => ({ id: uuid(), value: values.get(k) }))
      if (remove.length || add.length) list.push({ id: uuid(), at: x, remove: [...remove], add, who: caller.me })
    }
    if (!list.every(c => mayCommit(graph, caller, c))) throw new Error('You can\'t change all of this')
    store.commit(...list); return { count: list.length }
  },
})
const what = (at: string, x: string) => { const rest = x.slice(at.length + 1).split('/'); return rest[0] === 'items' ? rest[2] === 'x' || rest[2] === 'y' ? 'moved items' : 'items' : rest[0] || 'it' }
