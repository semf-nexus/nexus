// The database is an optimization: the graph is in memory, this makes it survive. Nothing is overwritten: a removed entry
// keeps when it was removed, so any location can be read as it was.
import { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, writeFileSync, createReadStream, createWriteStream, renameSync, rmSync, readdirSync } from 'node:fs'
import { join as path } from 'node:path'
import { Graph, type Commit, type Entry, type Value } from '../ray/Graph.ts'
import { SYSTEM } from '../ray/Access.ts'
import type { Instance } from '../ray/Ray.ts'
import { config } from './config.ts'

export class Store implements Instance {
  readonly graph = new Graph()
  readonly db: DatabaseSync
  private last = 0
  private followers: ((commit: Commit) => void)[] = []
  private key: Buffer

  constructor(directory = config.data) {
    mkdirSync(path(directory, 'files'), { recursive: true })
    // Half of something, from when this stopped.
    for (const x of readdirSync(path(directory, 'files'))) if (x.startsWith('~')) rmSync(path(directory, 'files', x), { force: true })
    const key = path(directory, 'key')
    if (!existsSync(key)) writeFileSync(key, randomBytes(32), { mode: 0o600 })
    this.key = readFileSync(key)
    this.db = new DatabaseSync(path(directory, 'nexus.sqlite'))
    this.db.exec(`
      pragma journal_mode = wal; pragma synchronous = normal;
      create table if not exists entries (at text, id text, value text, who text, added integer, removed integer, primary key (at, id)) without rowid;
      create index if not exists removed on entries (removed);
      create table if not exists sessions (id text primary key, player text, holds text default '[]', seen integer);
      create table if not exists accounts (provider text, id text, player text, primary key (provider, id));
      create table if not exists uses (link text, holder text, primary key (link, holder));
    `)
    for (const row of this.db.prepare('select at, id, value, who, added from entries where removed is null').iterate() as Iterable<any>) {
      this.graph.put(row.at, { id: row.id, value: this.open(row.at, row.value), who: row.who, when: row.added })
      this.last = Math.max(this.last, row.added)
    }
    this.last = Math.max(this.last, (this.db.prepare('select max(removed) m from entries').get() as any)?.m ?? 0)
  }

  private secret(at: string) { return at.split('/').includes('secret') }
  private seal(at: string, value: Value) {
    const text = JSON.stringify(value)
    if (!this.secret(at)) return text
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64')
  }
  private open(at: string, text: string): Value {
    if (!this.secret(at)) return JSON.parse(text)
    const all = Buffer.from(text, 'base64'), cipher = createDecipheriv('aes-256-gcm', this.key, all.subarray(0, 12))
    cipher.setAuthTag(all.subarray(12, 28))
    return JSON.parse(cipher.update(all.subarray(28), undefined, 'utf8') + cipher.final('utf8'))
  }

  /** Time only goes forward, and no two commits share one. */
  private now() { return this.last = Math.max(this.last + 1, Date.now()) }

  commit(...commits: Commit[]) {
    if (!commits.length) return
    const done: Commit[] = []
    const add = this.prepared('insert or ignore into entries (at, id, value, who, added) values (?, ?, ?, ?, ?)')
    const remove = this.prepared('update entries set removed = ? where at = ? and id = ? and removed is null')
    const nested = this.db.isTransaction
    if (!nested) this.db.exec('begin')
    try {
      for (const commit of commits) {
        const who = commit.who ?? SYSTEM, when = this.now()
        const fresh = (commit.add ?? []).filter(x => add.run(commit.at, x.id, this.seal(commit.at, x.value), who, when).changes)
        const whole = { ...commit, add: fresh, who, when }
        const gone = this.graph.apply(whole)
        for (const { at, entry } of gone) remove.run(when, at, entry.id)
        // Dropping something also drops who may see it.
        done.push(commit.drop && gone.some(x => x.at.endsWith('/.who')) ? Object.assign(whole, { unsaid: true }) : whole)
      }
      if (!nested) this.db.exec('commit')
    } catch (e) { if (!nested) this.db.exec('rollback'); throw e }
    for (const commit of done) for (const f of this.followers) f(commit)
  }
  follow(f: (commit: Commit) => void) { this.followers.push(f) }

  private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  prepared(sql: string) { let x = this.cache.get(sql); if (!x) this.cache.set(sql, x = this.db.prepare(sql)); return x }

  // ---- As it was ----
  private range(at: string) { return [at, at + '/', at + '0'] as const } // '0' follows '/'
  past(at: string, when: number): [string, Entry][] {
    return (this.prepared('select * from entries where (at = ? or (at > ? and at < ?)) and added <= ? and (removed is null or removed > ?)').all(...this.range(at), when, when) as any[])
      .map(x => [x.at, { id: x.id, value: this.open(x.at, x.value), who: x.who, when: x.added }])
  }
  changes(at: string, count = 4000): { at: string, who: string, added: number, removed: number | null }[] {
    return this.prepared('select at, who, added, removed from entries where at = ? or (at > ? and at < ?) order by max(added, coalesce(removed, 0)) desc limit ?').all(...this.range(at), count) as any
  }
  /** Really gone, its past included: what someone asks to have forgotten. */
  forget(at: string) {
    this.commit(this.graph.drop(at))
    this.prepared('delete from entries where at = ? or (at > ? and at < ?)').run(...this.range(at))
  }

  // ---- Files, named by what is in them ----
  save(bytes: Uint8Array) {
    const hash = createHash('sha256').update(bytes).digest('hex'), to = path(config.data, 'files', hash)
    if (!existsSync(to)) writeFileSync(to, bytes)
    return hash
  }
  /** As it comes in, however large. */
  async receive(from: AsyncIterable<Buffer>, most: number): Promise<{ file: string, size: number } | undefined> {
    const half = path(config.data, 'files', '~' + randomBytes(12).toString('hex')), hash = createHash('sha256'), out = createWriteStream(half); let size = 0
    try {
      for await (const part of from) { size += part.length; if (size > most) return; hash.update(part); if (!out.write(part)) await once(out, 'drain') }
      out.end(); await once(out, 'finish'); const file = hash.digest('hex'); renameSync(half, path(config.data, 'files', file)); return { file, size }
    } finally { out.destroy(); rmSync(half, { force: true }) }
  }
  read(hash: string, part?: { start: number, end: number }) { return createReadStream(path(config.data, 'files', hash), part) }
  bytes(hash: string) { return readFileSync(path(config.data, 'files', hash)) }
  has(hash: string) { return /^[0-9a-f]{64}$/.test(hash) && existsSync(path(config.data, 'files', hash)) }
}
