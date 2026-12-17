import test from 'node:test'
import assert from 'node:assert/strict'
import { finder, folderOf } from '../nexus/links.ts'
import { htmlNote, parse } from '../nexus/notes.ts'

const all = ['README.md', 'docs/README.md', 'docs/setup.md', 'docs/deep/More things.md', 'src/main.ts', 'img/logo.png', 'other/setup.md', 'page.html'].map(path => ({ id: path, path, title: path === 'docs/setup.md' ? 'Setting up' : path.split('/').pop()! }))

test('links are found however they are written', () => {
  const x = parse('a.md', `[[One]] [[Two#part|2]] [a](docs/setup) [b](<docs/My note.md>) [c](x.md "t") [w](https://en.wikipedia.org/wiki/A_(b)) <a href="docs/">d</a> <img src='img/logo.png'>\n[ref]: ./r.md\n[^1]: note\nhttps://a.org/x. [[file:org.org][Org]] \`[no](code.md)\` [m](mailto:a@b.c) [h](#here)`).links
  for (const want of ['One', 'Two', 'docs/setup', 'docs/My note.md', 'x.md', 'https://en.wikipedia.org/wiki/A_(b)', 'docs/', 'img/logo.png', './r.md', 'https://a.org/x', 'org.org']) assert.ok(x.includes(want), want + ' in ' + x)
  for (const not of ['code.md', 'mailto:a@b.c', '#here', 'note']) assert.ok(!x.includes(not), not)
})
test('and lead to what is meant, from where they are said', () => {
  const find = finder(all, 'https://github.com/Orbit/Mines.git'), is = (to: string, from: string | undefined, want: string | undefined) => assert.equal(find(to, from), want, `${to} from ${from}`)
  is('setup.md', 'docs/README.md', 'docs/setup.md'); is('setup', 'other/x.md', 'other/setup.md'); is('../README.md', 'docs/setup.md', 'README.md'); is('README.md', 'docs/setup.md', 'docs/README.md')
  is('docs/', 'README.md', 'docs/README.md'); is('./docs', 'README.md', 'docs/README.md'); is('/docs/setup.md', 'other/setup.md', 'docs/setup.md'); is('deep/More%20things.md', 'docs/setup.md', 'docs/deep/More things.md')
  is('More things', 'README.md', 'docs/deep/More things.md'); is('Setting up', 'README.md', 'docs/setup.md'); is('main.ts', undefined, 'src/main.ts'); is('setup.md#how', 'docs/README.md', 'docs/setup.md')
  for (const x of ['https://github.com/orbit/mines/blob/main/docs/setup.md#a', 'https://github.com/Orbit/Mines/blob/feature/new/docs/setup.md', 'https://raw.githubusercontent.com/Orbit/Mines/main/docs/setup.md']) is(x, 'README.md', 'docs/setup.md')
  is('https://github.com/Orbit/Mines/tree/main/docs', '', 'docs/README.md'); is('https://github.com/Orbit/Mines', '', 'README.md'); is('https://github.com/Orbit/Mines-two/blob/main/README.md', '', undefined); is('https://github.com/Orbit/Mines/issues/4', '', undefined)
  is('https://example.com/docs/setup.md', '', undefined); is('gone/README.md', 'README.md', undefined); is('nowhere', 'README.md', undefined); is('#x', 'README.md', undefined)
})
test('also on the web, and in Notion', () => {
  const web = finder([{ id: 'a', path: '/', title: 'Home', url: 'https://www.a.org/' }, { id: 'b', path: '/blog/one/', title: 'One', url: 'https://a.org/blog/one/' }]); assert.equal(web('http://a.org'), 'a'); assert.equal(web('https://a.org/blog/one?utm_source=x#top'), 'b'); assert.equal(web('https://b.org/blog/one'), undefined)
  const id = '12345678-1234-1234-1234-123456789abc', notion = finder([{ id: 'n', path: id, title: 'Plan' }]); for (const x of [id, 'https://www.notion.so/team/Plan-12345678123412341234123456789abc?pvs=4', '/12345678123412341234123456789abc']) assert.equal(notion(x), 'n', x)
  assert.equal(folderOf('a/b/c.md'), 'a/b'); assert.equal(folderOf('/blog/2024/05/post/'), 'blog'); assert.equal(folderOf('https://a.org/notes/x'), 'notes'); assert.equal(folderOf(id + '/x/y.pdf'), ''); assert.equal(folderOf(id, 'Plans/Old'), 'Plans/Old'); assert.equal(folderOf('/'), '')
})
test('web pages kept as files lead to each other', () => {
  const x = htmlNote('site/a.html', '<title>A</title><body><a href="b.html">B</a> <a href="https://x.org/">X</a> <img src="../i/p.png"></body>'); assert.equal(x.title, 'A'); assert.match(x.text, /\[B\]\(\/site\/b\.html\)/); assert.match(x.text, /\(https:\/\/x\.org\/\)/); assert.match(x.text, /!\[\]\(\/i\/p\.png\)/)
})
test('the first picture of a note is found, however it is written, and a badge is none', async () => {
  const { picturesIn } = await import('../nexus/notes.ts')
  assert.deepEqual(picturesIn('![build](https://img.shields.io/x.svg) a ![[My photo.png|300]] ![x](img/a%20b.jpg "t") <img width=3 src="c.svg"> `![no](no.png)` ![[other note]] ![y](https://a.org/pic?id=1)'), ['My photo.png', 'img/a%20b.jpg', 'c.svg', 'https://a.org/pic?id=1'])
})
