// The words in a PDF. Not a whole reader: it finds the pages, follows what they draw, and turns the characters of every
// font back into letters the way the file says. What was scanned has no words, and what is encrypted isn't opened.
const latin = new TextDecoder('latin1'), ASCII = (b: Uint8Array) => latin.decode(b)
async function inflate(b: Uint8Array<ArrayBuffer>, most = 60e6): Promise<Uint8Array> {
  const parts: Uint8Array[] = []; let size = 0
  const reader = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  // What is cut short or has something after it still gives what came before.
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); if ((size += value.length) > most) { void reader.cancel(); break } } } catch {}
  const all = new Uint8Array(size); let i = 0; for (const p of parts) { all.set(p, i); i += p.length } return all
}
function predicted(b: Uint8Array, dict: string): Uint8Array {
  const n = (k: string, or: number) => Number(new RegExp(`/${k}\\s+(\\d+)`).exec(dict)?.[1] ?? or), kind = n('Predictor', 1); if (kind < 10) return b
  const per = Math.max(1, n('Colors', 1) * n('BitsPerComponent', 8) / 8), w = n('Columns', 1) * per, rows = Math.floor(b.length / (w + 1)), out = new Uint8Array(rows * w)
  for (let y = 0; y < rows; y++) { const f = b[y * (w + 1)]; for (let x = 0; x < w; x++) { const a = x >= per ? out[y * w + x - per] : 0, u = y ? out[(y - 1) * w + x] : 0, c = x >= per && y ? out[(y - 1) * w + x - per] : 0, p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c); out[y * w + x] = b[y * (w + 1) + 1 + x] + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? pa <= pu && pa <= pc ? a : pu <= pc ? u : c : 0) } }
  return out
}
function ascii85(x: string): Uint8Array<ArrayBuffer> { const out: number[] = []; let g: number[] = []; for (const c of x.replace(/\s|~>[\s\S]*$/g, '')) { if (c === 'z' && !g.length) { out.push(0, 0, 0, 0); continue } g.push(c.charCodeAt(0) - 33); if (g.length === 5) { const n = g.reduce((s, d) => s * 85 + d, 0); out.push(n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255); g = [] } } if (g.length > 1) { const k = g.length; while (g.length < 5) g.push(84); const n = g.reduce((s, d) => s * 85 + d, 0); out.push(...[n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255].slice(0, k - 1)) } return Uint8Array.from(out) }

