'use client'
// What this page already holds is searched here, at once and without asking anyone; the server adds what isn't here.
import type { Found } from '../nexus/Nexus.ts'
import { nexus } from './client.ts'
import { home, titleOf } from './board/spaces.ts'

const str = (at: string) => nexus.graph.at(at).map(e => typeof e.value === 'string' ? e.value : '').values.join('\n')
/** Everything here that has all of these words, best first: a name before what is only in a text. */
export function local(text: string, kinds: string[], count = 40): Found[] {
  const q = text.toLowerCase().trim(), words = q.split(/\s+/).filter(Boolean), out = new Map<string, Found>(); if (!words.length) return []
  const say = (kind: string, at: string, title: string, text: string, url?: string) => {
    if (kinds.length && !kinds.includes(kind)) return
    const t = title.toLowerCase(), all = t + '\n' + text.toLowerCase(); if (!words.every(w => all.includes(w))) return
    const score = (t === q ? 8 : t.startsWith(q) ? 5 : t.includes(q) ? 4 : words.every(w => t.includes(w)) ? 3 : text.toLowerCase().includes(q) ? 2 : 1), had = out.get(at); if (!had || had.score < score) out.set(at, { kind, at, title, text, score, url })
  }
  for (const n of home.map?.nodes ?? []) say(n.kind === 'player' ? 'player' : 'project', n.at, n.name, n.about)
  for (const at of nexus.graph.walk('')) {
    const m = /^(@[^/]+(?:\/.+)?)\/(title|name|text)$/.exec(at); if (!m) continue
    const of = m[1], parts = of.split('/'), last = parts.at(-2)
    if (m[2] === 'name') { if (parts.length === 1) say('player', of, str(at), str(of + '/about')) }
    else if (m[2] === 'title') {
      if (last === 'projects') say('project', of, str(at), str(of + '/about'))
      else if (last === 'pages' || last === 'notes') say('note', of, str(at), str(of + '/content/text'))
      else if (last === 'reading' && parts.length === 3) say('reading', of, str(at), `${str(of + '/by')} ${str(of + '/thoughts')}`)
    } else if (last === 'items' || last === 'comments') { const board = parts.slice(0, -2).join('/'), kind = last === 'items' ? 'item' : 'comment'; if (nexus.graph.at(of + '/kind').one?.value !== 'panel') say(kind, of, titleOf(nexus.graph, board), [str(at), (nexus.graph.at(of + '/answer').one?.value as { text?: string } | undefined)?.text].filter(Boolean).join(' '), `/${board}?at=${parts.at(-1)}`) }
  }
  return [...out.values()].sort((a, b) => b.score - a.score || a.title.length - b.title.length).slice(0, count)
}
