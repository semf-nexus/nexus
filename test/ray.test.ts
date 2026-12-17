import test from 'node:test'
import assert from 'node:assert/strict'
import { Graph } from '../ray/Graph.ts'
import { ray, type Instance } from '../ray/Ray.ts'
import { allows, mayCommit, readers, visibleToAll, system, type Caller } from '../ray/Access.ts'
import { valid } from '../ray/Location.ts'
import { entries } from '../nexus/archive.ts'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const make = () => { const graph = new Graph(); const i: Instance = { graph, commit: (...c) => c.forEach(x => graph.apply({ who: '@ada', when: Date.now(), ...x })) }; return i }
const as = (me: string | undefined, ...names: string[]): Caller => ({ me, names: new Set([...me ? [me] : [], '@public', ...names]) })

test('a field holds many values', () => {
  const p = ray<any>(make(), '@ada/projects/1')
  p.title.set('A'); p.tags.add('x'); p.tags.add('y'); p.tags.add('x')
  assert.equal(p.title.one, 'A'); assert.equal(p.tags.all.count, 2)
  p.title.set('B'); assert.deepEqual([...p.title.all], ['B'])
  p.tags.remove('x'); assert.deepEqual([...p.tags.all], ['y'])
})
test('assigning at the same time superposes', () => {
  const i = make(), g = i.graph
  g.apply({ ...g.set('@a/t', 'old'), when: 1 })
  const one = g.set('@a/t', 'one'), two = g.set('@a/t', 'two')
  g.apply({ ...one, when: 2 }); g.apply({ ...two, when: 3 })
  assert.deepEqual([...g.at('@a/t').map(x => x.value)], ['two', 'one'])
})
test('dropping takes everything under it, and prunes', () => {
  const i = make(), p = ray<any>(i, '@ada/projects/1')
  p.items.a.x.set(1); p.items.b.x.set(2)
  p.items.a.drop()
  assert.deepEqual(i.graph.children('@ada/projects/1/items'), ['b'])
  p.items.b.drop(); assert.deepEqual(i.graph.children('@ada'), [])
})
test('access: private, inherited, overridden, per method', () => {
  const { graph: g, commit } = make(), p = '@ada/projects/1'
  commit(g.set(p + '/title', 'T'))
  assert(allows(g, as('@ada'), p)); assert(!allows(g, as('@bob'), p)); assert(!allows(g, as(undefined), p))
  commit(g.add(p + '/.who', '@semf'))
  assert(allows(g, as('@bob', '@semf'), p + '/items/3/x')); assert(!allows(g, as('@bob'), p + '/title'))
  assert(!allows(g, as('@bob', '@semf'), p, '='))
  commit(g.add(p + '/=/.who', '@bob'))
  assert(allows(g, as('@bob'), p + '/title', '=')); assert(!allows(g, as('@bob'), p + '/title'), 'writing is not reading')
  commit(g.add(p + '/items/3/.who', '@none'))
  assert(!allows(g, as('@bob', '@semf'), p + '/items/3/x')); assert(allows(g, as('@ada'), p + '/items/3/x'))
})
test('access: a writer can\'t share further, secrets are read by nobody, issued names are not self-said', () => {
  const { graph: g, commit } = make(), p = '@ada/projects/1'
  commit(g.add(p + '/=/.who', '@bob'))
  assert(!allows(g, as('@bob'), p + '/.who', '=')); assert(!allows(g, as('@bob'), p + '/=/.who', '='))
  assert(!allows(g, as('@bob'), p + '/items/1/.who', '=')); assert(!allows(g, as('@bob'), p + '/items/=/.who', '='))
  assert(allows(g, as('@ada'), p + '/.who', '='))
  commit(g.add(p + '/.who/=/.who', '@eve')); assert(allows(g, as('@eve'), p + '/items/1/.who', '='))
  assert(!allows(g, as('@ada'), '@ada/secret/github')); assert(allows(g, as('@ada'), '@ada/secret/github', '='))
  assert(allows(g, system, '@ada/secret/github')); assert(!allows(g, as('@ada'), '@ada/accounts/discord', '='))
  assert(!allows(g, as('@ada', '@semf'), '@semf/members', '='), 'being in a group is not owning it')
})
test('access: until', () => {
  const { graph: g, commit } = make()
  commit(g.add('@ada/x/.who', { who: '#k', until: 100 }))
  assert(allows(g, as(undefined, '#k'), '@ada/x', '', 99)); assert(!allows(g, as(undefined, '#k'), '@ada/x', '', 101))
})
test('derived data is seen by no one who could not see its source', () => {
  const { graph: g, commit } = make()
  commit(g.add('@ada/board/.who', '@semf')); commit(g.add('@bob/note/.who', '@public')); commit(g.add('@bob/team/.who', '@semf'))
  const audience = readers(g, '@ada/board/q')
  assert(visibleToAll(g, '@bob/note', audience)); assert(visibleToAll(g, '@bob/team', readers(g, '@ada/board')) === false, '@ada is not known to be in @semf')
  commit(g.add('@ada/groups', '@semf')); assert(visibleToAll(g, '@bob/team', audience))
  assert(!visibleToAll(g, '@ada/private', audience)); assert(!visibleToAll(g, '@bob/private', audience))
})
test('who may only add, changes only what they added', () => {
  const { graph: g, commit } = make(), c = '@ada/projects/1/comments'
  commit(g.add(c + '/&=/.who', '@public'))
  const bob = as('@bob'), eve = as('@eve')
  const made = g.set(c + '/1/text', 'hi'); assert(mayCommit(g, bob, made)); g.apply({ ...made, who: '@bob' })
  assert(mayCommit(g, bob, g.set(c + '/1/text', 'ho'))); assert(!mayCommit(g, eve, g.set(c + '/1/text', 'ho'))); assert(!mayCommit(g, eve, g.set(c + '/1/reply', 'x')))
  assert(!mayCommit(g, eve, g.drop(c + '/1'))); assert(mayCommit(g, bob, g.drop(c + '/1'))); assert(!mayCommit(g, as(undefined), made))
  assert(!mayCommit(g, bob, g.add(c + '/.who', '@bob')))
})
test('locations', () => {
  assert(valid('@ada/projects/1/=/.who')); assert(!valid('ada')); assert(!valid('@a//b')); assert(!valid('@a/../b')); assert(!valid(3))
})
test('a tar is read a part at a time, with long and foreign names', async () => {
  const at = mkdtempSync(join(tmpdir(), 'nexus-')), long = 'repo/' + 'a long directory name/'.repeat(9) + 'é.md'
  try {
    mkdirSync(join(at, long, '..'), { recursive: true }); writeFileSync(join(at, long), 'far down'); writeFileSync(join(at, 'repo/big.bin'), Buffer.alloc(5000, 7)); writeFileSync(join(at, 'repo/empty.md'), '')
    for (const format of ['gnu', 'pax']) {
      execFileSync('tar', ['-C', at, `--format=${format}`, '-cf', join(at, 'x.tar'), 'repo']); const all = new Uint8Array(readFileSync(join(at, 'x.tar')))
      let most = 0; const files = entries((from, size) => { most = Math.max(most, size); return all.slice(from, from + size) }, all.length)
      assert.deepEqual(files.map(f => [f.path, f.size]).sort(), [[long, 8], ['repo/big.bin', 5000], ['repo/empty.md', 0]].sort()); assert(most < 5000, 'what is in a file is not read to see what there is')
      assert.equal(new TextDecoder().decode(await files.find(f => f.path === long)!.bytes()), 'far down'); assert.equal((await files.find(f => f.size === 5000)!.bytes()).length, 5000)
    }
  } finally { rmSync(at, { recursive: true, force: true }) }
})
