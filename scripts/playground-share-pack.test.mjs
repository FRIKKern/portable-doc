// Share link's `pack` form: common keys swapped for one-byte tokens and a laid-out doc sent
// minified, before raw DEFLATE. Every example comes back as it was sent, the starter's link is
// at least a quarter shorter than its `deflate` link, old links still open, and a small pack
// link cannot unpack past the cap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { playgroundExamples } from './playground/examples.mjs';
import { decodeShare, encodeShare } from './playground/share.js';

const examples = playgroundExamples();
const starter = examples.find((example) => example.id === 'starter');
const pretty = (doc) => JSON.stringify(doc, null, 2);
const deflateLink = (text) => `#doc=deflate.${zlib.deflateRawSync(Buffer.from(text)).toString('base64url')}`;
const packLink = (text) => `#doc=pack.${zlib.deflateRawSync(Buffer.from(text)).toString('base64url')}`;

test('the starter and every Block types example come back from a pack link as sent', async () => {
  const blocks = examples.filter((example) => example.group === 'Block types');
  assert.ok(blocks.length > 10, 'the menu has Block types examples');
  for (const { id, doc } of [starter, ...blocks]) {
    for (const text of [pretty(doc), JSON.stringify(doc), `${pretty(doc)}\n`]) {
      const hash = await encodeShare(text);
      assert.equal(await decodeShare(hash), text, id);
    }
    assert.match(await encodeShare(pretty(doc)), /^#doc=pack\./, `${id}: the laid-out doc packs shortest`);
  }
});

test("the starter's pack link is at least 25% shorter than its deflate link", async () => {
  const text = pretty(starter.doc);
  const packed = await encodeShare(text);
  const old = deflateLink(text);
  assert.ok(packed.length <= old.length * 0.75, `pack ${packed.length} chars, deflate ${old.length}`);
});

test('json and deflate links made the old way still open, and a text with a token byte still travels', async () => {
  const text = pretty(starter.doc);
  assert.equal(await decodeShare(`#doc=json.${Buffer.from(text).toString('base64url')}`), text);
  assert.equal(await decodeShare(deflateLink(text)), text);
  for (const odd of ['not json {', '\u0001 a control byte', '{ "blocks": [] }', '"\\n"', '\u001f{"type":"x"}']) assert.equal(await decodeShare(await encodeShare(odd)), odd);
});

test('a pack link that would unpack past the cap is refused, and a damaged one says so', async () => {
  const tokens = packLink('\u0000'.repeat(200_000)); // each token a 24-byte phrase: 4.8 MB
  assert.ok(tokens.length < 2_000, `${tokens.length} chars`);
  await assert.rejects(decodeShare(tokens), /^Error: This link holds a doc too big to open \(over 2 MB\)$/);
  const deep = packLink(`\u001f${'['.repeat(5000)}${']'.repeat(5000)}`); // laid out: about 50 MB of indents
  await assert.rejects(decodeShare(deep), /too big to open/);
  const fits = `\u001f${'['.repeat(999)}${']'.repeat(999)}`;
  assert.equal(await decodeShare(packLink(fits)), JSON.stringify(JSON.parse(fits.slice(1)), null, 2), 'depth 999 lays out under the cap');
  await assert.rejects(decodeShare(packLink('\u001f{"blocks":')), /^Error: This link is damaged: its packed doc does not unpack$/);
  await assert.rejects(decodeShare(`#doc=pack.${Buffer.from('not deflate').toString('base64url')}`), /does not unpack/);
  await assert.rejects(decodeShare('#doc=pack.'), /^Error: This link is broken: it holds no doc$/);
});
