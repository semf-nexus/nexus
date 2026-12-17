// The models, behind one shape: anything that speaks the OpenAI-style HTTP API (Ollama, llama.cpp, vLLM, LM Studio, or a
// hosted provider). Changing one is a setting. Without any, embedding falls back to words, and what needs writing is skipped.
import { config, log } from '../config.ts'

const { model } = config
export const chatting = !!(model.url && model.chat)
export const embedding = model.embedUrl && model.embed ? model.embed : 'words'
// Where a model is was set by whoever runs this, so it may be this machine: it doesn't go through net.ts.
async function post(base: string, key: string | undefined, path: string, body: object, timeout: number) {
  const response = await fetch(base.replace(/\/$/, '') + path, { method: 'POST', signal: AbortSignal.timeout(timeout), body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...key ? { authorization: `Bearer ${key}` } : {} } })
  if (!response.ok) throw new Error(`The model answered ${response.status}: ${(await response.text()).slice(0, 200)}`)
  return response.json() as Promise<any>
}
export async function chat(system: string, user: string, o: { json?: boolean, max?: number } = {}): Promise<string> {
  const got = await post(model.url!, model.key, '/chat/completions', {
    model: model.chat, stream: false, max_tokens: o.max ?? 900, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    ...o.json ? { response_format: { type: 'json_object' } } : {},
  }, 180_000)
  return String(got.choices?.[0]?.message?.content ?? '').replace(/^\s*<think>[\s\S]*?<\/think>/, '').trim()
}
export async function chatJson<T>(system: string, user: string): Promise<T | undefined> {
  if (!chatting) return
  try { const text = await chat(system, user, { json: true }); return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) } catch (e) { log('model:', (e as Error).message) }
}

export const unit = (v: Float32Array) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return v.map(x => x / n) }
export const dot = (a: Float32Array, b: Float32Array) => { let n = 0; const l = Math.min(a.length, b.length); for (let i = 0; i < l; i++) n += a[i] * b[i]; return n }
export async function embed(texts: string[]): Promise<Float32Array[]> {
  if (embedding === 'words') return texts.map(byWords)
  const got = await post(model.embedUrl!, model.embedKey, '/embeddings', { model: model.embed, input: texts.map(x => x.slice(0, 6000) || ' ') }, 120_000)
  return (got.data as any[]).sort((a, b) => a.index - b.index).map(x => unit(Float32Array.from(x.embedding)))
}

const STOP = new Set(`a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each even few for from further get had has have having he her here hers him his how i if in into is it its itself just like make many may me might more most much must my no nor not now of off on once one only or other our out over own same she should so some still such than that the their them then there these they thing things this those through to too under until up use used using very was way we well were what when where which while who whom why will with within without would you your http https www com org md en de la el los las que un una es por con para del se le les et il ne pas une sur`.split(' '))
export const words = (text: string) => (text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}][\p{L}\p{N}]{2,}/gu) ?? []).filter(x => !STOP.has(x))
const stem = (x: string) => x.length > 5 ? x.replace(/(ations?|ings?|ical|ically|ies|ness|ed|es|ly|s)$/, '') : x.replace(/s$/, '')
function byWords(text: string) {
  const v = new Float32Array(512), counts = new Map<string, number>()
  for (const x of words(text)) { const s = stem(x); counts.set(s, (counts.get(s) ?? 0) + 1) }
  for (const [x, n] of counts) {
    let h = 2166136261; for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619)
    v[(h >>> 0) % 512] += (h & 0x10000 ? 1 : -1) * (1 + Math.log(n))
  }
  return unit(v)
}
