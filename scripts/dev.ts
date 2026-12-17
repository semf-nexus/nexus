// Both at once, on http://localhost:4000
import { spawn } from 'node:child_process'
const env = { ...process.env, NEXUS_DEV: '1', NEXT_PORT: process.env.NEXT_PORT ?? '4001' }
const all = [spawn('npx', ['next', 'dev', '-H', '127.0.0.1', '-p', env.NEXT_PORT], { stdio: 'inherit', env }), spawn(process.execPath, ['--watch', '--watch-preserve-output', 'server/main.ts'], { stdio: 'inherit', env })]
const stop = () => { all.forEach(x => x.kill()); process.exit() }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
