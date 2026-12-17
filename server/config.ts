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
  /** In development pages come from Next. */
  dev,
  next: Number(env.NEXT_PORT ?? 4001),
  discord: { token: env.DISCORD_BOT_TOKEN, guild: env.DISCORD_GUILD_ID, member: env.DISCORD_MEMBER_ROLE_ID, days: Number(env.DISCORD_BACKFILL_DAYS ?? 3650) },
  model: {
    url: env.MODEL_URL, key: env.MODEL_KEY, chat: env.CHAT_MODEL,
    embedUrl: env.EMBED_URL ?? env.MODEL_URL, embedKey: env.EMBED_KEY ?? env.MODEL_KEY, embed: env.EMBED_MODEL,
  },
}
/** Logging in as anyone, in development: only where nobody else can come. */
const LOCAL = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/
export const anyone = config.dev && LOCAL.test(config.host) && LOCAL.test(new URL(config.url).hostname)
/** Also not when it came through something in front that others can reach. */
export const alone = (headers: Record<string, unknown>) => anyone && LOCAL.test(String(headers.host ?? '').replace(/:\d+$/, '')) && !headers['x-forwarded-for'] && !headers['x-forwarded-host'] && !headers.forwarded
mkdirSync(config.data, { recursive: true })
export const log = (...x: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...x)
