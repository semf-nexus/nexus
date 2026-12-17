// Both at once, on http://localhost:<PORT>
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, watch } from 'node:fs'
import { createInterface } from 'node:readline'
import { parseEnv } from 'node:util'
const said = () => existsSync('.env') ? readFileSync('.env', 'utf8') : ''
// The server reads the rest of .env itself. Only the port of Next is needed by both.
const env = { ...process.env, NEXUS_DEV: '1', NEXT_PORT: process.env.NEXT_PORT || parseEnv(said()).NEXT_PORT || '4001' }
const next = spawn('npx', ['next', 'dev', '-H', '127.0.0.1', '-p', env.NEXT_PORT], { stdio: ['inherit', 'pipe', 'inherit'], env: { ...env, FORCE_COLOR: process.env.FORCE_COLOR ?? (process.stdout.isTTY ? '1' : '0') } })
// Its own address is not where to go: pages are reached through the server.
createInterface(next.stdout!).on('line', x => { if (!/- (Local|Network):/.test(x)) console.log(x) })
let server: ChildProcess, ending = false
const start = () => { server = spawn(process.execPath, ['--watch', '--watch-preserve-output', 'server/main.ts'], { stdio: 'inherit', env }) }
start()
// What is changed in .env counts right away.
let was = said(), soon: ReturnType<typeof setTimeout> | undefined
watch('.', (_, name) => {
  if (name !== '.env') return
  clearTimeout(soon); soon = setTimeout(() => { const now = said(); if (now === was || ending) return; was = now; console.log('.env changed: starting the server again'); server.once('exit', () => { if (!ending) start() }); server.kill() }, 300)
})
const stop = () => { ending = true; next.kill(); server.kill(); process.exit() }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
