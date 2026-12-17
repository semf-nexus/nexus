// Reads one file, in a thread of its own: whatever is in it, it can't hold up or bring down the rest.
import { readFileSync } from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import { epub, isEpub, typeOf, wordsIn } from '../nexus/files.ts'
import { pdfPages } from '../nexus/pdf.ts'

export type Got = { about: { pages?: number, w?: number, h?: number, title?: string, by?: string }, words: string, cover?: { bytes: Uint8Array, name: string, type: string } }
const { path, name, type } = workerData as { path: string, name: string, type: string }, bytes = new Uint8Array(readFileSync(path)), got: Got = { about: {}, words: '' }
if (type === 'application/pdf') try { got.about = await pdfPages(bytes) } catch {}
if (isEpub(name, type)) try { const b = await epub(bytes); got.about = { title: b.title, by: b.by, pages: b.chapters.length }; if (b.cover) { const c = await b.cover.bytes(), n = b.cover.path.split('/').pop()!; if (c.length < 10e6) got.cover = { bytes: c, name: n, type: typeOf(n) } } } catch {}
parentPort!.postMessage(got)
try { got.words = (await wordsIn(name, type, bytes)).replace(/\u0000/g, '').trim() } catch {}
parentPort!.postMessage(got); process.exit()
