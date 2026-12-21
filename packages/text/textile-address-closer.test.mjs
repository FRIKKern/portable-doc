// SPDX-License-Identifier: Apache-2.0
// toTextile: a web address in a mark's words stays as written only up to a _ - or + that import would read as
// that mark's closer, one that stands before a stop, a space, another mark sign or the end. From there the
// address's characters are character references, so underline https://e.x/p+; and strike https://e.x/p?-
// read back as the mark and its words, not a mark cut short or no mark at all.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTextile } from './textile.js';
import { fromTextile } from './textile-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const NODE = { bold: 'strong', italic: 'em', strike: 'strikethrough', underline: 'underline' };
/** Each character of a paragraph's words with the marks over it, however import nests them. */
function marked(nodes, marks = [], out = []) {
  for (const n of nodes) {
    const here = [...marks, ...(n.marks ?? []).map((m) => NODE[m] ?? m)];
    if (n.type === 'text') for (const ch of n.value) out.push(`${ch}:${[...new Set(here)].sort().join('+')}`);
    else marked(n.children ?? [], n.type === 'link' ? here : [...here, n.type], out);
  }
  return out;
}
const readsBack = (content, why) => {
  const out = toTextile({ blocks: [p(...content)] });
  const back = fromTextile(out).doc.blocks;
  assert.equal(back.length, 1, `${why}: ${out}`);
  assert.deepEqual(marked(back[0].content), marked(content), `${why}: ${out}`);
  return out;
};

test("a mark whose address ends in the mark's own sign, or holds it before a stop, reads back as the mark", () => {
  for (const [mark, sign] of [['underline', '+'], ['strike', '-'], ['italic', '_']]) {
    for (const words of [`https://e.x/p${sign}`, `https://e.x/p${sign};`, `https://e.x/p?${sign}`, `https://e.x/a${sign}.b`, `go https://e.x/a${sign}${sign} now`, `https://e.x/😀${sign}`]) {
      readsBack([t('see '), t(words, [mark]), t(' then')], `${mark} ${words}`);
      readsBack([t(words, [mark])], `${mark} ${words} alone`);
    }
  }
  // Under two marks, and the mark as a node holding the address beside other words.
  readsBack([t('https://e.x/a_.', ['bold', 'italic'])], 'bold italic');
  readsBack([{ type: 'underline', children: [t('a '), t('https://e.x/b+', ['bold'])] }, t(' c')], 'underline node');
  readsBack([{ type: 'strikethrough', children: [t('https://e.x/b-c-'), t(' d')] }], 'strike node');
});

test('an address whose _ - or + stands before a word character stays as written, so Redmine links it whole', () => {
  assert.equal(toTextile({ blocks: [p(t('see https://example.com/a_b-c+d now'))] }), 'see https://example.com/a_b-c+d now\n');
  assert.equal(readsBack([t('https://e.x/a_b-c+d', ['underline'])], 'inner signs'), '+https://e.x/a_b-c+d+\n');
  // Where the address is cut, it is cut at the sign: the rest is references, the start still as written.
  assert.equal(toTextile({ blocks: [p(t('https://e.x/p+;', ['underline']))] }), '+https://e.x/p&#43;;+\n');
});

test('an address out of any mark is written as on main, whatever sign it ends in, so Redmine links it whole', () => {
  for (const words of ['https://e.x/p+;', 'https://e.x/p?-', 'https://e.x/p_', 'https://e.x/a-.b']) {
    assert.equal(toTextile({ blocks: [p(t(`see ${words} now`))] }), `see ${words} now\n`, words);
    assert.equal(toTextile({ blocks: [p(t(words))] }), `${words}\n`, `${words} alone`);
    readsBack([t('see '), t(words), t(' now')], `${words} unmarked`);
  }
  // Beside a mark, not in it, the address is still as written.
  assert.equal(toTextile({ blocks: [p(t('a', ['bold']), t(' https://e.x/p_'))] }), '*a* https://e.x/p_\n');
  // In a link's words out of any mark, the address is the words as written too.
  assert.equal(toTextile({ blocks: [p({ type: 'link', href: 'https://e.x/', children: [t('https://e.x/p+;')] })] }), '"https://e.x/p+;":https://e.x/\n');
});

test("an image's or a figure's caption, written in _ _, is a mark's words: its address ends before an _ import would end it at", () => {
  const img = { type: 'image', src: 'https://e.x/i.png', alt: 'map' };
  assert.equal(toTextile({ blocks: [{ type: 'figure', caption: 'from https://e.x/p_', child: img }] }), '!https://e.x/i.png(map)!\n\n_from https://e.x/p&#95;_\n');
  assert.equal(toTextile({ blocks: [{ type: 'figure', caption: 'from https://e.x/p_', child: p(t('x')) }] }), 'x\n\n_from https://e.x/p&#95;_\n');
});

test('a long address of signs before stops in a mark is written in linear time and reads back', () => {
  const words = `https://e.x/${'a+.'.repeat(60_000)}+`;
  const content = [t(words, ['underline'])];
  const out = underBudget(250, () => toTextile({ blocks: [p(...content)] }));
  // Compared as one string: a diff of 180,000 entries would take the runner minutes to print.
  assert.ok(marked(fromTextile(out).doc.blocks[0].content).join('\n') === marked(content).join('\n'), 'reads back as the underline and its words');
});
