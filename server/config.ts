import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
if (existsSync('.env')) {
  process.loadEnvFile('.env')
  // Left empty is not set: `EMBED_URL=` is the same as no such line.
  for (const x of Object.keys(parseEnv(readFileSync('.env', 'utf8')))) if (process.env[x] === '') delete process.env[x]
}
const env = process.env
const port = Number(env.PORT ?? 4000), dev = env.NEXUS_DEV === '1', here = `http://localhost:${port}`
export const config = {
  port,
  host: env.HOST ?? '127.0.0.1',
  /** Where people reach it: logins come back here, and only pages from here may connect. In development on this machine that follows PORT. */
  url: (!env.PUBLIC_URL || dev && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(env.PUBLIC_URL) ? here : env.PUBLIC_URL).replace(/\/$/, ''),
  data: env.DATA ?? '.data',
  /** In development pages come from Next; also allows logging in as anyone, so only ever on this machine. */
  dev,
  next: Number(env.NEXT_PORT ?? 4001),
  discord: { token: env.DISCORD_BOT_TOKEN, guild: env.DISCORD_GUILD_ID, member: env.DISCORD_MEMBER_ROLE_ID, days: Number(env.DISCORD_BACKFILL_DAYS ?? 3650) },
  model: {
    url: env.MODEL_URL, key: env.MODEL_KEY, chat: env.CHAT_MODEL,
    embedUrl: env.EMBED_URL ?? env.MODEL_URL, embedKey: env.EMBED_KEY ?? env.MODEL_KEY, embed: env.EMBED_MODEL,
  },
}
if (config.dev && !['127.0.0.1', 'localhost', '::1'].includes(config.host)) throw new Error('NEXUS_DEV allows logging in as anyone: HOST has to be this machine')
mkdirSync(config.data, { recursive: true })
export const log = (...x: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...x)
