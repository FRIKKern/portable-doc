// Every text writer is deterministic: each shared case in fixtures/ and each golden is written by
// every writer in the registry (scripts/lib/writers.mjs), and by the text writers it does not hold
// (Slack Block Kit, chat messages, email HTML, and the whole-doc man page and LaTeX that read
// meta), twice in this process and once more on "another machine" (scripts/lib/other-machine.mjs:
// another time zone, locale and random seed), and each output is the same bytes all three times.
// Teams commit what a writer writes and review the diff; that only works when the same doc gives
// the same bytes. The binary writers (docx, EPUB, ipynb) are held by packages/cli/writers-deterministic.test.mjs.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { inChild, onOtherMachine, zoneOffset } from '../../scripts/lib/other-machine.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toChatMessages, toEmailHtml, toLatex, toMan, toSlackBlocks } from './index.js';

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Docs whose meta a writer reads (meta.date in the man page's .TH): dates, a version, a language
// whose case rules differ (Turkish), and numbers a locale would write with other separators.
const DATED = [
  {
    title: 'Istanbul İnfo',
    meta: { date: '2026-12-01', updated: '2026-12-02T23:30:00+14:00', version: '1.2.3', lang: 'tr' },
    blocks: [
      { type: 'heading', level: 1, text: 'İstanbul ıiIİ' },
      { type: 'paragraph', text: 'Fiyat 1234567.89, tarih 2026-12-01T10:00:00Z.' },
      { type: 'list', ordered: true, start: 1000, items: [{ text: 'one' }, { text: 'two' }] },
    ],
  },
  { title: 'Undated', blocks: [{ type: 'paragraph', text: 'No date at all.' }] },
];

// Writers the registry does not hold, each over a whole doc { title?, meta?, blocks }.
const MORE = [
  ['Slack Block Kit', (doc) => JSON.stringify(toSlackBlocks(doc))],
  ['Slack chat messages', (doc) => JSON.stringify(toChatMessages(doc, { flavor: 'slack' }))],
  ['Discord chat messages', (doc) => JSON.stringify(toChatMessages(doc, { flavor: 'discord' }))],
  ['email HTML', (doc) => toEmailHtml(doc)],
  ['man page of the doc', (doc) => toMan(doc)],
  ['LaTeX article of the doc', (doc) => toLatex(doc)],
];

/** Every shared case, every valid golden and the dated docs, as [name, doc]. */
async function docs() {
  const out = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, { blocks }]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, { blocks: [input] }]);
    }
  }
  for (const doc of DATED) out.push([`this test: ${doc.title}`, doc]);
  return out;
}

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const bytesOf = (x) => (typeof x === 'string' ? x : JSON.stringify(x) ?? String(x));
function attempt(write) {
  try {
    return bytesOf(write());
  } catch (error) {
    // A writer that throws must throw the same way everywhere too.
    return `throws: ${error?.message ?? error}`;
  }
}

/** `<doc> :: <writer>` to the hash of what the writer writes, for every doc and every writer. */
async function outputs() {
  const out = {};
  for (const [name, doc] of await docs()) {
    for (const w of WRITERS) out[`${name} :: ${w.name}`] = hash(attempt(() => w.write(doc.blocks).output));
    for (const [writer, write] of MORE) out[`${name} :: ${writer}`] = hash(attempt(() => write(doc)));
  }
  return out;
}

if (inChild()) {
  process.stdout.write(JSON.stringify({ zone: zoneOffset(), outputs: await outputs() }));
} else {
  test('every text writer writes the same bytes twice, and on another machine (time zone, locale, random seed)', async () => {
    const first = await outputs();
    const keys = Object.keys(first);
    // No skip-pass (Z8): every writer ran over the shared cases, the goldens and the dated docs.
    const written = (await docs()).length;
    assert.ok(written > 100, `only ${written} docs`);
    for (const writer of [...WRITERS.map((w) => w.name), ...MORE.map(([n]) => n)]) assert.equal(keys.filter((k) => k.endsWith(` :: ${writer}`)).length, written, `${writer}: wrote every doc once`);
    assert.ok(keys.some((k) => k.startsWith('goldens/blocks/')), 'no golden was written');
    assert.ok(keys.some((k) => k.startsWith('this test: Istanbul')), 'the dated doc was not written');
    const again = await outputs();
    const twice = keys.filter((k) => again[k] !== first[k]);
    assert.deepEqual(twice, [], `${twice.length} outputs differ the second time in one process`);
    const other = onOtherMachine(import.meta.url);
    assert.equal(other.zone, -840, 'the other machine runs fourteen hours ahead of UTC');
    assert.deepEqual(Object.keys(other.outputs).sort(), [...keys].sort(), 'the other machine wrote the same docs with the same writers');
    const moved = keys.filter((k) => other.outputs[k] !== first[k]);
    assert.deepEqual(moved, [], `${moved.length} outputs differ on another machine`);
  });
}
