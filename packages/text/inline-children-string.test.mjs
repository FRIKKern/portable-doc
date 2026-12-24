// SPDX-License-Identifier: Apache-2.0
// The schema lets an inline node's children be a list, one string or one node. Markdown, BBCode, Neorg and
// txt2tags write the words of each, so a bold word given as a plain string is not dropped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromBBCode, fromMarkdown, toBBCode, toMarkdown } from './index.js';
import { fromNorg } from './norg-import.js';
import { fromTxt2tags } from './txt2tags-import.js';
import { toNorg } from './writers/norg.js';
import { toTxt2tags } from './writers/txt2tags.js';

const t = (value) => ({ type: 'text', value });
const WRITERS = {
  Markdown: [toMarkdown, fromMarkdown],
  BBCode: [(blocks) => toBBCode({ blocks }), (s) => fromBBCode(s).doc.blocks],
  Neorg: [(blocks) => toNorg({ blocks }), (s) => fromNorg(s).doc.blocks],
  txt2tags: [toTxt2tags, (s) => fromTxt2tags(s).doc.blocks],
};
const link = (children) => ({ type: 'link', href: 'https://example.com/a', children });

test('children given as one string or one node are written as the same children in a list', () => {
  for (const type of ['strong', 'em', 'strike', 'link']) {
    const node = (children) => (type === 'link' ? link(children) : { type, children });
    const doc = (children) => [{ type: 'paragraph', content: [t('This is '), node(children), t('!')] }];
    for (const children of ['important', t('important')]) {
      assert.deepEqual(validate({ blocks: doc(children) }), { ok: true }, 'the schema allows these children');
      for (const [name, [write, read]] of Object.entries(WRITERS)) {
        assert.equal(write(doc(children)), write(doc([t('important')])), `${name} ${type}`);
        assert.match(JSON.stringify(read(write(doc(children)))), /"important"/, `${name} ${type}`);
      }
    }
  }
});

test('strong strings side by side are one bold run in txt2tags', () => {
  const s = (children) => ({ type: 'strong', children });
  assert.equal(toTxt2tags([{ type: 'paragraph', content: [s('a'), s('b')] }]), '\n**ab**\n');
});
