'use client'
// A picture of what is on the canvas: the same components draw it, off the screen and all of it at once, so that nothing
// is missing that one would see going closer. What they drew is then put in one SVG, with the styles, fonts and images in it.
import { createRoot } from 'react-dom/client'
import { nexus } from '../client.ts'
import { Drawn, Thing } from './Item.tsx'
import { around, bounds, ends, isLine, type Box, type View } from './geometry.ts'
import { laid, titleOf } from './spaces.ts'
import { draw, gathered, NEAR } from './Field.tsx'

const XHTML = 'http://www.w3.org/1999/xhtml'
/** Only to work with, so not in a picture. */
const TOOLS = '.btn, .picture .over, .suggested, .act, .versions, .access, .portrait > span:last-child, .world > .edge'
const wait = (ms: number) => new Promise(f => setTimeout(f, ms))
const read = (blob: Blob) => new Promise<string>((f, fail) => { const r = new FileReader(); r.onload = () => f(r.result as string); r.onerror = fail; r.readAsDataURL(blob) })
const held = new Map<string, Promise<string | undefined>>()
/** An image as what it is, instead of where. One of another site is fetched by the server: a page may not. */
function data(src: string): Promise<string | undefined> {
  const url = new URL(src, location.href); if (url.protocol === 'data:') return Promise.resolve(src)
  let got = held.get(url.href)
  if (!got) held.set(url.href, got = (url.origin === location.origin || url.protocol === 'blob:' ? fetch(url).then(async r => r.ok ? read(await r.blob()) : undefined) : nexus.run('@public', 'image', { url: url.href })).catch(() => { held.delete(url.href); return undefined }))
  return got
}
async function styles(): Promise<string> {
  const rules = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => ({ css: r.cssText, base: s.href ?? location.href })) } catch { return [] } })
  return (await Promise.all(rules.map(async ({ css, base }) => {
    for (const [all, , url] of [...css.matchAll(/url\((["']?)([^"')]+)\1\)/g)]) css = css.replace(all, `url("${await data(new URL(url, base).href) ?? ''}")`)
    return css
  }))).join('\n')
}
/** What is in it now, also what was typed or slid, which copying leaves out. */
async function still(of: HTMLElement): Promise<HTMLElement> {
  const copy = of.cloneNode(true) as HTMLElement, was = [...of.querySelectorAll('*')], now = [...copy.querySelectorAll('*')]
  await Promise.all(was.map(async (e, i) => {
    const to = now[i] as HTMLElement
    if (e instanceof HTMLInputElement) { to.setAttribute('value', e.value); to.removeAttribute('placeholder') }
    else if (e instanceof HTMLTextAreaElement) to.textContent = e.value
    else if (e instanceof HTMLImageElement) { const src = e.src && await data(e.src); to.removeAttribute('loading'); src ? to.setAttribute('src', src) : to.replaceWith(Object.assign(document.createElement('span'), { className: to.className })) }
    else if (e instanceof HTMLCanvasElement) to.replaceWith(Object.assign(document.createElement('img'), { src: e.toDataURL(), style: e.style.cssText }))
    else if (e instanceof HTMLVideoElement || e instanceof HTMLAudioElement || e instanceof HTMLIFrameElement) to.replaceWith(Object.assign(document.createElement('div'), { className: 'cardy', style: 'place-content:center;text-align:center', textContent: e.title || 'Video or sound' }))
  }))
  copy.querySelectorAll(TOOLS).forEach(e => e.remove()); return copy
}
export async function save(board: string, some: View[], kind: 'svg' | 'png') {
  some = some.filter(v => !(v.kind === 'panel' && v.text === 'bring')); if (!some.length) return nexus.say('There is nothing here yet')
  const only = some.length === 1 ? some[0] : undefined, name = only && (only.of && titleOf(nexus.graph, only.of) || only.file?.name.replace(/\.\w+$/, '') || only.text.slice(0, 40)) || titleOf(nexus.graph, board) || 'Picture'
  nexus.say('Making a picture of it…')
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-200000px;top:0;pointer-events:none;contain:layout style'; host.inert = true; document.body.append(host)
  const root = createRoot(host), find = (id: string) => some.find(v => v.id === id)
  // As if near to everything, so that all of it is drawn. Far out that would be everyone's everything: there, as near as it is.
  // Seen as a map, a graph and so on: what is too small to read in it is drawn, as on the canvas.
  const field = some.length > 1 ? laid(nexus.graph, board) : undefined, // Of hundreds, their names: as themselves they would be a picture nobody can open.
    large = field ? Math.min(field.things.length > 150 ? 110 / 280 : 2, 14000 / Math.max(field.box.w, field.box.h), Math.sqrt(90e6 / (field.box.w * field.box.h))) : 1, far = (v: View) => !!field?.spots.has(v.id) && v.w * large < NEAR
  const near = board === '' && some.length > 40 ? 1 : 6, px = (v: View) => v.kind === 'embed' ? 165 : v.w * near
  try {
    root.render(<div className="world" style={{ ['--node' as any]: 1 }}><div className="items still">{some.map(v => { if (far(v)) return null; if (isLine(v)) { const [a, b] = ends(v, find); return <Drawn key={v.id} v={v} a={a} b={b} /> } return <Thing key={v.id} v={v} board={board} px={px(v)} /> })}</div></div>)
    // Until everything it asked for is here and it stays as it is.
    for (let same = 0, last = '', n = 0; same < 4 && n < 150; n++) { await wait(120); const now = host.innerHTML.length + '|' + host.querySelectorAll('img').length; same = nexus.idle && now === last ? same + 1 : 0; last = now }
    await document.fonts.ready; if (field) await gathered(field)
    const world = host.firstElementChild as HTMLElement, o = world.getBoundingClientRect()
    // As large as it turned out: what is as tall as what is in it may be taller than it says, and names hang above.
    const boxes: Box[] = [...field ? [field.box] : [], ...some.map(v => bounds(v, find)), ...[...world.querySelectorAll<HTMLElement>(':scope > .items > .item > *, :scope > .items > .item > .node > .label')].filter(e => !(e instanceof SVGElement) && !e.matches('.versions')).map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => ({ x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height }))]
    const a = around(boxes)!, pad = Math.max(24, Math.min(90, Math.max(a.w, a.h) * 0.03)), b = { x: a.x - pad, y: a.y - pad, w: a.w + pad * 2, h: a.h + pad * 2 }
    const copy = await still(world); copy.style.cssText += `;position:absolute;left:${-b.x}px;top:${-b.y}px`
    const body = document.createElementNS(XHTML, 'body') as HTMLElement; body.style.cssText = `position:relative;width:${b.w}px;height:${b.h}px;overflow:hidden`
    const style = document.createElement('style'); style.textContent = await styles(); body.append(style, copy)
    let under = ''
    const s = Math.min(field ? large : 2, 14000 / Math.max(b.w, b.h), Math.sqrt(90e6 / (b.w * b.h))), W = Math.round(b.w * s), H = Math.round(b.h * s)
    if (field) { const e = document.createElement('canvas'); e.width = W; e.height = H; const x = e.getContext('2d')!; draw(x, field, { x: b.x, y: b.y, z: s }, { w: W, h: H }, { cards: true, own: true, big: Math.max(1, W / 2000) }); under = `<image width="${b.w}" height="${b.h}" href="${e.toDataURL()}"/>`; body.style.background = 'none' }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${b.w} ${b.h}" width="${kind === 'png' ? W : b.w}" height="${kind === 'png' ? H : b.h}"><rect width="100%" height="100%" fill="#0a0a0a"/>${under}<foreignObject width="${b.w}" height="${b.h}">${new XMLSerializer().serializeToString(body).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')}</foreignObject></svg>`
    let blob: Blob = new Blob([svg], { type: 'image/svg+xml' })
    if (kind === 'png') {
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode(); await wait(60)
      const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; canvas.getContext('2d')!.drawImage(img, 0, 0, W, H)
      blob = await new Promise<Blob>((f, fail) => canvas.toBlob(x => x ? f(x) : fail(new Error()), 'image/png'))
    }
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${name.replace(/[\\/:*?"<>|]/g, ' ').trim()}.${kind}`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    nexus.say('Saved')
  } catch { nexus.say(kind === 'png' ? 'This browser could not make the picture. Save as SVG may work' : 'The picture could not be made') }
  finally { root.unmount(); host.remove() }
}
