/** The browser's own is only there over https. For short text. */
export function sha256(text: string): string {
  const root = (x: number) => (x - Math.floor(x)) * 2 ** 32 >>> 0, primes: number[] = []
  for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n)
  const K = primes.map(p => root(Math.cbrt(p))), H = primes.slice(0, 8).map(p => root(Math.sqrt(p)))
  const said = new TextEncoder().encode(text), all = new Uint8Array((said.length + 72 >> 6) * 64), view = new DataView(all.buffer), turn = (x: number, n: number) => x >>> n | x << 32 - n
  all.set(said); all[said.length] = 0x80; view.setUint32(all.length - 4, said.length * 8)
  for (let at = 0; at < all.length; at += 64) {
    const w = Array.from({ length: 16 }, (_, i) => view.getUint32(at + i * 4))
    for (let i = 16; i < 64; i++) { const a = w[i - 15], b = w[i - 2]; w[i] = w[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ a >>> 3) + w[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ b >>> 10) >>> 0 }
    let [a, b, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const x = h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i], y = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c)
      h = g; g = f; f = e; e = d + x >>> 0; d = c; c = b; b = a; a = x + y >>> 0
    }
    [a, b, c, d, e, f, g, h].forEach((x, i) => { H[i] = H[i] + x >>> 0 })
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('')
}
