// SPDX-License-Identifier: Apache-2.0
// A paper-links block outside the app: Markdown, plain text, chat and email write its title, its
// description and a list of its refs, each its title linking to its address (a doc's own path, a
// web address, else the app's /papers/<slug>) with why it matters. An address safeUrl refuses
// (javascript:) is the title's words alone, as a link's would be.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';
import { paperLinkRefs, refAddress } from './paper-links.js';

const block = {
  type: 'paper-links',
  title: 'See also',
  description: 'Reading that gives this page its context.',
  refs: [
    { slug: './guide.json#install', title: 'The setup guide', reason: 'It shows the first run.' },
    { slug: 'https://example.com/tides', title: 'Tide tables', description: 'High and low water.', reason: 'Plan the crossing.' },
  ],
};
const unsafe = { type: 'paper-links', refs: [{ slug: 'javascript:alert(1)', title: 'Click me', reason: 'Never runs.' }] };

test('the shared reader gives each ref its address: a doc path and a web address as written, a bare slug as its paper', () => {
  assert.equal(refAddress('./guide.json#install'), './guide.json#install');
  assert.equal(refAddress('../notes/a.json'), '../notes/a.json');
  assert.equal(refAddress('https://example.com/tides'), 'https://example.com/tides');
  assert.equal(refAddress('example-authoring-guide'), '/papers/example-authoring-guide');
  // A reason that only repeats the description is said once; reasons keyed by slug fill in.
  const refs = paperLinkRefs({ refs: [{ slug: 'a', description: 'Same words.', reason: 'same words' }, 'b'], reasons: { b: 'From the map.' } });
  assert.deepEqual(refs.map((r) => [r.title, r.href, r.reason]), [['a', '/papers/a', ''], ['b', '/papers/b', 'From the map.']]);
});

test('Markdown writes the title, the description and a list of linked refs with their reasons', () => {
  assert.equal(
    toMarkdown([block]),
    [
      '**See also**',
      '',
      'Reading that gives this page its context.',
      '',
      '- [The setup guide](./guide.json#install) — Why it matters: It shows the first run.',
      '- [Tide tables](https://example.com/tides) — High and low water. Why it matters: Plan the crossing.',
      '',
    ].join('\n'),
  );
});

test('plain text writes each ref with its address after its title', () => {
  const out = toPlainText([block]);
  assert.match(out, /^See also\n\nReading that gives this page its context\.\n\n/);
  assert.match(out, /- The setup guide \(\.\/guide\.json#install\) — Why it matters: It shows the first run\./);
  assert.match(out, /- Tide tables \(https:\/\/example\.com\/tides\) — High and low water\. Why it matters: Plan the crossing\./);
});

test('chat writes the refs as links too', () => {
  const [message] = toChatMessages([block], { flavor: 'discord' });
  assert.match(message, /See also/);
  assert.match(message, /The setup guide/);
  assert.match(message, /https:\/\/example\.com\/tides/);
  assert.match(message, /Plan the crossing\./);
});

test('email writes the title as a heading and links the web ref; a doc path is its words, as for any link', () => {
  const html = toEmailHtml([block]);
  assert.match(html, /<h2 [^>]*>See also<\/h2>/);
  assert.match(html, /<p [^>]*>Reading that gives this page its context\.<\/p>/);
  assert.match(html, /<li [^>]*><span>The setup guide — Why it matters: It shows the first run\.<\/span><\/li>/);
  assert.match(html, /<a href="https:\/\/example\.com\/tides" [^>]*>Tide tables<\/a> — High and low water\. Why it matters: Plan the crossing\./);
  assert.ok(!html.includes('guide.json'), html);
  // No ref with a slug: nothing, as the page writes nothing.
  assert.equal(toEmailHtml([{ type: 'paper-links', title: 'Empty', refs: [] }]), toEmailHtml([]));
});

test('a javascript: ref is its words alone in every writer, under the default title', () => {
  for (const out of [toMarkdown([unsafe]), toPlainText([unsafe]), toEmailHtml([unsafe]), toChatMessages([unsafe], { flavor: 'slack' }).join('\n')]) {
    assert.ok(!/javascript/i.test(out), out);
    assert.match(out, /Explore the work/);
    assert.match(out, /Click me/);
    assert.match(out, /Never runs\./);
  }
});

test('a reason is matched to its description without its end dots, in linear time on a long run of dots', () => {
  const dots = '.'.repeat(100_000);
  const reasonOf = (reason, description) => paperLinkRefs({ refs: [{ slug: 'a', reason, description }] })[0].reason;
  // Only the dots that end it are dropped: a run of dots before a letter stays and is compared as written.
  assert.equal(reasonOf('Same words....', 'same words'), '');
  assert.equal(reasonOf('Same words', 'SAME WORDS...'), '');
  assert.equal(reasonOf('a..b', 'a.b'), 'a..b');
  assert.equal(reasonOf('...', 'x'), '...');
  // A long run of dots before a last letter is read once, not once per dot.
  const long = `${dots}x`;
  assert.equal(underBudget(250, () => reasonOf(long, long.toUpperCase())), '');
  assert.equal(underBudget(250, () => reasonOf(`${long}.`, `${dots}y`)), `${long}.`);
  assert.equal(underBudget(250, () => reasonOf(`${dots}x${dots}`, `${dots}X`)), '');
});
