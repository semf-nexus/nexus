'use client'
import { useState, type ReactNode, type UIEvent } from 'react'
import type { Message } from '../nexus/Nexus.ts'
import { safe, useRay, useRun } from './client.ts'
import { Icon } from './ui.tsx'

const PART = /```(?:\w+\n)?([\s\S]+?)```|`([^`\n]+)`|<@!?(\d+)>|<#(\d+)>|<@&(\d+)>|<a?:(\w+):(\d+)>|<t:(\d+)(?::\w)?>|\[([^\]]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)|<?(https?:\/\/[^\s<>]+[^\s<>.,;:!?)'"])>?|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\|\|([\s\S]+?)\|\||\*([^*\n]+)\*|(?<!\w)_([^_\n]+)_(?!\w)|^>\s(.+)$/gm
function say(text: string, m: Message, depth = 0): ReactNode[] {
  if (depth > 5) return [text]
  const out: ReactNode[] = []; let at = 0, k = 0
  for (const x of text.matchAll(PART)) {
    if (x.index > at) out.push(text.slice(at, x.index)); at = x.index + x[0].length; const key = k++, more = (t: string) => say(t, m, depth + 1)
    out.push(x[1] ? <pre key={key}>{x[1]}</pre> : x[2] ? <code key={key}>{x[2]}</code> : x[3] ? <span key={key} className="mention">@{m.mentions?.[x[3]] ?? 'someone'}</span> : x[4] ? <span key={key} className="mention">#channel</span> : x[5] ? <span key={key} className="mention">@role</span>
      : x[7] ? <img key={key} src={`https://cdn.discordapp.com/emojis/${x[7]}.webp?size=48`} alt={`:${x[6]}:`} style={{ height: 22, verticalAlign: 'bottom' }} /> : x[8] ? <span key={key}>{new Date(+x[8] * 1000).toLocaleString()}</span> : x[10] ?? x[11] ? <a key={key} href={safe(x[10] ?? x[11])} target="_blank" rel="noopener noreferrer">{x[9] ?? x[11]}</a>
      : x[12] ? <strong key={key}>{more(x[12])}</strong> : x[13] ? <u key={key}>{more(x[13])}</u> : x[14] ? <s key={key}>{more(x[14])}</s> : x[15] ? <span key={key} className="sp">{x[15]}</span> : x[16] ?? x[17] ? <em key={key}>{more(x[16] ?? x[17])}</em> : <blockquote key={key}>{more(x[18])}</blockquote>)
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}
export function Messages({ name, messages }: { name: string, messages: Message[] }) {
  return <div className="dc" style={{ minHeight: '100%', paddingBottom: 14 }}><header className="ch"><Icon name="chat" />{name}</header>
    {messages.map((m, i) => {
      const before = messages[i - 1], more = before && before.id === m.id && m.when - before.when < 7 * 60_000 && !m.reply, when = new Date(m.when)
      return <div key={m.when + m.id + i} className={'m' + (more ? ' more' : '')}>
        {!more && (safe(m.avatar) ? <img src={safe(m.avatar)} alt="" referrerPolicy="no-referrer" draggable={false} /> : <span className="face">{m.by[0]}</span>)}
        {m.reply && <div className="re cut">↪ {m.reply}</div>}
        {!more && <div style={{ gridColumn: 2 }}><span className="by" style={{ color: /^#[0-9a-f]{6}$/.test(m.color ?? '') ? m.color : undefined }}>{m.by}</span><time dateTime={when.toISOString()}>{when.toLocaleDateString()} {when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>}
        <div className="what">{say(m.text, m)}{m.edited && <time>(edited)</time>}
          {m.files?.map((f, j) => safe(f.url) && (f.type?.startsWith('image/') ? <img key={j} className="pic" src={safe(f.url)} alt={f.name} loading="lazy" /> : <div key={j} className="embed"><a href={safe(f.url)} target="_blank" rel="noopener noreferrer">{f.name}</a></div>))}
          {m.embeds?.map((e, j) => <div key={j} className="embed" style={{ borderColor: /^#[0-9a-f]{6}$/.test(e.color ?? '') ? e.color : undefined }}>{e.site && <div style={{ fontSize: 12 }}>{e.site}</div>}{e.title && <div>{safe(e.url) ? <a href={safe(e.url)} target="_blank" rel="noopener noreferrer">{e.title}</a> : <b>{e.title}</b>}</div>}{e.text}{safe(e.image) && <img src={safe(e.image)} alt="" loading="lazy" />}</div>)}
          {m.reactions && <div className="reacts">{m.reactions.map((r, j) => <span key={j}>{r.emoji} {r.count}</span>)}</div>}
        </div></div>
    })}
    {!messages.length && <p style={{ padding: '0 14px' }}>Nothing is kept of this conversation.</p>}</div>
}
/** What is said there, as it is said. Without `from` it is the latest: that lies at the bottom, and going up there is more. */
export function Chat({ at, from, count = 15, active }: { at: string, from?: string, count?: number, active?: boolean }) {
  const [many, set] = useState(Math.max(count, from ? 15 : 30)), { value, error } = useRun(at, 'chat', { from, count: many }, [useRay(at, 1).changed.one])
  const more = (e: UIEvent<HTMLElement>) => { const x = e.currentTarget; if (many < 300 && value && (from ? value.later && x.scrollTop + x.clientHeight > x.scrollHeight - 300 : value.earlier && x.scrollHeight - x.clientHeight + x.scrollTop < 300)) set(Math.min(300, value.messages.length + 40)) }
  return <div className={'in dcs' + (active ? ' scrolls' : '') + (from ? '' : ' latest')} onScroll={more}>{error ? <div className="dc" style={{ height: '100%', padding: 16 }}>{error}</div> : value ? <Messages name={value.name} messages={value.messages} /> : <div className="dc" style={{ height: '100%' }} />}</div>
}
