// A duel and a pipeline keep their shape in the text writers: a duel is a table of a blank corner and
// its two legends over a row per label (a list item per row in chat, which has no tables), a pipeline
// an ordered list of its stages. The email writer shows both too, styled inline, where it left them out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

const duel = {
  type: 'duel',
  legendA: 'Free',
  legendB: 'Pro',
  rows: [
    { label: 'Seats', valueA: '1', valueB: '10' },
    { label: 'Storage', valueA: '5', valueB: '100', unit: 'GB' },
    { label: 'Support', valueA: 'Forum', valueB: 'Phone', source: 'https://example.com/plans' },
  ],
};
const pipeline = {
  type: 'pipeline',
  nodes: [
    { kind: 'source', title: 'Ingest', detail: 'reads the queue' },
    { title: 'Transform', files: 'map.js' },
    {},
    { title: 'Review', source: 'checklist' },
    { kind: 'gate', title: 'Publish' },
  ],
};

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const wordsOf = (x) => (typeof x === 'string' ? wordsIn(x) : Array.isArray(x) ? x.flatMap(wordsOf) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => wordsOf(v)) : []);
// An HTML's text and each link's address, as writers-block-coverage.test.mjs reads it.
const htmlText = (html) => html.replace(/<[^>]*>/g, (tag) => ` ${[...tag.matchAll(/\bhref="([^"]*)"/g)].map((m) => m[1]).join(' ')} `).replace(/&amp;/g, '&');

test('Markdown writes a duel as a table of its legends and a pipeline as an ordered list', () => {
  const md = toMarkdown([duel, pipeline]);
  assert.ok(md.includes('| | Free | Pro |\n| --- | --- | --- |\n| Seats | 1 | 10 |\n| Storage | 5 GB | 100 GB |\n| Support | Forum | Phone |'), md);
  assert.ok(md.includes('Source: [example.com/plans](https://example.com/plans)'), md);
  assert.ok(md.includes('1. **Ingest** (source) — reads the queue\n2. **Transform** — map.js\n3. **Review** — checklist\n4. **Publish** (gate)'), md);
});

test('plain text writes the duel in aligned columns and the pipeline as a numbered list', () => {
  const text = toPlainText([duel, pipeline]);
  assert.match(text, /^ +Free +Pro\n-+ +-+ +-+\nSeats +1 +10\nStorage +5 GB +100 GB\nSupport +Forum +Phone$/m);
  assert.ok(text.includes('1. Ingest (source) — reads the queue\n2. Transform — map.js\n3. Review — checklist\n4. Publish (gate)'), text);
});

test('chat writes each duel row as a list item with both legends, and the pipeline as a numbered list', () => {
  const [slack] = toChatMessages([duel, pipeline], { flavor: 'slack' });
  assert.ok(slack.includes('• *Seats* — Free: 1 · Pro: 10\n• *Storage* — Free: 5 GB · Pro: 100 GB\n• *Support* — Free: Forum · Pro: Phone\nSource: <https://example.com/plans|example.com/plans>'), slack);
  assert.ok(slack.includes('1. Ingest (source) — reads the queue\n2. Transform — map.js'), slack);
  const [discord] = toChatMessages([{ ...duel, rows: [{ label: 'Speed', valueA: '1', valueB: '2', delta: '+100 %' }] }], { flavor: 'discord' });
  assert.equal(discord, '- **Speed** — Free: 1 · Pro: 2 · Change: +100 %');
  // A duel with no legend has no comparison: its placeholder, as plain text writes it.
  assert.deepEqual(toChatMessages([{ ...duel, legendB: '' }], { flavor: 'slack' }), ['duel — no data']);
});

test('email writes the duel as an inline-styled table and the pipeline as an ordered list', () => {
  const html = toEmailHtml([duel, pipeline]);
  assert.doesNotMatch(html, /\sclass=/);
  assert.match(html, /<table role="presentation" style="[^"]+"><thead><tr><th align="left" style="[^"]+"><span><\/span><\/th><th align="left" style="[^"]+"><span>Free<\/span><\/th><th align="left" style="[^"]+"><span>Pro<\/span><\/th><\/tr><\/thead>/);
  assert.match(html, /<tr><td style="[^"]+"><span>Storage<\/span><\/td><td style="[^"]+"><span>5 GB<\/span><\/td><td style="[^"]+"><span>100 GB<\/span><\/td><\/tr>/);
  assert.ok(html.includes('Source: <a href="https://example.com/plans" style="color:#1e5347;text-decoration:underline">example.com/plans</a>'), html);
  const items = [...html.matchAll(/<li style="[^"]+">(.*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
  assert.deepEqual(items, ['Ingest (source) — reads the queue', 'Transform — map.js', 'Review — checklist', 'Publish (gate)']);
  assert.match(html, /<ol style="[^"]+"><li/);
  assert.equal(toEmailHtml([{ ...duel, rows: [] }, { type: 'pipeline', nodes: [{}] }]), toEmailHtml([]));
});

test('every word of the duel and the pipeline is in each text form', () => {
  const outputs = {
    markdown: toMarkdown([duel, pipeline]),
    text: toPlainText([duel, pipeline]),
    slack: toChatMessages([duel, pipeline], { flavor: 'slack' }).join('\n'),
    discord: toChatMessages([duel, pipeline], { flavor: 'discord' }).join('\n'),
    email: htmlText(toEmailHtml([duel, pipeline])),
  };
  const want = [...new Set(wordsOf([duel, pipeline]))];
  assert.ok(want.length > 20, 'no skip-pass: the blocks hold words');
  for (const [name, out] of Object.entries(outputs)) {
    const got = new Set(wordsIn(out));
    assert.deepEqual(want.filter((w) => !got.has(w)), [], name);
  }
});
