import test from 'node:test'
import assert from 'node:assert/strict'
import { arxivId, fromArxiv, merge, paperUrl, type Paper } from '../server/papers.ts'

test('a paper of arXiv is recognised however it is given', () => {
  for (const x of ['https://arxiv.org/abs/1706.03762v7', 'arXiv:1706.03762', '1706.03762', 'http://arxiv.org/pdf/1706.03762.pdf']) assert.equal(arxivId(x), '1706.03762', x)
  assert.equal(arxivId('https://arxiv.org/abs/hep-th/9901001'), 'hep-th/9901001'); for (const x of ['attention 2017', 'https://a.org/1706.03762', '12345.6']) assert.equal(arxivId(x), undefined, x)
  const [p] = fromArxiv('<feed><title>q</title><entry><id>http://arxiv.org/abs/2012.06333v1</id><title>Sheaf\n  Neural &amp; Networks</title><published>2020-12-08T00:00:00Z</published><author><name>Jakob Hansen</name></author></entry></feed>')
  assert.deepEqual([p.title, p.by, p.year, p.arxiv], ['Sheaf Neural & Networks', ['Jakob Hansen'], 2020, '2012.06333'])
})
test('the same paper from several places is one', () => {
  const a = (x: Partial<Paper>): Paper => ({ title: 'Attention Is All You Need', by: ['Ashish Vaswani', 'Noam Shazeer'], ...x })
  const got = merge([[a({ arxiv: '1706.03762', year: 2017 }), a({ title: 'Not All Attention Is All You Need', by: ['B. Wu'], arxiv: '2104.04692' })],
    [a({ doi: '10.48550/arxiv.1706.03762', cited: 132883 }), a({ by: ['J. M. Bishop'], doi: '10.1201/x' })], [a({ title: 'Attention is all you need.', by: ['A. Vaswani'], doi: '10.5555/nips', venue: 'NeurIPS' })]], 'attention is all you need')
  assert.equal(got.length, 3); assert.deepEqual([got[0].arxiv, got[0].doi, got[0].venue, got[0].cited, got[0].by.length], ['1706.03762', '10.5555/nips', 'NeurIPS', 132883, 2]); assert.equal(paperUrl(got[0]), 'https://arxiv.org/abs/1706.03762'); assert.equal(paperUrl(got[1]), 'https://doi.org/10.1201/x')
  // What brings two together: a preprint under another title, and what it became.
  assert.equal(merge([[a({ title: 'Old name', arxiv: '1.1' })], [a({ title: 'New name', doi: '10.1/a' })], [a({ title: 'New name', doi: '10.1/a', arxiv: '1.1' })]], 'name').length, 1)
})
