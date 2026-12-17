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
