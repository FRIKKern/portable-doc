// SPDX-License-Identifier: Apache-2.0
// fromDita keeps a link or image whose address holds a space, < or >, as that address with the
// character percent-escaped. Before, a link with one was read as its words alone, its address lost
// with no notice (`href="my topic.dita"`, a web address toDita wrote with a space), and an image with
// a < or > was dropped as unsafe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromDita } from './dita-import.js';
import { toDita } from './dita.js';

const topic = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n<topic id="t"><title>T</title><body>${body}</body></topic>\n`;
const first = (dita) => fromDita(dita).doc.blocks[0];

test('a link whose address holds a space keeps it, the space as %20', () => {
  const p = first(topic('<p>See <xref href="my topic.dita#t/x">the topic</xref> now.</p>'));
  assert.deepEqual(p.content, [
    { type: 'text', value: 'See ' },
    { type: 'link', href: './my%20topic.dita#t/x', children: [{ type: 'text', value: 'the topic' }] },
    { type: 'text', value: ' now.' },
  ]);
});

test('a web link with a space, < or > keeps its address, each percent-escaped', () => {
  for (const [href, want] of [
    ['https://e.example/a b', 'https://e.example/a%20b'],
    ['https://e.example/a&lt;b', 'https://e.example/a%3Cb'],
    ['https://e.example/a&gt;b', 'https://e.example/a%3Eb'],
  ]) {
    const p = first(topic(`<p><xref href="${href}" scope="external">w</xref></p>`));
    assert.deepEqual(p.content, [{ type: 'link', href: want, children: [{ type: 'text', value: 'w' }] }], href);
  }
});

test("toDita's link with a space in its address reads back as a link to it", () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'link', href: 'https://e.example/a b', children: [{ type: 'text', value: 'w' }] }] }] };
  const [link] = first(toDita(doc)).content;
  assert.equal(link.type, 'link');
  assert.equal(link.href, 'https://e.example/a%20b');
});

test('an image whose address holds a < or > is kept, not dropped', () => {
  const { doc, notices } = fromDita(topic('<image href="https://e.example/a&gt;b.png"><alt>pic</alt></image>'));
  assert.deepEqual(doc.blocks[0], { type: 'image', src: 'https://e.example/a%3Eb.png', alt: 'pic' });
  assert.deepEqual(notices.filter((n) => n.code === 'dita_image_dropped'), []);
});

test('an unsafe address is still words only, and an in-topic id with a space still no link', () => {
  assert.deepEqual(first(topic('<p><xref href="javascript:alert(1) x">w</xref></p>')).content, [{ type: 'text', value: 'w' }]);
  assert.deepEqual(first(topic('<p><xref href="#t/a b">w</xref></p>')).content, [{ type: 'text', value: 'w' }]);
});
