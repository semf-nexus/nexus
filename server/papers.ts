// Looking for papers: arXiv, OpenAlex (about what Google Scholar covers, which can't be asked by programs) and Crossref at once.
// The same paper from more than one of them, or a preprint and what was published of it, is one.
import { unescape } from '../nexus/notes.ts'
import { config, log } from './config.ts'
import { get, json } from './net.ts'

export type Paper = { title: string, by: string[], year?: number, venue?: string, cited?: number, doi?: string, arxiv?: string }
const ARXIV = /(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv[.:]\s*|^\s*)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?(?:\.pdf)?(?=$|[\s?#])/i
export const arxivId = (x: string) => ARXIV.exec(x)?.[1].toLowerCase()
export const doiOf = (x: unknown) => /10\.\d{4,9}\/\S+/.exec(String(x ?? ''))?.[0].replace(/[.,;)\]]+$/, '').toLowerCase()
const clean = (x: unknown) => unescape(String(x ?? '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
const norm = (x: string) => x.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const surname = (x: string) => norm(x).split(' ').pop() ?? ''

export function fromArxiv(xml: string): Paper[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, x]) => {
    const one = (tag: string) => clean(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(x)?.[1]), arxiv = arxivId(one('id')); if (!arxiv) return []
    return [{ title: one('title'), by: [...x.matchAll(/<name>([\s\S]*?)<\/name>/g)].map(m => clean(m[1])), year: +one('published').slice(0, 4) || undefined, venue: one('arxiv:journal_ref') || undefined, doi: doiOf(one('arxiv:doi')), arxiv }]
  })
}
const fromOpenAlex = (w: any): Paper => ({ title: clean(w.title), by: (w.authorships ?? []).map((a: any) => clean(a.author?.display_name)), year: w.publication_year || undefined, cited: w.cited_by_count || undefined, doi: doiOf(w.doi), arxiv: (w.locations ?? []).map((l: any) => arxivId(l.landing_page_url ?? '')).find(Boolean), venue: w.primary_location?.source?.type === 'repository' ? undefined : clean(w.primary_location?.source?.display_name) || undefined })
const fromCrossref = (p: any): Paper => ({ title: clean(p.title?.[0]), by: (p.author ?? []).map((a: any) => clean(`${a.given ?? ''} ${a.family ?? a.name ?? ''}`)), year: p.issued?.['date-parts']?.[0]?.[0] || undefined, cited: p['is-referenced-by-count'] || undefined, doi: doiOf(p.DOI), venue: clean(p['container-title']?.[0]) || undefined })

/** Each once, what was asked for first. */
export function merge(found: Paper[][], q: string): Paper[] {
  const all: (Paper & { rank: number })[] = [], asked = norm(q), words = asked.split(' ')
  const same = (a: Paper, b: Paper) => !!a.arxiv && a.arxiv === b.arxiv || !!a.doi && a.doi === b.doi || !(a.arxiv && b.arxiv) && norm(a.title) === norm(b.title) && (!a.by.length || !b.by.length || a.by.some(x => b.by.some(y => surname(x) === surname(y))))
  for (const some of found) some.forEach((p, i) => {
    if (!p.title || !p.doi && !p.arxiv) return
    // arXiv gives what is there a DOI of its own as well.
    const own = /^10\.48550\/arxiv\.(.+)$/.exec(p.doi ?? '')?.[1]; if (own) p = { ...p, arxiv: p.arxiv ?? own, doi: undefined }
    let here: Paper & { rank: number } = { ...p, rank: 1 / (i + 1) }
    // It can be what brings two of them together.
    for (let n = all.length - 1; n >= 0; n--) if (same(all[n], here)) { const b = all.splice(n, 1)[0]; here = { title: b.title, by: b.by.length ? b.by : here.by, year: b.year && here.year ? Math.min(b.year, here.year) : b.year ?? here.year, venue: b.venue ?? here.venue, cited: Math.max(b.cited ?? 0, here.cited ?? 0) || undefined, doi: b.doi ?? here.doi, arxiv: b.arxiv ?? here.arxiv, rank: b.rank + here.rank } }
    all.push(here)
  })
  const fits = (p: Paper & { rank: number }) => { const title = norm(p.title), has = new Set(`${title} ${norm(p.by.join(' '))} ${p.year ?? ''}`.split(' ')); return 3 * words.filter(w => has.has(w)).length / words.length + (title === asked ? 2 : title.startsWith(asked) ? 0.5 : 0) + 0.3 * Math.log10(1 + (p.cited ?? 0)) + 0.4 * p.rank }
  return all.map(p => [fits(p), p] as const).sort((a, b) => b[0] - a[0]).map(([, { rank: _, ...p }]) => p)
}

