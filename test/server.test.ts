import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Graph, type Commit } from '../ray/Graph.ts'
import { commits } from '../ray/Ray.ts'
import { Socket } from '../server/Socket.ts'
import { outside } from '../server/net.ts'
import { createHash } from 'node:crypto'

const PORT = 4177, URL_ = `http://localhost:${PORT}`, data = mkdtempSync(join(tmpdir(), 'nexus-test-'))
let server: ChildProcess, discord: http.Server, gateway: Socket, calls: { path: string, method: string, body: any }[] = []

const G = '900', snow = (n: number) => String(1000 + n)
const said = (n: number, author: string, content: string, channel = '10') => ({ id: snow(n), channel_id: channel, type: 0, author: { id: author, username: 'u' + author, global_name: 'User ' + author, avatar: null }, content, timestamp: new Date(17e11 + n * 1000).toISOString(), attachments: [], embeds: [] })
const guild = { id: G, roles: [{ id: G, name: '@everyone', permissions: String(1 << 10), color: 0, position: 0 }, { id: '901', name: 'Board', permissions: '0', color: 0x18a8ba, position: 2 }],
  channels: [{ id: '10', type: 0, name: 'general', permission_overwrites: [] }, { id: '11', type: 0, name: 'secret-plans', permission_overwrites: [{ id: G, deny: String(1 << 10), allow: '0' }] }], threads: [] }
const member = (id: string, roles: string[] = []) => ({ user: { id, username: 'u' + id, global_name: 'User ' + id }, roles })

before(async () => {
  discord = http.createServer((q, r) => {
    let body = ''; q.on('data', x => body += x).on('end', () => {
      const url = new URL(q.url!, 'http://x'); calls.push({ path: url.pathname, method: q.method!, body: body && JSON.parse(body) })
      const send = (x: unknown, status = 200) => r.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(x))
      if (url.pathname === '/channels/10/messages') return send(url.searchParams.has('before') || url.searchParams.has('after') ? [] : [said(3, '2', 'Sheaves glue local data'), said(2, '3', 'forget me please'), said(1, '1', 'Anyone into topology?')])
      if (url.pathname === '/channels/11/messages') return send([said(1, '1', 'TOP SECRET', '11')])
      if (url.pathname.endsWith('/members')) return send([member('1', ['901']), member('2'), member('3')])
      send({}, 404)
    })
  }).on('upgrade', (q, s, h) => {
    gateway = new Socket(q, s, h); const tell = (t: string, d: unknown) => gateway.send(JSON.stringify({ op: 0, s: 1, t, d }))
    gateway.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 40000 } }))
    gateway.onmessage = x => { const m = JSON.parse(x); if (m.op === 2) { tell('READY', { session_id: 's', resume_gateway_url: 'ws://localhost:4178', application: { id: '5' } }); tell('GUILD_CREATE', guild) } }
  }).listen(4178)
  server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT: String(PORT), DATA: data, NEXUS_DEV: '1', PUBLIC_URL: URL_, DISCORD_BOT_TOKEN: 't', DISCORD_GUILD_ID: G, DISCORD_API: 'http://localhost:4178', DISCORD_GATEWAY: 'ws://localhost:4178', MODEL_URL: '', EMBED_URL: '' }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise<void>(f => server.stdout!.on('data', x => { if (String(x).includes('localhost:' + PORT)) f(); if (/failed|uncaught|unhandled/.test(String(x))) console.log(String(x)) }))
})
after(() => { server.kill(); discord.close(); discord.closeAllConnections(); gateway?.close(); rmSync(data, { recursive: true, force: true }) })

