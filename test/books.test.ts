import test from 'node:test'
import assert from 'node:assert/strict'
import { judge, questions, says, tidy, type Book } from '../server/books.ts'

const book = (title: string, by: string, known: number, also: string[] = [], names: string[] = []): Book => ({ title, by: [by], known, also, names, url: 'x/' + title + by, image: '' })
const all = [book('Dune', 'Frank Herbert', 5000), book('Dune Messiah', 'Frank Herbert', 1100), book('It', 'Stephen King', 12000), book('Daniel Dennett', 'Andrew Brook', 7), book('Amsterdam', 'Ian McEwan', 149), book('Emergence', 'Steven Johnson', 36), book('Emergence', 'Holland, John H.', 7),
  book('Thinking, Fast and Slow', 'Daniel Kahneman', 6600), book('Идиот', 'Фёдор Достоевский', 1800, ['The Idiot'], ['Fyodor Dostoevsky', 'Dostojewski, F.']), book('Mi Hermano', 'Jamaica Kincaid', 47, ['My Brother']), book('Dune (Coles Notes)', 'Frank Herbert', 3)]
const is = (line: string, state: string, title?: string) => { const x = judge(line, all); assert.equal(x.state, state, line); if (title) assert.equal(x.books[0].title, title, line); return x }
test('a book is found by its title, however it is written down', () => {
  is('Dune', 'found', 'Dune'); is('Dune Messiah - Herbert', 'found', 'Dune Messiah'); is('Frank Herbert: Dune (2019) 5/5', 'found', 'Dune'); is('Thinking fast & slow (Kahnemann)', 'found', 'Thinking, Fast and Slow'); is('It - Stephen King', 'found', 'It')
  assert.deepEqual(is('The Idiot', 'found', 'The Idiot').books[0].by, ['Fyodor Dostoevsky']); assert.equal(is('Emergence, John Holland', 'found').books[0].by[0], 'Holland, John H.')
  const line = 'read Dune by Frank Herbert'; assert.deepEqual(is(line, 'found').words.map(([a, b]) => line.slice(a, b)), ['Dune', 'Frank Herbert'])
})
test('a name, a remark or a doubt is not', () => {
  for (const x of ['Daniel Dennett', 'Frank Herbert', 'Stephen King it was great', 'recommended by my brother', 'I talked about sand and worms', 'Summer 2021', 'Emergence of life on earth']) is(x, 'none')
  is('Amsterdam', 'unsure'); is('Emergence', 'unsure')
})
test('what is asked leaves out what a list has around it', () => {
  assert.equal(tidy('  12. [x] **Dune** https://a.org/x'), 'Dune'); assert.equal(tidy('1984'), '1984'); assert.equal(tidy('- 2001: A Space Odyssey'), '2001: A Space Odyssey'); assert.ok(questions('Dune, great read 5/5').includes('dune')); assert.ok(says('loved the idiot so much', 'The Idiot')); assert.ok(!says('the one with ants', 'Dune'))
})
test('a title and what it is about, together or each by itself', () => {
  const some = [book('Sapiens', 'Yuval Noah Harari', 6400), book('Sapiens', 'Book Summary', 28, ['Sapiens: A Brief History of Humankind']), book('Chaos', 'James Gleick', 320, ['Chaos: Making a New Science']), book('Chaos', 'Someone Else', 300, ['Chaos: A Short Introduction']), book('Sync', 'Steven Strogatz', 55)]
  const by = (line: string) => { const x = judge(line, some); return x.state === 'found' ? x.books[0].by[0] : x.state }
  for (const x of ['Sapiens: A Brief History of Humankind', 'Sapiens - a brief history of humankind']) assert.equal(by(x), 'Yuval Noah Harari', x)
  assert.equal(by('Chaos: Making a New Science'), 'James Gleick'); assert.equal(by('Making a New Science'), 'James Gleick'); assert.equal(by('Sync: The Emerging Science of Spontaneous Order'), 'Steven Strogatz'); assert.notEqual(by('Sync: Sarah liked it'), 'Steven Strogatz')
  const asked = questions('Sapiens: A Brief History of Humankind - Harari'); for (const x of ['sapiens', 'a brief history of humankind', 'sapiens harari', 'a brief history of humankind harari']) assert.ok(asked.includes(x), x)
})
test('a paper is found the way it is cited', () => {
  const some = [book('Attention Is All You Need', 'Ashish Vaswani', 9000), book('Emergence', 'Someone', 900)]
  assert.equal(judge('Vaswani, A., Shazeer, N., et al. (2017). Attention is all you need. NeurIPS 30, 5998–6008.', some, 'paper').state, 'found'); assert.notEqual(judge('Emergence', some, 'paper').state, 'found')
})
