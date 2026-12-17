// A list someone wrote down, as the books (or papers, or what its links lead to) that are meant. A title has to be in the line as a whole, and only what leaves
// nothing to doubt is said to be found: its author is named as well, or no other book of that name comes near it and
// there is nothing else in the line. A name, a date, or a remark alone is never a book.
import { log } from './config.ts'
import { json } from './net.ts'
import { arxivId, doiOf, papersFor, paperUrl, type Paper } from './papers.ts'

export type Book = { title: string, by: string[], url: string, image: string, year?: number, pages?: number, /** How many know it. */ known: number
  /** What else it and who wrote it are called: in other languages, with its subtitle. */
  also?: string[], names?: string[]
  /** Where it was published, and what it is when that is something else than was looked for. */
  venue?: string, kind?: Kind }
export type Kind = 'book' | 'paper' | 'post' | 'video'
/** `words`: which parts of the line said so, from and to. */
export type Judged = { state: 'found' | 'unsure' | 'none', books: Book[], words: [number, number][] }
type Word = { w: string, from: number, to: number, part: number }

const plain = (x: string) => x.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l')
/** The words of it, and which part of the line each is in: what is between dashes, brackets, commas. */
export function wordsOf(line: string): Word[] {
  const out: Word[] = []; let part = 0, last = 0
  for (const m of line.matchAll(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{M}]+)*|&/gu)) {
    const between = line.slice(last, m.index), w = m[0] === '&' ? 'and' : plain(m[0]).replace(/['’]/g, '')
    if (out.length && (/[,;:|/()[\]{}"“”«»•·~*_\t★☆]|\s[-–—]+\s?|[-–—]\s|[.!?…]\s/.test(between) || w === 'by' || out.at(-1)!.w === 'by')) part++
    last = m.index + m[0].length; out.push({ w, from: m.index, to: last, part })
  }
  return out
}
const SMALL = new Set('a an the of and or in on to for with at from as is it its i my by de la le les el los das der die ein eine und et y du des von van'.split(' '))
// What people write next to a book without it being about which one.
const REMARK = new Set('read reading reread finished finish done started again great good amazing awesome brilliant excellent fantastic wonderful loved love liked like ok okay meh boring favorite favourite favorites favourites best book books novel audiobook audio audible kindle ebook paperback hardcover pdf stars star out rating rated review recommended recommend recommendation must very really so much not bad fun classic twice in year month summer winter spring autumn fall january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec vol volume edition ed pages pp isbn author title nonfiction fiction gelezen gelesen leido lu'.split(' '))
const isRemark = (w: string) => REMARK.has(w) || SMALL.has(w) || /^\d{1,2}(st|nd|rd|th)?$/.test(w) || /^(19|20)\d\d$/.test(w)
/** Whether it is the same word, but for how it was typed. */
function near(a: string, b: string): boolean {
  if (a === b) return true; const n = Math.min(a.length, b.length), most = /\d/.test(a + b) || n < 5 ? 0 : n < 9 ? 1 : 2; if (!most || Math.abs(a.length - b.length) > most) return false
  let row = Array.from({ length: b.length + 1 }, (_, i) => i), before: number[] = []
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + +(a[i - 1] !== b[j - 1]), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2] + 1 : Infinity); before = row; row = next }
  return row[b.length] <= most
}
const CUT = /:\s|\s[-–—]+\s|[–—]|\s\(|\s\[/
const bareTitle = (x: string) => x.split(CUT)[0] || x
/** What comes after the title itself, when that says enough to know it by. */
const subtitle = (x: string) => { const at = CUT.exec(x), sub = at && at.index ? x.slice(at.index + at[0].length).replace(/[)\]]\s*$/, '') : ''; return sub && telling(wordsOf(sub).map(w => w.w)) >= 2 ? sub : undefined }
const telling = (some: string[]) => significant(some).filter(w => !REMARK.has(w)).length
const significant = (some: string[]) => some.filter(w => !SMALL.has(w))
/** Where these words are in the line, one after the other. */
function run(line: Word[], title: string[]): [number, number] | undefined {
  if (/^(the|a|an)$/.test(title[0]) && title.length > 1) { const x = run(line, title.slice(1)); return x && x[0] > 0 && line[x[0] - 1].w === title[0] ? [x[0] - 1, x[1]] : x }
  for (let i = 0; i + title.length <= line.length; i++) if (title.every((w, j) => near(w, line[i + j].w))) return [i, i + title.length]
}

type Match = { book: Book, as: string, title: [number, number], used: Set<number>, author: boolean, alone: boolean, cover: number, score: number, /** What follows its title is taken for a subtitle; how much that says, and whether the catalogue has it as well. */ sub: number, sure: boolean, /** Its title is all that stands before a colon or a dash. */ before: boolean }
function match(source: string, line: Word[], book: Book): Match | undefined {
  let best: Match | undefined
  const titles = [book.title, ...book.also ?? []], subs = titles.map(subtitle).filter(x => x !== undefined)
  for (const title of new Set([...titles.flatMap(x => [x, bareTitle(x)]), ...subs])) {
    const want = wordsOf(title).map(x => x.w), at = want.length ? run(line, want) : undefined; if (!at) continue
    const used = new Set<number>(); for (let i = at[0]; i < at[1]; i++) used.add(i)
    let author = false
    for (const by of [...book.by, ...book.names ?? []]) {
      if (author && !book.by.includes(by)) break
      const names = wordsOf(by).map(x => x.w).filter(x => x.length > 1), last = /,/.test(by) ? names[0] : names.at(-1), here = names.length ? line.findIndex((x, i) => !used.has(i) && last !== undefined && last.length > 1 && !isRemark(last) && near(last, x.w)) : -1
      if (here < 0) continue; author = true; used.add(here)
      // The rest of the name is next to it.
      for (const d of [-1, 1]) for (let i = here + d; line[i] && !used.has(i) && Math.abs(i - here) < 4 && (names.some(n => near(n, line[i].w)) || line[i].w.length === 1); i += d) used.add(i)
    }
    const others = (book.also ?? []).concat(book.title).flatMap(x => wordsOf(x).map(y => y.w)); line.forEach((x, i) => { if (!used.has(i) && !SMALL.has(x.w) && x.w.length > 1 && others.includes(x.w)) used.add(i) })
    // "Title: what it is about", or with a dash. It may be written otherwise than in the catalogue, but when that knows another one it is not this book.
    let sub = 0, sure = false, before = false; const after = line[at[1]], cut = after ? source.slice(line[at[1] - 1].to, after.from) : ''
    if (after && !subs.includes(title) && /^["”»]?\s*(:|[-–—]+\s|\s[-–—]+)/.test(cut)) {
      before = at[0] === 0; const end = line.findIndex((x, i) => i > at[1] && x.part !== after.part && !/^\s*,\s*$|\band\b/.test(source.slice(line[i - 1].to, x.from))), rest = line.slice(at[1], end < 0 ? undefined : end), own = rest.filter((_, i) => used.has(at[1] + i)).length
      const says = !rest.some(x => /^(i|my|me|by|we|our|she|he)$/.test(x.w) && x.w !== 'our') && !rest.some(x => /^(recommended|gift|thanks|from)$/.test(x.w)) && (own > 1 || rest.length > 3 || rest.length > 1 && (rest.some(x => SMALL.has(x.w)) || /:/.test(cut) && rest.length > 2))
      const much = telling(rest.map(x => x.w)); if (says && much > 1 && (own > 0 || !subs.length)) { sub = much; sure = own > 1; rest.forEach((_, i) => used.add(at[1] + i)) }
    }
    const whole = line.filter((x, i) => used.has(i) || !isRemark(x.w)).length, cover = used.size / Math.max(1, whole)
    // By itself between what divides the line: not some words of a sentence.
    const free = (i: number, d: number) => !line[i + d] || line[i + d].part !== line[i].part || used.has(i + d) || REMARK.has(line[i + d].w) || /^\d+$/.test(line[i + d].w), alone = free(at[0], -1) && free(at[1] - 1, 1)
    const it: Match = { book, as: subs.includes(title) ? book.title : title, title: at, used, author, alone, cover, sub, sure, before, score: (sub ? 2.7 : 3) * cover + (author ? 2 : 0) + 0.4 * Math.log10(1 + book.known) }
    if (!best || it.score > best.score) best = it
  }
  return best
}
const surname = (b: Book) => { const by = plain(b.by[0] ?? ''); return (/,/.test(by) ? by.split(',')[0] : by).split(/[^\p{L}]+/u).filter(Boolean).at(-1) ?? '' }
const latin = (x: string) => /\p{Script=Latin}/u.test(x)
const alike = (a: Book, b: Book) => { const of = (x: Book) => plain(x.by[0] ?? '').split(/[^\p{L}]+/u).filter(w => w.length > 2), there = of(b); return surname(a) === surname(b) || of(a).filter(w => there.includes(w)).length > 1 }
/** The way most write it. */
function usual(names: string[]): string | undefined {
  const some = names.filter(x => /^[\p{Script=Latin}.'’ -]+$/u.test(x) && x.includes(' ')), last = (x: string) => plain(x).split(' ').at(-1)!, n = new Map<string, number>(); for (const x of some) n.set(last(x), (n.get(last(x)) ?? 0) + 1)
  return some.sort((a, b) => n.get(last(b))! - n.get(last(a))! || a.split(' ').length - b.split(' ').length || a.length - b.length)[0]
}
/** About a book, or several of them in one: not the book someone means, unless they say so. */
const ABOUT = /\b(coles|cliffs?|spark|york)\s?notes\b|\bstudy guide\b|\bsummary\b|\bboxed? set\b|\bworkbook\b|\banalysis of\b/i
/** Called what it is called in the line, when that is another name it has. */
const called = (m: Match): Book => { const { also: _, names, ...b } = m.book, by = b.by.length && !latin(b.by[0]) && latin(m.as) ? usual(names ?? []) : undefined; return { ...b, title: m.as === bareTitle(b.title) ? b.title : m.as, by: by ? [by] : b.by } }
/** Which of these is meant in the line, if any. */
export function judge(source: string, books: Book[], kind: Kind = 'book'): Judged {
  const line = wordsOf(source), all: Match[] = []
  for (const b of books) {
    if (kind === 'book' && ABOUT.test(b.title + ' ' + b.by.join(' ')) && !ABOUT.test(source)) continue
    const m = match(source, line, b); if (!m) continue
    // The same book is often there more than once: the one most know stands for all.
    const same = all.findIndex(x => alike(x.book, b) && wordsOf(bareTitle(x.book.title)).map(w => w.w).filter(w => !SMALL.has(w)).join(' ') === wordsOf(bareTitle(b.title)).map(w => w.w).filter(w => !SMALL.has(w)).join(' '))
    if (same < 0) all.push(m); else if (b.known > all[same].book.known) all[same] = { ...m, score: Math.max(m.score, all[same].score) }
  }
  all.sort((a, b) => b.score - a.score); const [a, ...rest] = all, none: Judged = { state: 'none', books: [], words: [] }; if (!a) return none
  const titled = line.slice(...a.title).map(x => x.w), much = telling(titled) + (a.sure ? a.sub : 0), longest = Math.max(...titled.map(w => w.length))
  // Who else it could be: called the same, or explaining the line as well.
  const rival = Math.max(0, ...rest.filter(x => x.score > a.score - 1.2 && (!a.author || x.author) && x.cover >= a.cover - 0.01).map(x => x.book.known))
  const clear = a.author ? (a.alone || much >= 2) && (a.cover >= 0.6 || a.alone && a.cover >= 0.15) && (!rest[0] || rest[0].score < a.score - 0.15 || rival * 3 < a.book.known)
    : a.alone && a.cover === 1 && line[a.title[0] - 1]?.w !== 'by' && (kind === 'paper' ? much >= 5 || much >= 3 && a.book.known >= 10 || much === 2 && a.book.known >= 300 : much >= 3 ? a.book.known >= (a.sub ? 25 : 12) : much === 2 ? a.book.known >= 40 : much === 1 && longest > 2 && a.book.known >= (a.sub > 2 ? 40 : a.sub ? 100 : 400)) && (rival * 4 < a.book.known || !rival)
  if (clear) return { state: 'found', books: [called(a)], words: spans(line, a) }
  const told = (x: Match) => significant(line.slice(...x.title).map(w => w.w)).some(w => !REMARK.has(w))
  const could = all.filter(x => !x.author && line[x.title[0] - 1]?.w === 'by' ? false : x.author && (x.alone || x.cover >= 0.4 && told(x)) || x.alone && x.cover >= 0.5 && x.book.known >= 25 && told(x) || much >= 3 && x.cover >= 0.5 || x.before && x.alone && x.book.known >= 1000 && told(x) || kind === 'paper' && telling(line.slice(...x.title).map(w => w.w)) >= 3).slice(0, 5)
  return could.length ? { state: 'unsure', books: could.map(called), words: spans(line, could[0]) } : none
}
const spans = (line: Word[], m: Match) => { const out: [number, number][] = []; for (const i of [...m.used].sort((a, b) => a - b)) { const last = out.at(-1); if (last && m.used.has(i - 1)) last[1] = line[i].to; else out.push([line[i].from, line[i].to]) } return out }

// ---- Asking ----
const kept = new Map<string, Promise<Book[]>>(); let busy = 0; const waiting: (() => void)[] = []
/** Open Library is run by few: a few questions at a time, and none twice. */
async function ask(q: Record<string, string>): Promise<Book[]> {
  const key = JSON.stringify(q), had = kept.get(key); if (had) return had
  const value = (async () => {
    if (busy >= 4) await new Promise<void>(f => waiting.push(f)); else busy++
    try {
      for (let tries = 0; ; tries++) try {
        const got = await json(`https://openlibrary.org/search.json?${new URLSearchParams({ ...q, limit: '12', fields: 'title,subtitle,author_name,key,cover_i,first_publish_year,number_of_pages_median,edition_count,readinglog_count,editions,editions.title,author_alternative_name' })}`, { timeout: 20_000 })
        return (got.docs as any[]).filter(b => b.title).map((b): Book => ({ title: String(b.title), by: [...new Set((b.author_name ?? []).map(String))].slice(0, 4) as string[], url: 'https://openlibrary.org' + b.key, image: b.cover_i ? `https://covers.openlibrary.org/b/id/${b.cover_i}-M.jpg` : '', year: b.first_publish_year, pages: Number(b.number_of_pages_median) || undefined, names: (b.author_alternative_name ?? []).slice(0, 25).map(String), known: (b.readinglog_count ?? 0) + 2 * (b.edition_count ?? 0), also: [...b.subtitle ? [`${b.title}: ${b.subtitle}`] : [], ...(b.editions?.docs ?? []).map((e: any) => String(e.title ?? '')).filter(Boolean)] }))
      } catch (e) { if (tries > 1) throw e; await new Promise(f => setTimeout(f, 1500 * (tries + 1))) }
    } finally { const next = waiting.shift(); if (next) next(); else busy-- }
  })()
  if (kept.size > 5000) kept.clear(); kept.set(key, value); value.catch(() => kept.delete(key)); return value
}
const isbn = (line: string) => { for (const [x] of line.matchAll(/(?<![\d-])(?:97[89][- ]?)?(?:\d[- ]?){9}[\dXx](?![\d-])/g)) { const d = x.replace(/[- ]/g, '').toUpperCase(), n = [...d].map(c => c === 'X' ? 10 : +c); if (d.length === 13 ? n.reduce((s, c, i) => s + c * (i % 2 ? 3 : 1), 0) % 10 === 0 : d.length === 10 && n.reduce((s, c, i) => s + c * (10 - i), 0) % 11 === 0) return d } }
/** The line without what a list has in front, or where it leads. */
export const tidy = (line: string) => line.replace(/https?:\/\/\S+/g, ' ').replace(/^\s*(?:[-*+•·–—>☑☐✓✔✅]+\s*|\[[ xX]?\]\s*|#+\s*|\(?\d{1,4}[.)]\s+)+/u, '').replace(/\*\*|__|~~/g, '').replace(/\s+/g, ' ').trim()
/** What to look for, the most exact first. Every word that is asked for has to be there, so remarks are left out bit by bit. */
export function questions(line: string): string[] {
  const words = wordsOf(line), out: string[] = [], add = (some: Word[]) => { const x = some.map(w => w.w).filter(w => w !== 'by').join(' ').trim(); if (x.length > 1 && significant(x.split(' ')).length && !out.includes(x)) out.push(x) }
  const parts = [...Map.groupBy(words, w => w.part).values()], cut = /\s*(?::|\s[-–—]+|[-–—]+\s|[–—])\s*/.exec(line); let end = words.length; while (end > 1 && isRemark(words[end - 1].w)) end--
  add(words); add(words.slice(0, end))
  // A title and what it is about, each by itself: a catalogue often has only one of them.
  if (cut && cut.index) { const before = words.filter(w => w.to <= cut.index), rest = words.filter(w => w.from >= cut.index), first = rest.filter(w => w.part === rest[0].part), last = parts.at(-1)!; add(before); add(first); if (last[0].from > (first.at(-1)?.to ?? 0)) { add([...before, ...last]); add([...first, ...last]) } }
  add(words.filter((w, i) => !(isRemark(w.w) && !SMALL.has(w.w)) || i === 0)); if (parts.length > 1) { for (let i = 0; i < Math.min(3, parts.length - 1); i++) add([...parts[i], ...parts[i + 1]]); for (const p of [...parts].sort((a, b) => b.length - a.length).slice(0, 4)) add(p) }
  // A name that is spelled otherwise.
  for (let n = end - 1; n >= 2 && n >= end - 4; n--) add(words.slice(0, n)); return out.slice(0, 13)
}
export async function find(source: string, kind: Kind = 'book'): Promise<Judged> {
  if (kind === 'paper') return paper(source)
  if (kind !== 'book') return { state: 'none', books: [], words: [] }
  const one = await look(source), words = wordsOf(source), parts = [...Map.groupBy(words, w => w.part).values()], of = (some: Word[]) => source.slice(some[0].from, some.at(-1)!.to), used = (w: Word) => one.words.some(([a, b]) => w.from >= a && w.to <= b)
  if (parts.length < 2 || parts.length > 40 || source.length > 1500) return one
  if (one.state === 'found') {
    // More by the same one, next to it.
    const name = one.books[0].by[0], last = name && surname(one.books[0]), said = last && words.some(w => near(w.w, last)), left = said ? parts.filter(p => !p.some(used) && p.some(w => !isRemark(w.w))) : []
    const more = await Promise.all(left.slice(0, 12).map(async p => [p, await look(`${of(p)} - ${last}`)] as const)), good = more.filter(([p, x]) => x.state === 'found' && x.words.length && p.some(w => !isRemark(w.w)) && !one.books.some(b => b.url === x.books[0].url))
    return { ...one, books: [...one.books, ...good.map(([, x]) => x.books[0])], words: [...one.words, ...good.map(([p]) => [p[0].from, p.at(-1)!.to] as [number, number])].sort((a, b) => a[0] - b[0]) }
  }
  // Only titles, one after the other: when every one of them is clear.
  const some = parts.filter(p => p.some(w => !isRemark(w.w))); if (some.length < 2 || parts.some((p, i) => i && !/[,;/|•·]/.test(source.slice(parts[i - 1].at(-1)!.to, p[0].from)))) return one
  const each: Judged[] = []; for (const p of some) { const x = await look(of(p)); if (x.state !== 'found') return one; each.push(x) }
  return { state: 'found', books: each.map(x => x.books[0]).filter((b, i, all) => all.findIndex(x => x.url === b.url) === i), words: some.map(p => [p[0].from, p.at(-1)!.to]) }
}
async function look(source: string): Promise<Judged> {
  const number = isbn(source); if (number) { const [b] = await ask({ q: 'isbn:' + number }).catch(() => []); if (b) return { state: 'found', books: [b], words: [[0, source.length]] } }
  const line = tidy(source), none: Judged = { state: 'none', books: [], words: [] }, start = source.indexOf(line); if (!line || line.length > 400 || !significant(wordsOf(line).map(w => w.w)).some(w => !isRemark(w) || /^(19|20)\d\d$/.test(w))) return none
  // A heading in the list.
  if (/:\s*$/.test(line)) return none
  const seen = new Map<string, Book>(); let best = none, failed = 0
  for (const q of questions(line)) {
    try { for (const b of await ask({ q })) if (!seen.has(b.url)) seen.set(b.url, b) } catch (e) { if (++failed > 1) { log('books:', (e as Error).message); throw new Error('The catalogue of books doesn\'t answer now') } continue }
    best = judge(line, [...seen.values()]); if (best.state === 'found') break
  }
  return { ...best, words: start < 0 ? [] : best.words.map(([a, b]) => [a + start, b + start]) }
}
const asBook = (p: Paper): Book => ({ title: p.title, by: p.by, url: paperUrl(p), image: '', year: p.year, known: p.cited ?? 0, venue: p.venue ?? (p.arxiv ? 'arXiv' : undefined), kind: 'paper' })
/** A paper: by its number, or else as the line has it, which is often how it is cited. */
async function paper(source: string): Promise<Judged> {
  const none: Judged = { state: 'none', books: [], words: [] }, id = arxivId(source), doi = doiOf(source)
  if (id || doi) { const [p] = await papersFor(source, 'arXiv'); if (p) return { state: 'found', books: [asBook(p)], words: [[0, source.length]] } }
  const line = tidy(source), start = source.indexOf(line); if (!line || line.length > 1500 || /:\s*$/.test(line) || telling(wordsOf(line).map(w => w.w)) < 1) return none
  const seen: Book[] = [], parts = [...Map.groupBy(wordsOf(line), w => w.part).values()].filter(p => telling(p.map(w => w.w)) > 1).sort((a, b) => b.length - a.length).map(p => line.slice(p[0].from, p.at(-1)!.to)), cut = line.split(CUT).filter(x => telling(wordsOf(x).map(w => w.w)) > 1)
  let best = none, failed = 0, asked = 0
  // The whole of it at the one that knows how to read a reference, then elsewhere, then what is in it.
  for (const [q, at] of [[line.slice(0, 400), 'Crossref'], [cut[0] ?? line, 'OpenAlex'], [parts[0], 'OpenAlex'], [cut[1], 'Crossref'], [cut[0] ?? line, 'arXiv']] as const) {
    if (!q || q === line && asked && at === 'Crossref') continue; asked++
    try { seen.push(...(await papersFor(q, at)).map(asBook)) } catch (e) { failed++; if (failed > 3 || failed === asked && asked > 2) throw new Error('The catalogues of papers don\'t answer now'); continue }
    best = judge(line, seen, 'paper'); if (best.state === 'found') break
  }
  return { ...best, words: start < 0 ? [] : best.words.map(([a, b]) => [a + start, b + start]) }
}
/** Whether these words are really in the line. */
export const says = (line: string, title: string) => !!run(wordsOf(line), wordsOf(bareTitle(title)).map(w => w.w))