/** A page: Node's WebSocket can't send cookies, so this says the handshake itself. */
class Page {
  cookie = ''; graph = new Graph(); me?: string; names: string[] = []; rejected: string[] = []; waiting = new Map<string, (m: any) => void>(); ws!: any
  static async open(as?: string, groups = '') {
    const p = new Page()
    const r = await fetch(as ? `${URL_}/login/dev?as=${as}&groups=${groups}` : `${URL_}/session`, { redirect: 'manual' })
    p.cookie = r.headers.getSetCookie().at(-1)!.split(';')[0]
    await p.connect()
    if (as && !p.me) { await p.run('@public', 'welcome', { handle: as, see: '@public', reading: '@semf.discord' }); await p.until(() => p.me) }
    return p
  }
  async connect(origin = URL_) {
    const net = await import('node:net'), s = net.connect(PORT, '127.0.0.1')
    s.write(`GET /ray HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGVzdHRlc3R0ZXN0dGVzdA==\r\nOrigin: ${origin}\r\nCookie: ${this.cookie}\r\n\r\n`)
    let b = Buffer.alloc(0), open = false
    this.ws = { send: (x: string) => { const d = Buffer.from(x), h = Buffer.alloc(14); h[0] = 0x81; h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(d.length), 2); s.write(Buffer.concat([h, d])) }, close: () => s.destroy() }
    await new Promise<void>((f, fail) => s.on('close', () => fail(new Error('closed'))).on('data', (x: any) => {
      b = Buffer.concat([b, x])
      if (!open) { const i = b.indexOf('\r\n\r\n'); if (i < 0) return; if (!b.toString().startsWith('HTTP/1.1 101')) return fail(new Error(b.toString().slice(0, 20))); open = true; b = b.subarray(i + 4) }
      for (;;) { if (b.length < 2) return; let n = b[1] & 127, i = 2; if (n === 126) { n = b.readUInt16BE(2); i = 4 } else if (n === 127) { n = Number(b.readBigUInt64BE(2)); i = 10 } if (b.length < i + n) return; const op = b[0] & 15, m = b.subarray(i, i + n).toString(); b = b.subarray(i + n); if (op === 1) { this.hear(JSON.parse(m)); f() } }
    }))
  }
  hear(m: any) {
    if ('me' in m) { this.me = m.me ?? undefined; this.names = m.names }
    if (m.snapshot) this.graph.replace(m.snapshot, m.depth, m.entries)
    if (m.commits) m.commits.forEach((c: Commit) => this.graph.apply(c))
    if (m.reject) this.rejected.push(m.why)
    if (m.answer) this.waiting.get(m.answer)?.(m)
  }
  send(x: object) { this.ws.send(JSON.stringify(x)) }
  commit(...c: Commit[]) { c.forEach(x => this.graph.apply({ ...x, who: this.me })); this.send({ commits: c }) }
  run(at: string, run: string, args: object = {}) { const id = Math.random().toString(36).slice(2); return new Promise<any>((f, fail) => { this.waiting.set(id, m => m.error ? fail(new Error(m.error)) : f(m.value)); this.send({ run, at, args, id }) }) }
  async until(f: () => unknown, what = String(f)) { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise(x => setTimeout(x, 25)) } throw new Error('never: ' + what) }
  one(at: string) { return this.graph.at(at).one?.value as any }
}
const P = '@ada/projects/p1'