const wait = (ms: number) => new Promise<void>(f => setTimeout(f, ms))
// arXiv asks for no more than one request every three seconds.
let line = Promise.resolve(), queued = 0
const askArxiv = (query: Record<string, string>): Promise<Paper[]> => {
  if (queued > 2) return Promise.reject(new Error('arXiv is asked too much at once')); queued++
  const got = line.then(() => get(`https://export.arxiv.org/api/query?${new URLSearchParams({ max_results: '10', ...query })}`, { timeout: 12_000 })).finally(() => { queued-- })
  line = got.then(() => wait(3000), () => wait(3000)); return got.then(x => { if (x.status >= 400) throw new Error(`arXiv answered ${x.status}`); return fromArxiv(x.text) })
}
const arxiv = async (q: string) => {
  const words = norm(q).split(' ').filter(Boolean), every = { search_query: words.map(w => `all:${w}`).join(' AND ') }; if (!words.length) return []
  if (words.length < 3) return askArxiv(every)
  const titled = await askArxiv({ search_query: `ti:"${words.join(' ')}"` }); return titled.length ? titled : askArxiv(every)
}
const openalex = async (q: string) => ((await json(`https://api.openalex.org/works?${new URLSearchParams({ search: q, per_page: '10', select: 'title,publication_year,cited_by_count,doi,authorships,locations,primary_location', ...config.openalex ? { api_key: config.openalex } : {} })}`)).results as any[]).map(fromOpenAlex)
const crossref = async (q: string) => ((await json(`https://api.crossref.org/works?${new URLSearchParams({ 'query.bibliographic': q, rows: '8', select: 'title,author,DOI,container-title,issued,is-referenced-by-count,type' })}`)).message.items as any[]).filter(p => p.type !== 'component').map(fromCrossref)

const kept = new Map<string, { until: number, value: Promise<Paper[]> }>(), told = new Map<string, number>()
/** The same question isn't asked twice; one that doesn't answer is left out. */
const ask = (name: string, q: string, f: (q: string) => Promise<Paper[]>) => {
  const key = name + ' ' + norm(q), had = kept.get(key); if (had && had.until > Date.now()) return had.value
  const value = f(q); if (kept.size > 1000) kept.clear(); kept.set(key, { until: Date.now() + 36e5, value })
  return value.catch(e => { kept.delete(key); if (Date.now() - (told.get(name) ?? 0) > 6e5) { told.set(name, Date.now()); log('papers:', name, (e as Error).message) } return [] as Paper[] })
}
export async function papers(q: string): Promise<Paper[]> {
  const id = arxivId(q), doi = doiOf(q), own = /^10\.48550\/arxiv\.(.+)$/.exec(doi ?? '')?.[1]
  if (id ?? own) return ask('arXiv', (id ?? own)!, x => askArxiv({ id_list: x }))
  if (doi) return ask('Crossref', doi, async x => [fromCrossref((await json(`https://api.crossref.org/works/${encodeURIComponent(x)}`)).message)])
  // Nobody waits long for the slowest; what it says is there the next time.
  const soon = (x: Promise<Paper[]>) => Promise.race([x.catch(() => [] as Paper[]), wait(6000).then(() => [] as Paper[])])
  return merge(await Promise.all([soon(ask('arXiv', q, arxiv)), soon(ask('OpenAlex', q, openalex)), soon(ask('Crossref', q, crossref))]), q).slice(0, 12)
}
// For a list: one of them at a time, a few questions at once, asked again when it is too much. Not answering is said.
let going = 0; const next: (() => void)[] = []
export async function papersFor(q: string, at: 'Crossref' | 'OpenAlex' | 'arXiv'): Promise<Paper[]> {
  const id = arxivId(q), doi = doiOf(q), own = /^10\.48550\/arxiv\.(.+)$/.exec(doi ?? '')?.[1], number = id ?? own
  if (going >= 3) await new Promise<void>(f => next.push(f)); else going++
  try {
    for (let n = 0; ; n++) try {
      const key = (number ?? doi ? 'number ' + (number ?? doi) : `list ${at} ${norm(q)}`), had = kept.get(key); if (had && had.until > Date.now()) return await had.value
      // What is on arXiv is known to OpenAlex by the DOI it has there, without waiting in line.
      const value = number ? json(`https://api.openalex.org/works/doi:10.48550/arxiv.${number}${config.openalex ? '?api_key=' + config.openalex : ''}`).then(w => [{ ...fromOpenAlex(w), doi: undefined, arxiv: number }], () => askArxiv({ id_list: number }))
        : doi ? json(`https://api.crossref.org/works/${encodeURIComponent(doi)}`).then(x => [fromCrossref(x.message)]) : at === 'arXiv' ? arxiv(q) : at === 'OpenAlex' ? openalex(q.replace(/[^\p{L}\p{N}' -]+/gu, ' ')) : crossref(q)
      if (kept.size > 1000) kept.clear(); kept.set(key, { until: Date.now() + 36e5, value }); value.catch(() => kept.delete(key)); return merge([await value], q)
    } catch (e) { if (n > 1 || at === 'arXiv' || /40[04]/.test((e as Error).message)) throw e; await wait(1500 * (n + 1)) }
  } finally { const f = next.shift(); if (f) f(); else going-- }
}
/** Its own address: where everyone can read it, when there is such a place. */
export const paperUrl = (p: Paper) => p.arxiv ? `https://arxiv.org/abs/${p.arxiv}` : `https://doi.org/${p.doi}`
