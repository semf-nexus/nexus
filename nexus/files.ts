// Files of any kind: what they are, and the words in those that hold a text. Only what is written in them is read,
// nothing in them is ever run. The same on a page and the server.
import { unzip, type Unpacked } from './archive.ts'
import { fromHtml, unescape } from './notes.ts'

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  pdf: 'application/pdf', epub: 'application/epub+zip', mobi: 'application/x-mobipocket-ebook', azw: 'application/vnd.amazon.ebook', azw3: 'application/vnd.amazon.ebook', fb2: 'application/x-fictionbook+xml', djvu: 'image/vnd.djvu', cbz: 'application/vnd.comicbook+zip', cbr: 'application/vnd.comicbook-rar', ps: 'application/postscript',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ods: 'application/vnd.oasis.opendocument.spreadsheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odp: 'application/vnd.oasis.opendocument.presentation',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska',
  csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', bib: 'text/x-bibtex', tex: 'text/x-tex', ipynb: 'application/x-ipynb+json', zip: 'application/zip',
}
export const ending = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? ''
export const typeOf = (name: string, said = '') => Object.hasOwn(TYPES, ending(name)) ? TYPES[ending(name)] : said && !/octet-stream/.test(said) ? said : 'application/octet-stream'
/** What people keep to read, look at or listen to, rather than what a program is made of. */
export const isDocument = (path: string) => !!TYPES[ending(path)] && !['json', 'zip', 'svg'].includes(ending(path)) && !/(^|\/)(\.|node_modules\/)/.test(path)
export const isEpub = (name: string, type = '') => ending(name) === 'epub' || type === 'application/epub+zip'
export const bytes = (n: number) => n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} bytes`

const read = async (x?: Unpacked) => x ? new TextDecoder().decode(await x.bytes()) : ''
/** Where `to` leads from a file in an archive. */
const from = (base: string, to: string) => { try { return decodeURIComponent(new URL(to, 'https://x/' + base.split('/').map(encodeURIComponent).join('/')).pathname.slice(1)) } catch { return '' } }
export type Book = { title: string, by: string, cover?: { path: string, bytes: () => Promise<Uint8Array<ArrayBuffer>> }, chapters: { title: string, path: string, text: () => Promise<string> }[], image: (path: string) => Unpacked | undefined }
/** An ebook: what it is called, and its chapters in order. */
export async function epub(all: Uint8Array<ArrayBuffer>): Promise<Book> {
  const files = new Map(unzip(all).map(f => [f.path, f])), root = /full-path="([^"]+)"/.exec(await read(files.get('META-INF/container.xml')))?.[1] ?? [...files.keys()].find(x => x.endsWith('.opf')); if (!root) throw new Error('That is not an ebook')
  const opf = await read(files.get(root)), tag = (n: string) => unescape((new RegExp(`<(?:\\w+:)?${n}\\b[^>]*>([\\s\\S]*?)</`, 'i').exec(opf)?.[1] ?? '').replace(/<[^>]+>/g, '').trim()), field = (x: string, n: string) => unescape(new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)`, 'i').exec(x)?.[1] ?? '')
  const items = new Map([...opf.matchAll(/<(?:\w+:)?item\b[^>]*>/g)].map(([x]) => [field(x, 'id'), { path: from(root, field(x, 'href')), type: field(x, 'media-type'), is: field(x, 'properties') }]))
  const order = [...opf.matchAll(/<(?:\w+:)?itemref\b[^>]*>/g)].map(([x]) => items.get(field(x, 'idref'))).filter(x => x && files.has(x.path)).map(x => x!)
  // What chapters are called, from its table of contents: the older kind or the newer.
  const names = new Map<string, string>(), ncx = [...items.values()].find(x => /ncx/.test(x.type)), nav = [...items.values()].find(x => /\bnav\b/.test(x.is))
  if (ncx) for (const m of (await read(files.get(ncx.path))).matchAll(/<(?:\w+:)?navLabel>[\s\S]*?<(?:\w+:)?text>([\s\S]*?)<\/(?:\w+:)?text>[\s\S]*?<(?:\w+:)?content\b[^>]*src="([^"]+)"/g)) { const to = from(ncx.path, m[2].split('#')[0]); if (!names.has(to)) names.set(to, unescape(m[1].trim())) }
  if (nav) for (const m of (await read(files.get(nav.path))).matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) { const to = from(nav.path, m[1].split('#')[0]); if (!names.has(to)) names.set(to, unescape(m[2].replace(/<[^>]+>/g, '').trim())) }
  const meta = [...opf.matchAll(/<(?:\w+:)?meta\b[^>]*>/g)].map(x => x[0]).find(x => field(x, 'name') === 'cover'), cover = [...items.values()].find(x => /cover-image/.test(x.is)) ?? (meta && items.get(field(meta, 'content'))), front = cover && files.get(cover.path)
  return { title: tag('title'), by: tag('creator'), cover: front && /^image\//.test(cover.type) ? front : undefined, image: path => files.get(path), chapters: order.map((x, i) => ({ path: x.path, title: names.get(x.path) ?? `${i + 1}`, text: async () => {
    const html = await read(files.get(x.path)); return fromHtml((/<pre\b/i.test(html) ? html : html.replace(/\s*\n\s*/g, ' ')).replace(/<image\b[^>]*?href="([^"]+)"[^>]*>/g, '<img src="$1">').replace(/<svg\b[^>]*>|<\/svg>/g, ''), 'https://book.invalid/' + x.path.split('/').map(encodeURIComponent).join('/')).text
      // Pictures are in the book itself. What leads elsewhere in it has no address of its own.
      .replace(/!\[([^\]]*)\]\(https:\/\/book\.invalid\/([^)]*)\)/g, (_, _a, p) => `![[${decode(p)}]]`).replace(/\[([^\]]*)\]\(https:\/\/book\.invalid\/[^)]*\)/g, '$1')
  } })) }
}
const decode = (x: string) => { try { return decodeURIComponent(x) } catch { return x } }