test('nothing without being from here', async () => {
  const p = new Page(); await assert.rejects(p.connect(), /403/)
  const q = await Page.open(); const evil = new Page(); evil.cookie = q.cookie; await assert.rejects(evil.connect('https://evil.example'), /403/)
})
test('sharing: private, shared live, revoked live', async () => {
  const ada = await Page.open('ada'), bob = await Page.open('bob')
  assert.equal(ada.me, '@ada')
  ada.commit(...commits(ada.graph, P, { title: 'Numerosity', about: 'What are numbers, and how do animals count?' }), ...commits(ada.graph, P + '/items/i1', { kind: 'text', text: 'counting bees', x: 1 }))
  bob.send({ watch: P, depth: 9 }); await bob.run('@public', 'audience'); assert.equal(bob.one(P + '/title'), undefined)
  ada.commit(ada.graph.add(P + '/.who', '@bob')); await bob.until(() => bob.one(P + '/title') === 'Numerosity')
  bob.commit(bob.graph.set(P + '/title', 'Mine')); await bob.until(() => bob.rejected.length)
  ada.commit(ada.graph.add(P + '/=/.who', '@bob')); await ada.run('@public', 'audience')
  ada.send({ watch: P, depth: 9 }); bob.commit(bob.graph.set(P + '/title', 'Ours')); await ada.until(() => ada.one(P + '/title') === 'Ours')
  ada.commit(ada.graph.remove(P + '/.who', '@bob')); await bob.until(() => !bob.graph.has(P + '/title'))
  bob.commit(bob.graph.set('@bob/accounts/discord', '1')); await bob.until(() => bob.rejected.length > 1)
  bob.commit(bob.graph.add('@bob/groups', '@semf')); await bob.until(() => bob.rejected.length > 2)
  ada.commit(ada.graph.remove(P + '/=/.who', '@bob'))
})
test('search gives only what the caller may read', async () => {
  const ada = await Page.open('ada'), bob = await Page.open('bob')
  let mine: any[] = []
  for (let i = 0; i < 40 && !mine.length; i++) { mine = (await ada.run('@public', 'search', { text: 'counting bees' })).filter((x: any) => x.at.startsWith(P)); await new Promise(f => setTimeout(f, 100)) }
  assert(mine.length); assert.equal((await bob.run('@public', 'search', { text: 'counting bees' })).filter((x: any) => x.at.startsWith('@ada')).length, 0)
})
test('links: read without an account, edit only with one, as often as they may be, revoked', async () => {
  const ada = await Page.open('ada'), key = 'k'.repeat(32), id = createHash('sha256').update(key).digest('hex').slice(0, 40)
  ada.commit(ada.graph.set(`@ada/links/${id}/uses`, 1), ada.graph.add(P + '/.who', { who: '#' + id }), ada.graph.add(P + '/=/.who', { who: '#' + id })); await ada.run('@public', 'audience')
  const someone = await Page.open(); await someone.run('@public', 'hold', { link: key })
  someone.send({ watch: P, depth: 9 }); await someone.until(() => someone.one(P + '/title') === 'Ours')
  someone.commit(someone.graph.set(P + '/title', 'x')); await someone.until(() => someone.rejected.length)
  const other = await Page.open(); await assert.rejects(other.run('@public', 'hold', { link: key }), /as often/)
  ada.commit({ ...ada.graph.drop('@ada/links/' + id) }, ada.graph.drop(P + '/.who'), ada.graph.drop(P + '/=')); await someone.until(() => !someone.graph.has(P + '/title'))
})
test('secrets and files', async () => {
  const ada = await Page.open('ada'), bob = await Page.open('bob')
  ada.send({ watch: '@ada', depth: 9 }); ada.commit(ada.graph.set('@ada/secret/x', 'token')); await ada.run('@public', 'audience')
  const again = await Page.open('ada'); again.send({ watch: '@ada', depth: 9 }); await again.until(() => again.one('@ada/name')); assert(!again.graph.has('@ada/secret/x'))
  const put = (cookie: string, origin = URL_) => fetch(`${URL_}/file/@ada/projects/p1/items/i2/file`, { method: 'POST', body: '<script>1</script>', headers: { cookie, origin, 'content-type': 'text/html', 'x-name': 'a.html' } })
  assert.equal((await put(bob.cookie)).status, 403); assert.equal((await put(ada.cookie, 'https://evil.example')).status, 403); assert.equal((await put(ada.cookie)).status, 200)
  const get = (cookie: string) => fetch(`${URL_}/file/@ada/projects/p1/items/i2/file`, { headers: { cookie } })
  assert.equal((await get(bob.cookie)).status, 404)
  const file = await get(ada.cookie); assert.equal(file.headers.get('content-type'), 'application/octet-stream'); assert.match(file.headers.get('content-disposition')!, /^attachment/)
})
const topics = { topology: 'homology sheaf manifold continuous topology space covering', cooking: 'bread flour yeast oven recipe dough baking', birds: 'crow raven feather migration nest song birds' }
const vault = () => Object.entries(topics).flatMap(([topic, words]) => Array.from({ length: 8 }, (_, i) => ({ path: `${topic}/${topic} ${i}.md`, stamp: '1:1', text: `${words} ${words.split(' ').slice(i % 5).join(' ')}. See [[${topic} ${(i + 1) % 8}]].` })))
/** As a page brings a folder: which files there are, then those that are wanted. */
async function brings(ada: Page, all: { path: string, stamp: string, text: string }[], at?: string) {
  const got = await ada.run('@public', 'sync', { at, kind: 'obsidian', title: 'Vault', whole: true, files: all.map(x => [x.path, x.stamp]) })
  if (got.want.length) await ada.run(got.at, 'take', { pages: all.filter(x => got.want.includes(x.path)) })
  if (got.want.length || got.gone) { ada.graph.apply(ada.graph.set(got.at + '/status', 'waiting')); await ada.run(got.at, 'indexed', { topics: !at }); await ada.until(() => ada.one(got.at + '/status') === 'done', 'import done') }
  return got
}
let held = ''
test('importing notes sorts them into private topics', async () => {
  const ada = await Page.open('ada'); ada.send({ watch: '@ada/notes', depth: 5 })
  const { at } = await brings(ada, vault()); held = at
  const names = ada.graph.children(at + '/topics'), pages = ada.graph.children(at + '/pages'), of = (p: string) => (ada.one(`${at}/pages/${p}/in`) as any)?.['@'].split('/').pop()
  assert.equal(pages.length, 24); assert(names.length >= 3 && names.length <= 5, `${names.length} topics`); assert(pages.every(p => names.includes(of(p))), 'every note has a topic')
  // Notes of one kind lie together.
  for (const t of Object.keys(topics)) assert.equal(new Set(pages.filter(p => String(ada.one(`${at}/pages/${p}/path`)).startsWith(t)).map(of)).size <= 2, true, t)
  assert(pages.some(p => ada.graph.at(`${at}/pages/${p}/tags`).some(e => e.who === '@nexus'))); assert(pages.every(p => ada.graph.has(`${at}/pages/${p}/links`)))
  // One is what the others are details of, and none of them goes around in a circle.
  const ups = new Map(pages.map(p => [p, (ada.one(`${at}/pages/${p}/up`) as any)?.['@'].split('/').pop() as string | undefined])); assert(ups.size - [...ups.values()].filter(Boolean).length <= names.length, 'every topic has one everything is around')
  for (const p of pages) { let n = 0, x: string | undefined = p; while ((x = ups.get(x!))) assert(n++ < 5 && of(x) === of(p)) }
  // These directories are by subject: that is how they are shown.
  assert.equal(ada.one(at + '/way'), 'folders'); assert(String(ada.one(at + '/why')).length > 10)
  const bob = await Page.open('bob'); bob.send({ watch: '@ada/notes', depth: 5 }); await bob.run('@public', 'people', {}); assert.equal(bob.graph.children(at + '/topics').length, 0); assert.equal(bob.graph.children(at + '/pages').length, 0)
  await assert.rejects(bob.run(at, 'take', { pages: [] })); await assert.rejects(bob.run(at, 'indexed', {}))
})
test('bringing the same notes again changes what changed, and doubles nothing', async () => {
  const ada = await Page.open('ada'); ada.send({ watch: '@ada/notes', depth: 5 }); await ada.until(() => ada.graph.children(held + '/pages').length === 24)
  const page = (path: string) => { const id = ada.graph.children(held + '/pages').find(p => ada.one(`${held}/pages/${p}/path`) === path); return id && `${held}/pages/${id}` }, texts = (path: string) => ada.graph.at(page(path) + '/content/text').map(e => e.value).values
  const same = await brings(ada, vault()); assert.equal(same.at, held); assert.equal(same.want.length, 0); assert.equal(ada.graph.children('@ada/notes').length, 1)
  const changed = vault(), before = page('birds/birds 1.md'), moved = page('cooking/cooking 2.md')
  ada.commit(ada.graph.set(page('birds/birds 3.md') + '/content/text', 'My own words')); await ada.run('@public', 'people', {})
  for (const x of changed) if (/birds [13]/.test(x.path)) { x.text = 'Changed there. ' + x.text; x.stamp = '2:2' }
  changed.find(x => x.path === 'cooking/cooking 2.md')!.path = 'kitchen/cooking 2.md'; changed.splice(changed.findIndex(x => x.path === 'topology/topology 5.md'), 1)
  changed.push({ path: 'birds/owls.md', stamp: '1:1', text: 'An owl is a night bird with silent feather; birds nest, migration song raven crow.' })
  await brings(ada, changed, held)
  assert.equal(page('birds/birds 1.md'), before); assert.match(String(texts('birds/birds 1.md')), /^Changed there/)
  assert.equal(page('kitchen/cooking 2.md'), moved, 'what was moved is the same note'); assert.equal(page('cooking/cooking 2.md'), undefined); assert.equal(page('topology/topology 5.md'), undefined)
  const both = texts('birds/birds 3.md'); assert.equal(both.length, 2, 'what was written here stays, next to what changed there'); assert(both.includes('My own words'))
  assert.deepEqual(ada.one(page('birds/owls.md') + '/in'), ada.one(page('birds/birds 4.md') + '/in'), 'a new note goes where it belongs'); assert.equal(ada.graph.children(held + '/pages').length, 24)
  // Nearly everything gone at once is asked about first.
  const few = await ada.run('@public', 'sync', { at: held, kind: 'obsidian', title: 'Vault', whole: true, files: [['birds/owls.md', '1:1']] }); assert(few.gone > 10); await ada.run(held, 'indexed', {}); await ada.until(() => ada.one(held + '/missing') > 10); assert.equal(ada.graph.children(held + '/pages').length, 24)
})
/** A small PDF, written by hand: one page that says this. */
const pdf = (says: string) => { const x = `BT /F1 18 Tf 72 700 Td (${says}) Tj ET`; return `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length ${x.length} >>\nstream\n${x}\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF` }
const send = (who: Page, at: string, body: string, name: string) => fetch(`${URL_}/file/${at}`, { method: 'POST', headers: { cookie: who.cookie, origin: URL_, 'x-name': encodeURIComponent(name) }, body })
test('files of any kind come along, are read, and can be had as they are', async () => {
  const ada = await Page.open('ada'), bob = await Page.open('bob'); ada.send({ watch: '@ada/notes', depth: 7 })
  const all = [{ path: 'Papers/octopus.pdf', stamp: '1:9' }, { path: 'loose.png', stamp: '1:3' }, { path: 'shown.png', stamp: '1:4' }, { path: 'On arms.md', stamp: '1:1', text: 'See [[octopus.pdf]] and ![[shown.png]]' }]
  const got = await ada.run('@public', 'sync', { kind: 'obsidian', title: 'Sea', whole: true, files: all.map(x => [x.path, x.stamp]) }), at = got.at; assert.deepEqual(got.want, ['On arms.md'])
  await ada.run(at, 'take', { pages: all.filter(x => x.text) })
  const others = all.filter(x => !x.text), want = await ada.run(at, 'pictures', { files: others.map(x => [x.path, x.stamp]) }); assert.equal(want.length, 3)
  for (const [path, id] of want) assert.equal((await send(ada, `${at}/pages/${id}/content/file`, path.endsWith('pdf') ? pdf('Eight arms of the cephalopod') : path, path.split('/').pop())).status, 200)
  await ada.run(at, 'take', { pages: others.map(x => ({ path: x.path, stamp: x.stamp })) }); await ada.run(at, 'indexed', { topics: false }); await ada.until(() => ada.one(at + '/status') === 'done')
  const id = (path: string) => want.find((w: string[]) => w[0] === path)[1] as string, file = `${at}/pages/${id('Papers/octopus.pdf')}/content/file`
  await ada.until(() => ada.one(file + '/about')); assert.equal(ada.one(file + '/about').pages, 1); assert.equal(ada.one(file).type, 'application/pdf')
  let found: any[] = []; for (let i = 0; i < 40 && !found.length; i++) { found = await ada.run('@public', 'search', { text: 'cephalopod' }); await new Promise(f => setTimeout(f, 100)) }
  assert.equal(found[0]?.at, file.replace('/content/file', ''), 'what is written in it is found'); assert.equal((await bob.run('@public', 'search', { text: 'cephalopod' })).length, 0)
  // An image in a note is part of it, one in none is there by itself. A note leads to the paper it names.
  assert.equal(ada.one(`${at}/pages/${id('loose.png')}/loose`), true); assert.equal(ada.one(`${at}/pages/${id('shown.png')}/loose`), undefined); assert.equal(ada.one(at + '/count'), 3)
  const note = ada.graph.children(at + '/pages').find(p => ada.one(`${at}/pages/${p}/path`) === 'On arms.md'); assert(ada.graph.at(`${at}/pages/${note}/links`).some(e => (e.value as any)['@'] === file.replace('/content/file', '')))
  // The same again brings nothing.
  await ada.run('@public', 'sync', { at, kind: 'obsidian', title: 'Sea', whole: true, files: all.map(x => [x.path, x.stamp]) }); assert.equal((await ada.run(at, 'pictures', { files: others.map(x => [x.path, x.stamp]) })).length, 0)
  const take = (who: Page, path: string, headers = {}) => fetch(URL_ + path, { headers: { cookie: who.cookie, ...headers } })
  const whole = await take(ada, `/file/${file}?download`); assert.match(whole.headers.get('content-disposition')!, /^attachment.*octopus\.pdf/); assert.equal(await whole.text(), pdf('Eight arms of the cephalopod'))
  const part = await take(ada, '/file/' + file, { range: 'bytes=0-3' }); assert.equal(part.status, 206); assert.equal(await part.text(), '%PDF'); assert.equal((await take(ada, '/file/' + file, { range: 'bytes=999999-' })).status, 416)
  assert.equal((await take(bob, '/file/' + file)).status, 404); assert.equal((await take(bob, `/file/${file}?page=1&w=200`)).status, 404); assert.equal((await take(bob, '/zip/' + at)).status, 404)
  // All of it, as the files it was.
  const { unzip } = await import('../nexus/archive.ts'), files = unzip(new Uint8Array(await (await take(ada, '/zip/' + at)).arrayBuffer())); assert.deepEqual(files.map(f => f.path).sort(), all.map(f => f.path).sort())
  assert.equal(new TextDecoder().decode(await files.find(f => f.path.endsWith('.pdf'))!.bytes()), pdf('Eight arms of the cephalopod'))
})
test('history and going back', async () => {
  const ada = await Page.open('ada'); ada.send({ watch: P, depth: 9 }); await ada.until(() => ada.one(P + '/title'))
  const before = Date.now(); await new Promise(f => setTimeout(f, 20))
  ada.commit(ada.graph.set(P + '/title', 'Wrong'), ada.graph.drop(P + '/items/i1')); await ada.run('@public', 'audience')
  assert((await ada.run(P, 'history')).length); await ada.run(P, 'restore', { when: before })
  await ada.until(() => ada.one(P + '/title') === 'Ours' && ada.one(P + '/items/i1/text') === 'counting bees')
})
test('following tells', async () => {
  const ada = await Page.open('ada'), bob = await Page.open('bob'); ada.send({ watch: '@ada/inbox', depth: 3 })
  bob.commit(bob.graph.add('@bob/follows', { '@': '@ada' })); await ada.until(() => ada.graph.children('@ada/inbox').length)
  assert.match(ada.one(`@ada/inbox/${ada.graph.children('@ada/inbox')[0]}/text`), /follows you/)
})
test('discord: public channels only, seen by its members, and forgotten when asked', async () => {
  const member = await Page.open('cleo', '@semf.discord,@semf'), bob = await Page.open('bob')
  let found: any[] = []
  for (let i = 0; i < 60 && !found.length; i++) { found = await member.run('@public', 'search', { text: 'topology', kinds: ['message'] }); await new Promise(f => setTimeout(f, 100)) }
  assert.equal(found.length, 1); assert.deepEqual((await member.run('@public', 'channels')).map((c: any) => c.name), ['general'])
  assert.equal((await bob.run('@public', 'search', { text: 'topology', kinds: ['message'] })).length, 0); await assert.rejects(bob.run('@semf/discord/10', 'chat'))
  assert.equal((await member.run('@public', 'search', { text: 'TOP SECRET', kinds: ['message'] })).filter((x: any) => /SECRET/.test(x.text)).length, 0)
  const tell = (t: string, d: unknown) => gateway.send(JSON.stringify({ op: 0, s: 2, t, d }))
  tell('INTERACTION_CREATE', { id: '1', token: 'x', guild_id: G, member: { user: { id: '3' } }, data: { name: 'nexus', options: [{ name: 'forget' }] } })
  tell('MESSAGE_CREATE', { ...said(9, '3', 'still here?'), guild_id: G }); tell('MESSAGE_CREATE', { ...said(10, '1', 'live one'), guild_id: G }); tell('MESSAGE_CREATE', { ...said(11, '2', ''), message_snapshots: [{ message: { content: 'passed on' } }], guild_id: G })
  await new Promise(f => setTimeout(f, 400))
  assert.deepEqual((await member.run('@semf/discord/10', 'chat')).messages.map((m: any) => m.text), ['Anyone into topology?', 'Sheaves glue local data', 'live one', '> passed on'])
  tell('CHANNEL_UPDATE', { ...guild.channels[0], guild_id: G, permission_overwrites: [{ id: G, deny: String(1 << 10), allow: '0' }] })
  await new Promise(f => setTimeout(f, 200)); await assert.rejects(member.run('@semf/discord/10', 'chat'))
})
test('addresses on this network are not fetched', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '0.0.0.0']) assert(!outside(ip), ip)
  assert(outside('93.184.216.34')); assert(outside('2606:4700::1111'))
  const ada = await Page.open('ada'); await assert.rejects(ada.run('@public', 'preview', { url: 'http://localhost:4177/' })); await assert.rejects(ada.run('@public', 'preview', { url: 'http://127.0.0.1/' })); await assert.rejects(ada.run('@public', 'preview', { url: 'file:///etc/passwd' }))
})
