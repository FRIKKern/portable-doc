// The playground render's in-doc links: the render writes each heading id with the playground's
// prefix, and targetIdOf turns a plain #name link into one of those ids; anything else gives null.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { ID_PREFIX, targetIdOf } from './playground/anchor-jump.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const idsOf = (html) => [...html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]);

test('the render writes a prefixed id for each heading anchor, and each #anchor link lands on one', () => {
  assert.equal(ID_PREFIX, 'pgdoc-');
  const ids = idsOf(renderPortableDocument(starter.blocks, { headingIds: true, idPrefix: ID_PREFIX }));
  const plain = headingAnchors(starter);
  assert.ok(plain.length >= 2, 'the starter has headings');
  assert.deepEqual(ids, plain.map((a) => `${ID_PREFIX}${a.id}`));
  for (const { id } of plain) assert.ok(ids.includes(targetIdOf(`#${id}`, ID_PREFIX)), id);
  assert.equal(targetIdOf('#intro'), 'pgdoc-intro', 'the prefix defaults to the playground one');
  assert.equal(targetIdOf('#caf%C3%A9', 'p-'), 'p-café', 'a percent-encoded name is decoded');
});

test('targetIdOf gives null for anything but a plain #name', () => {
  for (const href of ['#doc=json.x', '#example=intro', 'https://x', '#', '', '#a b', '#%E0%A4%A', null, undefined]) {
    assert.equal(targetIdOf(href, ID_PREFIX), null, String(href));
  }
});