/** The paragraphs of a written document, a sheet or slides, of the kinds that are a zip with xml in it. */
async function office(all: Uint8Array<ArrayBuffer>): Promise<string> {
  const files = unzip(all), some = files.filter(f => /^(word\/(document|footnotes)|content|ppt\/slides\/slide\d+|xl\/sharedStrings)\.xml$/.test(f.path)).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })), out: string[] = []
  for (const f of some) out.push(unescape((await read(f)).replace(/<(?:w:tab|text:tab|text:s)\b[^>]*>/g, ' ').replace(/<\/(?:w:p|a:p|text:p|text:h|si)>|<(?:w:br|text:line-break)\b[^>]*>/g, '\n').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim())
  return out.join('\n\n')
}
/** The words in a file, as far as they can be read. */
export async function wordsIn(name: string, type: string, all: Uint8Array<ArrayBuffer>, most = 1e6): Promise<string> {
  const kind = ending(name)
  if (type === 'application/pdf' || kind === 'pdf') return (await import('./pdf.ts')).pdfText(all, most)
  if (isEpub(name, type)) { const b = await epub(all); let out = [b.title, b.by].filter(Boolean).join(', '); for (const c of b.chapters) { out += '\n\n' + (await c.text()).replace(/!\[\[[^\]]*\]\]/g, ''); if (out.length > most) break } return out.slice(0, most) }
  if (['docx', 'odt', 'pptx', 'odp', 'xlsx', 'ods'].includes(kind)) return (await office(all)).slice(0, most)
  if (/^text\//.test(type) || ['csv', 'tsv', 'bib', 'tex', 'fb2'].includes(kind)) return new TextDecoder().decode(all.subarray(0, most)).replace(/<[^>]+>/g, x => kind === 'fb2' ? ' ' : x)
  return ''
}