type Thing = { dict: string, from?: number, to?: number }
class Pdf {
  things = new Map<number, Thing>()
  all: Uint8Array<ArrayBuffer>; raw: string
  constructor(all: Uint8Array<ArrayBuffer>) {
    this.all = all; this.raw = ASCII(all)
    // Found by looking for them: a table of where they are may be wrong, what is there isn't.
    const r = /(?:^|[\r\n\s])(\d{1,8})\s+\d{1,5}\s+obj\b/g
    for (let m: RegExpExecArray | null; m = r.exec(this.raw);) {
      const start = m.index + m[0].length, stream = this.raw.indexOf('stream', start), close = this.raw.indexOf('endobj', start), end = close < 0 ? this.raw.length : close
      if (stream > 0 && stream < end && this.raw.slice(start, stream).trimEnd().endsWith('>>')) {
        const dict = this.raw.slice(start, stream); let from = stream + 6; if (this.raw[from] === '\r') from++; if (this.raw[from] === '\n') from++
        const said = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict), long = said ? Number(said[1]) : -1
        let to = long >= 0 && /^\s*endstream/.test(this.raw.slice(from + long, from + long + 20)) ? from + long : this.raw.indexOf('endstream', from); if (to < 0) to = this.raw.length
        this.things.set(Number(m[1]), { dict, from, to }); r.lastIndex = to
      } else { this.things.set(Number(m[1]), { dict: this.raw.slice(start, end) }); r.lastIndex = end }
    }
  }
  async stream(t?: Thing): Promise<Uint8Array> {
    if (!t || t.from === undefined || this.spent > 800e6) return new Uint8Array()
    let b: Uint8Array = this.all.slice(t.from, t.to); const filters = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(t.dict)?.[1] ?? ''
    for (const [f] of filters.matchAll(/\/\w+/g)) {
      if (f === '/FlateDecode' || f === '/Fl') b = predicted(await inflate(b as Uint8Array<ArrayBuffer>), t.dict)
      else if (f === '/ASCII85Decode' || f === '/A85') b = ascii85(ASCII(b)); else if (f === '/ASCIIHexDecode' || f === '/AHx') b = Uint8Array.from((ASCII(b).replace(/>[\s\S]*|\s/g, '').match(/../g) ?? []).map(x => parseInt(x, 16)))
      else return new Uint8Array()
    }
    this.spent += b.length; return b
  }
  /** How much was unpacked. */
  private spent = 0
  /** Things kept together in a stream. */
  async unpack() {
    for (const t of [...this.things.values()]) if (/\/Type\s*\/ObjStm\b/.test(t.dict)) {
      const x = ASCII(await this.stream(t)), first = Number(/\/First\s+(\d+)/.exec(t.dict)?.[1] ?? 0), at = (x.slice(0, first).match(/\d+/g) ?? []).map(Number)
      for (let i = 0; i + 1 < at.length; i += 2) if (!this.things.has(at[i])) this.things.set(at[i], { dict: x.slice(first + at[i + 1], i + 3 < at.length ? first + at[i + 3] : undefined) })
    }
  }
  /** What is said under a name: as such, or where it refers to. */
  get(dict: string, key: string): string {
    const m = new RegExp(`/${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.+-])\\s*`).exec(dict); if (!m) return ''
    const x = dict.slice(m.index + m[0].length), to = /^(\d+)\s+\d+\s+R/.exec(x); if (to) return this.things.get(Number(to[1]))?.dict.trim() ?? ''
    if (x.startsWith('<<')) { let deep = 0; for (let i = 0; i < x.length - 1; i++) { if (x[i] === '<' && x[i + 1] === '<') { deep++; i++ } else if (x[i] === '>' && x[i + 1] === '>') { deep--; i++; if (!deep) return x.slice(0, i + 1) } } return x }
    if (x.startsWith('[')) return x.slice(0, x.indexOf(']') + 1)
    return /^\/?[^\s\/<>\[\]()]+/.exec(x)?.[0] ?? ''
  }
  refs(dict: string, key: string): number[] { const m = new RegExp(`/${key}\\s*(\\[[^\\]]*\\]|\\d+\\s+\\d+\\s+R)`).exec(dict); if (!m) return []; const all = [...m[1].matchAll(/(\d+)\s+\d+\s+R/g)].map(x => Number(x[1])), one = all.length === 1 && !m[1].startsWith('[') ? this.things.get(all[0]) : undefined; return one && one.from === undefined && one.dict.trim().startsWith('[') ? [...one.dict.matchAll(/(\d+)\s+\d+\s+R/g)].map(x => Number(x[1])) : all }
}
const wide = (hex: string) => { let s = ''; for (let i = 0; i + 4 <= hex.length; i += 4) s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)); return s || (hex ? String.fromCharCode(parseInt(hex, 16)) : '') }
type Font = { size: number, map?: Map<number, string>, names?: Map<number, string>, dead: boolean }
/** Which letters the characters of a font are. */
function letters(x: string): { map: Map<number, string>, size: number } {
  const map = new Map<number, string>(); let size = 0
  const span = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(x)?.[1]; if (span) size = (/<([0-9a-fA-F]+)>/.exec(span)?.[1].length ?? 0) / 2
  for (const [, b] of x.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b.matchAll(/<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]*)>/g)) { map.set(parseInt(m[1].replace(/\s/g, ''), 16), wide(m[2].replace(/\s/g, ''))); size ||= m[1].length / 2 }
  for (const [, b] of x.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const m of b.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) {
    const a = parseInt(m[1], 16), z = Math.min(parseInt(m[2], 16), a + 65535); size ||= m[1].length / 2
    if (m[3]) { const start = wide(m[3]), last = start.charCodeAt(start.length - 1); for (let c = a; c <= z; c++) map.set(c, start.slice(0, -1) + String.fromCharCode(last + c - a)) } else [...m[4].matchAll(/<([0-9a-fA-F]+)>/g)].forEach((h, i) => map.set(a + i, wide(h[1])))
  }
  return { map, size }
}
const NAMES: Record<string, string> = { space: ' ', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', hyphen: '-', endash: '–', emdash: '—', quoteright: '’', quoteleft: '‘', quotedblleft: '“', quotedblright: '”', period: '.', comma: ',', colon: ':', semicolon: ';', parenleft: '(', parenright: ')', bracketleft: '[', bracketright: ']', slash: '/', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', zero: '0', equal: '=', plus: '+', question: '?', exclam: '!', bullet: '•', dotlessi: 'ı', percent: '%', ampersand: '&', numbersign: '#', asterisk: '*', quotesingle: '\'', quotedbl: '"', underscore: '_', at: '@', less: '<', greater: '>', bar: '|', germandbls: 'ß', ae: 'æ', oe: 'œ', oslash: 'ø', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', phi: 'φ', psi: 'ψ', omega: 'ω', theta: 'θ' }
const ACCENTS: Record<string, string> = { acute: '\u0301', grave: '\u0300', circumflex: '\u0302', dieresis: '\u0308', tilde: '\u0303', cedilla: '\u0327', caron: '\u030c', ring: '\u030a' }
const letter = (n: string) => { if (NAMES[n]) return NAMES[n]; if (n.length === 1) return n; const u = /^u(?:ni)?([0-9A-F]{4,6})/.exec(n); if (u) return String.fromCodePoint(Math.min(0x10ffff, parseInt(u[1], 16))); const a = /^([A-Za-z])(acute|grave|circumflex|dieresis|tilde|cedilla|caron|ring)$/.exec(n); return a ? (a[1] + ACCENTS[a[2]]).normalize('NFC') : '' }
const windows = new TextDecoder('windows-1252')

type Page = [dict: string, resources: string, box: string]
/** The pages, in order. */
function pagesOf(pdf: Pdf): Page[] {
  const pages: Page[] = [], seen = new Set<number>(), root = [...pdf.things.values()].findLast(t => /\/Type\s*\/Catalog\b/.test(t.dict))
  const walk = (n: number, from: string, frame: string, deep: number): void => { const t = pdf.things.get(n); if (!t || seen.has(n) || deep > 50) return; seen.add(n); const own = pdf.get(t.dict, 'Resources') || from, box = pdf.get(t.dict, 'CropBox') || pdf.get(t.dict, 'MediaBox') || frame; if (/\/Kids\b/.test(t.dict)) for (const k of pdf.refs(t.dict, 'Kids')) walk(k, own, box, deep + 1); else pages.push([t.dict, own, box]) }
  for (const n of root ? pdf.refs(root.dict, 'Pages') : []) walk(n, '', '', 0)
  if (!pages.length) for (const t of pdf.things.values()) if (/\/Type\s*\/Page\b(?!s)/.test(t.dict)) pages.push([t.dict, pdf.get(t.dict, 'Resources'), pdf.get(t.dict, 'MediaBox')])
  return pages
}
/** How many pages there are, and how large the first is. */
export async function pdfPages(all: Uint8Array<ArrayBuffer>): Promise<{ pages?: number, w?: number, h?: number }> {
  const pdf = new Pdf(all); await pdf.unpack(); const pages = pagesOf(pdf), b = (pages[0]?.[2].match(/-?[\d.]+/g) ?? []).map(Number), turned = /\/Rotate\s+(90|270)\b/.test(pages[0]?.[0] ?? ''), [w, h] = b.length === 4 ? [Math.abs(b[2] - b[0]), Math.abs(b[3] - b[1])] : [612, 792]
  return pages.length ? { pages: pages.length, w: turned ? h : w, h: turned ? w : h } : {}
}

export async function pdfText(all: Uint8Array<ArrayBuffer>, most = 1e6): Promise<string> {
  const pdf = new Pdf(all); if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(pdf.raw)) return ''
  await pdf.unpack(); const pages = pagesOf(pdf)
  // ---- Their fonts ----
  const fonts = new Map<string, Promise<Font>>(), font = (dict: string) => { let f = fonts.get(dict); if (!f) fonts.set(dict, f = (async (): Promise<Font> => {
    const to = pdf.refs(dict, 'ToUnicode')[0], two = /\/Subtype\s*\/Type0\b/.test(dict), map = to !== undefined ? letters(ASCII(await pdf.stream(pdf.things.get(to)))) : undefined, different = /\/Differences\s*\[([\s\S]*?)\]/.exec(pdf.get(dict, 'Encoding'))?.[1]
    const names = different ? new Map<number, string>() : undefined; if (different) { let c = 0; for (const [x] of different.matchAll(/\d+|\/[^\s\/\]]+/g)) if (x[0] === '/') names!.set(c++, letter(x.slice(1))); else c = Number(x) }
    return { size: two ? map?.size || 2 : 1, map: map?.map.size ? map.map : undefined, names, dead: two && !map?.map.size }
  })()); return f }
  const say = (b: string, f?: Font): string => {
    if (!f) return b; if (f.dead) return ''; let out = ''
    for (let i = 0; i + f.size <= b.length; i += f.size) { const c = f.size === 2 ? b.charCodeAt(i) << 8 | b.charCodeAt(i + 1) : b.charCodeAt(i); out += f.map?.get(c) ?? f.names?.get(c) ?? (f.size === 1 && c > 31 ? windows.decode(Uint8Array.of(c)) : '') }
    return out
  }
  const TOKEN = /\((?:[^()\\]|\\[\s\S]|\((?:[^()\\]|\\[\s\S]|\((?:[^()\\]|\\[\s\S])*\))*\))*\)|<<|>>|<[0-9a-fA-F\s]*>|\[|\]|\/[^\s\/<>\[\]()]*|[+-]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"*][A-Za-z0-9*]*|%[^\r\n]*/g
  const literal = (x: string) => x[0] === '<' ? (x.replace(/[<>\s]/g, '') + '0').match(/../g)?.map(h => String.fromCharCode(parseInt(h, 16))).join('') ?? '' : x.slice(1, -1).replace(/\\(\r\n|[\s\S]|[0-7]{1,3})/g, x => x).replace(/\\([0-7]{1,3}|\r\n|[\s\S])/g, (_, c: string) => /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8) & 255) : ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\n': '', '\r\n': '', '\r': '' } as Record<string, string>)[c] ?? c)
  async function draw(x: string, has: string, deep: number): Promise<string> {
    let out = '', f: Font | undefined, args: string[] = [], list = false, size = 1, scale = 1, left = 0, row: number | undefined, lead = 0, n = 0
    const named = pdf.get(has, 'Font'), forms = pdf.get(has, 'XObject'), end = (): void => { if (out && !/\s$/.test(out)) out += '\n' }, at = (y: number) => { if (row !== undefined && Math.abs(y - row) > Math.abs(size * scale) * 0.4) { if (Math.abs(y - row) > Math.abs(size * scale) * 1.9) { end(); if (!out.endsWith('\n\n')) out += '\n' } else end() } else if (out && !/\s$/.test(out)) out += ' '; row = y }
    let y = 0
    for (const [t] of x.matchAll(TOKEN)) {
      if (++n % 20000 === 0) await new Promise(f => setTimeout(f))
      if (t[0] === '%') continue; if (t === '[') { list = true; args.push('['); continue } if (t === ']') { list = false; continue }
      if (list || /^[(<\/\d.+-]/.test(t)) { args.push(t); continue }
      const num = (i: number) => Number(args.at(i)) || 0
      switch (t) {
        case 'Tf': { size = num(-1) || 1; const d = pdf.get(named, args.at(-2)?.slice(1) ?? ''); f = d ? await font(d) : undefined; break }
        case 'TL': lead = num(-1); break
        case 'Td': case 'TD': if (t === 'TD') lead = -num(-1); y += num(-1) * scale; left = num(-2); if (num(-1) || left) at(y); break
        case 'T*': y -= lead * scale; at(y); break
        case 'Tm': scale = Math.hypot(num(-4), num(-3)) || 1; y = num(-1); at(y); break
        case 'BT': y = 0; break
        case 'Tj': out += say(literal(args.at(-1) ?? '()'), f); break
        case '\'': case '"': y -= lead * scale; at(y); out += say(literal(args.at(-1) ?? '()'), f); break
        // Room between two parts of a line, when it is as wide as a space is.
        case 'TJ': for (const a of args.slice(args.lastIndexOf('[') + 1)) if (a[0] === '(' || a[0] === '<') out += say(literal(a), f); else if (Number(a) < -170 && !/\s$/.test(out)) out += ' '; break
        case 'Do': { const name = args.at(-1)?.slice(1) ?? '', to = pdf.refs(forms, name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))[0], form = to === undefined ? undefined : pdf.things.get(to); if (form && deep < 4 && /\/Subtype\s*\/Form\b/.test(form.dict)) { end(); out += await draw(ASCII(await pdf.stream(form)), pdf.get(form.dict, 'Resources') || has, deep + 1) } break }
      }
      args = []
    }
    return out
  }
  let out = ''
  for (const [dict, has] of pages) {
    const parts: string[] = []; for (const n of pdf.refs(dict, 'Contents')) parts.push(ASCII(await pdf.stream(pdf.things.get(n))))
    const x = (await draw(parts.join('\n').replace(/\bBI\b[\s\S]*?\bEI\b/g, ''), has, 0)).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/\u00ad|(?<=\p{L})-\n(?=\p{Ll})/gu, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim(); if (x) out += (out ? '\n\n' : '') + x
    if (out.length > most) break
  }
  // Nothing that reads as a language is worse than nothing.
  const sane = (out.match(/[\p{L}\p{N}\s.,;:()'"-]/gu)?.length ?? 0) / (out.length || 1); return sane > 0.6 ? out.slice(0, most) : ''
}
