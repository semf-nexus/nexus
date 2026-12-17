// Reading notes: what a markdown file says about itself. Used by pages (imports from this computer) and the server.
export type Parsed = { title: string, text: string, tags: string[], links: string[], fields: Record<string, string> }

export function parse(path: string, source: string): Parsed {
  let text = source.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
  const fields: Record<string, string> = {}, tags: string[] = []
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(text)
  if (front) {
    text = text.slice(front[0].length)
    let key = ''
    for (const line of front[1].split('\n')) {
      const pair = /^([\w -]+):\s*(.*)$/.exec(line), item = /^\s*-\s+(.*)$/.exec(line)
      if (pair) { key = pair[1].trim().toLowerCase(); if (pair[2]) fields[key] = pair[2].replace(/^["']|["']$/g, '') }
      else if (item && key) fields[key] = [fields[key], item[1].replace(/^["']|["']$/g, '')].filter(Boolean).join(', ')
    }
    for (const x of (fields.tags ?? fields.tag ?? '').replace(/[\[\]]/g, '').split(/[,\s]+/)) if (x) tags.push(tag(x))
  }
  const prose = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, '')
  for (const m of prose.matchAll(/(?:^|[\s(])#([\p{L}_][\p{L}\p{N}_\/-]*)/gu)) tags.push(tag(m[1]))
  const links = [...prose.matchAll(/!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map(m => m[1].trim())
  // However else it can be written: `[](path)`, `[]: path`, html, org, or just an address.
  for (const re of [/\]\(\s*(?:<([^>\n]+)>|((?:[^()\s<>]|\([^()\s]*\))+))/g, /^ {0,3}\[[^\]^][^\]]*\]:\s*<?([^\s>]+)/gm, /<(?:a|img|source|iframe|video|audio)\b[^>]*?\s(?:href|src)\s*=\s*["']([^"'\n]+)["']/gi, /\[\[(?:file:)?([^\]\n]+)\]\[[^\]\n]*\]\]/g, /(?<![("'=\w])(https?:\/\/[^\s<>"'`\])]+)/g])
    for (const m of prose.matchAll(re)) { const x = (m[1] ?? m[2]).replace(/[.,;:!?]+$/, ''); if (x && x[0] !== '#' && !/^(mailto|tel|data|javascript):/i.test(x)) links.push(x) }
  const file = path.split('/').pop()!.replace(/\.(md|markdown|mdx|txt|org|rst)$/i, '').replace(/ [0-9a-f]{32}$/, '')
  const heading = /^#\s+(.+)$/m.exec(text.slice(0, 600))?.[1]
  return { title: (fields.title || (/^(readme|index|untitled)$/i.test(file) ? heading : '') || file || 'Untitled').slice(0, 300), text: text.trim(), tags: [...new Set(tags.filter(Boolean))].slice(0, 40), links: [...new Set(links)], fields }
}
export const tag = (x: string) => x.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-').slice(0, 60)
/** Two texts that are the same have the same mark (cyrb53). */
export function mark(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
export const isImage = (path: string) => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path)
/** The pictures a text shows, in order, but for those that only say how something is doing. */
export function picturesIn(text: string): string[] {
  const out: string[] = []
  for (const m of text.replace(/```[\s\S]*?```|`[^`\n]*`/g, '').matchAll(/!\[\[([^\]|#\n]+)[^\]\n]*\]\]|!\[[^\]]*\]\(\s*(?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+))|<img\b[^>]*?\ssrc\s*=\s*["']([^"'\n]+)["']/gi)) {
    const x = (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(); if (/^data:/i.test(x) || /shields\.io|badge|codecov|travis-ci|circleci|\/workflows\/|visitor|hits\./i.test(x)) continue
    if (/^https?:/i.test(x) || isImage(x.split(/[?#]/)[0])) out.push(x)
  }
  return out
}
/** Only a part of the note that shows it. */
export const isPart = (path: string, loose: unknown) => isImage(path) && loose !== true
/** What isn't anyone's to read: hidden files, and what programs were made with. */
export const isHidden = (path: string) => path.split('/').some(x => /^(\.|~\$|desktop\.ini$|thumbs\.db$)/i.test(x) || x === 'node_modules' || x === '__MACOSX')
export const isPage = (path: string) => isNote(path) || /\.html?$/i.test(path)
export const isNote = (path: string) => /\.(md|markdown|mdx|txt|org|rst)$/i.test(path) && !/(^|\/)(\.|node_modules\/|__MACOSX)/.test(path)

/** A page of a website, or an exported one, as markdown. */
export function fromHtml(html: string, base = ''): { title: string, text: string, links: string[], about: string, image: string, site: string } {
  const meta = (name: string) => unescape(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*?content=["']([^"']*)["']`, 'i').exec(html)?.[1]
    ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*?(?:property|name)=["']${name}["']`, 'i').exec(html)?.[1] ?? '')
  const absolute = (x: string) => { try { const u = new URL(unescape(x), base || undefined); return /^https?:$/.test(u.protocol) ? u.href : '' } catch { return '' } }
  const links = [...html.matchAll(/<a\b[^>]*?\shref=["']([^"'#]+)/gi)].map(m => absolute(m[1])).filter(Boolean)
  const title = meta('og:title') || unescape((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim())
  let body = (/<(main|article)\b[^>]*>([\s\S]*)<\/\1>/i.exec(html)?.[2] ?? /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html)
  body = body.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)\b[\s\S]*?<\/\1>/gi, '')
  body = body.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, x) => `\n\n\`\`\`\n${x.replace(/<[^>]+>/g, '')}\n\`\`\`\n\n`)
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, x) => `\n\n${'#'.repeat(+n)} ${x.replace(/<[^>]+>/g, ' ').trim()}\n\n`)
    .replace(/<a\b[^>]*?\shref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, h, x) => { const t = x.replace(/<[^>]+>/g, ' ').trim(), to = absolute(h); return t && to ? `[${t}](${to})` : t })
    .replace(/<img\b[^>]*?\ssrc=["']([^"']+)["'][^>]*>/gi, (_, x) => absolute(x) ? `![](${absolute(x)})` : '')
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**').replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<li\b[^>]*>/gi, '\n- ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|section|tr|ul|ol|blockquote|table)>/gi, '\n\n').replace(/<[^>]+>/g, '')
  return { title, links, about: meta('og:description') || meta('description'), image: absolute(meta('og:image')), site: meta('og:site_name'),
    text: unescape(body).replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim() }
}
/** A web page kept as a file, as a note. What it leads to is said from where everything in it was kept. */
export function htmlNote(path: string, source: string) { const base = 'https://kept.invalid/', x = fromHtml(source, base + path.split('/').map(encodeURIComponent).join('/')); return { title: x.title || undefined, text: x.text.replaceAll(base, '/') } }
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', eacute: 'é', copy: '©' }
export const unescape = (x: string) => x.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d, h, n) => { const c = d ? +d : h ? parseInt(h, 16) : -1; return c >= 0 ? c <= 0x10ffff ? String.fromCodePoint(c) : '' : NAMED[n] ?? all })

/** Without the heading that only says the title again. */
export const untitled = (text: string, title: unknown) => { const m = /^\s*#\s+(.+?)\s*#*\s*(?:\n|$)/.exec(text); return m && m[1] === title ? text.slice(m[0].length) : text }
