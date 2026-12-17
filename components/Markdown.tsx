'use client'
// Markdown, drawn as elements: nothing someone wrote is ever HTML here.
import type { ReactNode } from 'react'
import { go, safe } from './client.ts'
import { Go } from './ui.tsx'
import { isImage } from '../nexus/notes.ts'
import { Shown } from './Files.tsx'

/** Where `[[a note]]` or a relative address leads. */
export type Resolve = (name: string, image: boolean) => string | undefined
const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\[((?:[^\[\]]|\[[^\]]*\])+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"])|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|==([\s\S]+?)==|\*([^\s*](?:[^*]*[^\s*])?)\*|(?<![\p{L}\p{N}])_([^\s_](?:[^_]*[^\s_])?)_(?![\p{L}\p{N}])|(?<=^|\s)#([\p{L}_][\p{L}\p{N}_\/-]*)/gu

export function inline(text: string, resolve?: Resolve, depth = 0): ReactNode[] {
  const out: ReactNode[] = []; let at = 0, k = 0
  if (depth > 6) return [text]
  const more = (x: string) => inline(x, resolve, depth + 1)
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    at = m.index + m[0].length; const key = k++
    const image = m[3] ?? m[7], to = m[4] ?? m[9] ?? m[10]
    if (m[2] !== undefined) out.push(<code key={key}>{m[2].trim()}</code>)
    else if (image !== undefined) { const src = /^https?:/.test(image) ? safe(image) : resolve?.(image, true); out.push(src && !/^https?:/.test(image) && !isImage(image) && src.endsWith('/content/file') ? <Shown key={key} at={decodeURIComponent(src.slice('/file/'.length))} /> : src ? <img key={key} src={src} alt={m[6] ?? ''} loading="lazy" referrerPolicy="no-referrer" draggable={false} /> : <span key={key} className="unknown">[{m[6] || image}]</span>) }
    else if (to !== undefined) {
      const label = m[4] !== undefined ? m[5] ?? m[4] : m[8] !== undefined ? more(m[8]) : m[10], own = resolve?.(to, false), outside = !own && /^(https?|mailto):/.test(to), href = own ?? (outside ? safe(to) : undefined)
      out.push(href ? outside ? <a key={key} href={href} target="_blank" rel="noopener noreferrer">{label}</a> : <Go key={key} to={href}>{label}</Go> : <span key={key} className="unknown">{label}</span>)
    }
    else if (m[11] ?? m[12]) out.push(<strong key={key}>{more(m[11] ?? m[12])}</strong>)
    else if (m[13]) out.push(<del key={key}>{more(m[13])}</del>)
    else if (m[14]) out.push(<mark key={key}>{more(m[14])}</mark>)
    else if (m[15] ?? m[16]) out.push(<em key={key}>{more(m[15] ?? m[16])}</em>)
    else if (m[17]) out.push(<a key={key} href={`/search?q=%23${encodeURIComponent(m[17])}`} onClick={e => { e.preventDefault(); go(`/search?q=%23${encodeURIComponent(m[17])}`) }}>#{m[17]}</a>)
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
function blocks(lines: string[], resolve?: Resolve, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  for (let i = 0; i < lines.length;) {
    const line = lines[i], key = i
    let m: RegExpExecArray | null
    if (!line.trim()) { i++; continue }
    if (m = /^\s*(```+|~~~+)(.*)$/.exec(line)) { const end = lines.findIndex((x, j) => j > i && x.trim().startsWith(m![1])), to = end < 0 ? lines.length : end; out.push(<pre key={key}><code>{lines.slice(i + 1, to).join('\n')}</code></pre>); i = to + 1; continue }
    if (m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line)) { const H = `h${Math.min(m[1].length, 4)}` as 'h1'; out.push(<H key={key}>{inline(m[2], resolve)}</H>); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push(<hr key={key} />); i++; continue }
    if (/^\s*>/.test(line) && depth < 8) { const some: string[] = []; while (i < lines.length && /^\s*>/.test(lines[i])) some.push(lines[i++].replace(/^\s*>\s?/, '').replace(/^\[!(\w+)\][+-]?\s*(.*)$/, (_, kind, t) => `**${t || kind}**\n`)); out.push(<blockquote key={key}>{blocks(some.flatMap(x => x.split('\n')), resolve, depth + 1)}</blockquote>); continue }
    if (/\|/.test(line) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) {
      const cells = (x: string) => x.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim()), head = cells(line), rows: string[][] = []; i += 2
      while (i < lines.length && lines[i].includes('|')) rows.push(cells(lines[i++]))
      out.push(<table key={key}><thead><tr>{head.map((c, j) => <th key={j}>{inline(c, resolve)}</th>)}</tr></thead><tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, l) => <td key={l}>{inline(c, resolve)}</td>)}</tr>)}</tbody></table>); continue
    }
    if ((m = LIST.exec(line)) && depth < 12) {
      const indent = m[1].length, ordered = /\d/.test(m[2]), items: ReactNode[] = []
      while (i < lines.length && (m = LIST.exec(lines[i])) && m[1].length <= indent + 1 && m[1].length >= indent) {
        let text = m[3]; const inner: string[] = [], n = i++
        while (i < lines.length && (lines[i].trim() ? (/^\s+/.exec(lines[i])?.[0].length ?? 0) > indent : /^\s+\S/.test(lines[i + 1] ?? '') && (/^\s+/.exec(lines[i + 1])?.[0].length ?? 0) > indent)) inner.push(lines[i++])
        const task = /^\[([ xX])\]\s+(.*)$/.exec(text); if (task) text = task[2]
        const least = Math.min(...inner.filter(x => x.trim()).map(x => /^\s*/.exec(x)![0].length), 99)
        items.push(<li key={n} className={task ? 'task' : undefined}>{task && <input type="checkbox" checked={task[1] !== ' '} readOnly disabled />} {inline(text, resolve)}{inner.length > 0 && blocks(inner.map(x => x.slice(least)), resolve, depth + 1)}</li>)
      }
      out.push(ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>); continue
    }
    const some = [line]; i++
    while (i < lines.length && lines[i].trim() && !/^\s*(#{1,6}\s|```|~~~|>|[-*+]\s|\d+[.)]\s)/.test(lines[i])) some.push(lines[i++])
    // A file shown in it is more than a paragraph can hold.
    const P = some.some(x => /!(\[\[|\[[^\]]*\]\()/.test(x)) ? 'div' : 'p'; out.push(<P key={key} className={P === 'div' ? 'p' : undefined}>{some.flatMap((x, j) => j ? [<br key={'b' + j} />, ...inline(x, resolve).map((n, l) => typeof n === 'string' ? n : <span key={j + '.' + l}>{n}</span>)] : inline(x, resolve))}</P>)
  }
  return out
}
export const Markdown = ({ text, resolve, className = '' }: { text: string, resolve?: Resolve, className?: string }) => <div className={'md ' + className}>{blocks(text.slice(0, 400_000).split('\n'), resolve)}</div>
