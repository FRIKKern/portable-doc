// Every writer keeps a stats block's KPI row: each stat in the shared cases (fixtures/), in the
// goldens and in this test's own (a negative change, a zero change, a stat with no change, a value
// with a unit and a thousands separator, eight stats, the stat-grid name) is written alone by every
// writer in the registry (scripts/lib/writers.mjs), and its output read back as text. Each stat's
// value, unit, label and body come back whole and together, stat by stat in the stats' order: a
// writer that splits a label from its value, lays the stats out in columns that read across, or
// reorders them fails, as one that drops a change's sign or arrow does. A change is the author's
// text (+12%, −3%, ▲ 4, up 3): a stat item holds no delta field of its own, and a verdict is a
// colour, so the sign must ride in the words, where plain text and a screen reader keep it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, docbookText, excusedOf, opmlText, readOf, rtfText, ssmlText } from '../../scripts/lib/writers.mjs';
import { asList, isMap, nonblank } from './util.js';

const STATS = ['stats', 'stat-grid'];
// What a writer gets wrong of a stats block, each with why: [writer, case, why]. This list only
// shrinks: each row must excuse a case in this run.
// Each writer's own, from its file: keeps['stats'].excused on its registry entry.
const EXCUSED = excusedOf('stats');

const item = (label, value, more = {}) => ({ label, value, ...more });
const OWN = {
  'a KPI row with a rise, a fall and no change': {
    type: 'stats',
    items: [item('Signups', '1,204', { unit: 'users', body: '+12% vs last week' }), item('Churn', '-3%'), item('Uptime', '99.9%')],
  },
  'a negative change with a minus sign': { type: 'stats', items: [item('Refunds', '−3%', { body: '−41 orders' }), item('Returns', '2.5%')] },
  'a zero change': { type: 'stats', items: [item('Open bugs', '0%', { body: '±0 vs last sprint' }), item('Closed bugs', '17')] },
  'a stat with no change': { type: 'stats', items: [item('Active teams', '42')] },
  'a value with a unit and a thousands separator': { type: 'stats', items: [item('Revenue', '1,204,350', { unit: 'NOK', body: '+8.4% year on year' })] },
  'a fall shown by colour and by sign': { type: 'stats', items: [item('Margin', '−1.2 pts', { verdict: 'loss' }), item('Growth', '+0.4 pts', { verdict: 'win' })] },
  'eight stats': {
    type: 'stats',
    items: [
      item('Visitors', '18,240', { body: '▲ 4%' }),
      item('Sessions', '22,901', { body: '▼ 2%' }),
      item('Bounce rate', '41%', { body: 'down 3 pts' }),
      item('Pages a visit', '3.4', { body: 'up 0.2' }),
      item('Trials', '312', { body: '↑ 9' }),
      item('Paid', '87', { body: '↓ 1' }),
      item('Refund rate', '1.1%', { body: '+0.1 pts' }),
      item('NPS', '54', { body: '-2' }),
    ],
  },
  'a stat grid': { type: 'stat-grid', items: [item('Renderers today', '5', { body: '+1 this quarter' }), item('Renderers target', '7')] },
};

/** Every stats block of every shared case and golden that validates, and those above, as { where, block }, each once. */
async function sharedStats() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, block] of Object.entries(OWN)) docs.push([`this test: ${name}`, [block]]);
  const found = [];
  const walk = (x, where) => {
    if (Array.isArray(x)) x.forEach((y) => walk(y, where));
    else if (isMap(x)) {
      if (STATS.includes(x.type) && asList(x.items).some(isMap)) found.push({ where, block: x });
      Object.values(x).forEach((y) => walk(y, where));
    }
  };
  for (const [where, blocks] of docs) walk(blocks, where);
  const seen = new Set();
  return found.filter(({ block }) => !seen.has(JSON.stringify(block)) && seen.add(JSON.stringify(block)));
}

/* ── each format's output as the text a reader sees ── */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const entities = (s) => s.replace(/&(?:([a-z]+)|#(\d+)|#x([0-9a-f]+));/gi, (m, e, d, h) => (e ? (ENTITIES[e] ?? m) : String.fromCodePoint(d ? Number(d) : parseInt(h, 16))));
const tags = (s) => s.replace(/<[^>]*>/g, ' ');
// A backslash escape (Markdown, rst, Jira, Typst, LaTeX's \%) shows the character after it.
const escapes = (s) => s.replace(/\\([^A-Za-z0-9\s])/g, '$1');
const zws = (s) => s.replace(/\u200b/g, '');
const READ = {
  markdown: (s) => escapes(s.replace(/\*\*/g, '')),
  text: (s) => s,
  latex: (s) => escapes(s.replace(/\\textbf\{([^}]*)\}/g, '$1')),
  xml: (s) => entities(tags(s)),
  roff: (s) => s.replace(/\\\[(?:mi|u2212)\]/g, '−').replace(/\\f(?:\[[A-Z]*\]|[BIRP])|\\&/g, '').replace(/\\-/g, '-'),
  wikitext: (s) => entities(tags(s)),
  rst: escapes,
  org: zws,
  asciidoc: (s) => escapes(s.replace(/\{empty\}/g, '')),
  docbook: docbookText,
  dita: docbookText,
  opml: opmlText,
  jira: (s) => entities(escapes(s)),
  typst: escapes,
  textile: entities,
  bbcode: (s) => zws(s.replace(/\[\/?[a-z*]+(?:=[^\]]*)?\]/g, '')),
  rtf: rtfText,
  ssml: ssmlText,
  mjml: (s) => entities(tags(s)),
  revealjs: (s) => entities(tags(s)),
  slack: (s) => entities(s.replace(/\*/g, '')),
  discord: (s) => s.replace(/\*\*/g, ''),
  jsonl: chunkText,
  html: (s) => entities(tags(s)),
};

/** A stat's texts as authored, in the order a writer may show them: its value, unit, label and body. */
const textsOf = (it) => ['value', 'unit', 'label', 'body'].map((k) => nonblank(it[k])).filter(Boolean);
const SIGN = /^[+\-−±▲▼↑↓]\s*/;

/**
 * What `text` (a writer's output read as text) gets wrong of `block`'s stats: each stat's texts are
 * found after the last stat's, so a stat split by another's text, or read in another order, is not.
 */
function statsWrongs(block, text) {
  const wrong = [];
  let from = 0;
  for (const [i, it] of asList(block.items).filter(isMap).entries()) {
    const texts = textsOf(it);
    if (!texts.length) continue;
    const at = texts.map((t) => text.indexOf(t, from));
    const missing = texts.filter((_, j) => at[j] === -1);
    if (missing.length) {
      for (const t of missing) {
        const bare = t.replace(SIGN, '');
        const why = bare !== t && text.includes(bare) && !text.includes(t) ? 'drops the sign of' : text.includes(t) ? 'splits or reorders' : 'loses';
        wrong.push(`stat ${i + 1} (${nonblank(it.label) || nonblank(it.value)}): ${why} "${t}"`);
      }
      continue;
    }
    from = at.reduce((end, a, j) => (a + texts[j].length > end ? a + texts[j].length : end), from);
  }
  return wrong;
}

/** The stat fields a block's items hold, for a writer that reads its blocks back. */
const fieldsOf = (block) => asList(block?.items).filter(isMap).map(textsOf);
const readBackStats = (blocks) => {
  const found = [];
  const walk = (x) => (Array.isArray(x) ? x.forEach(walk) : isMap(x) && (STATS.includes(x.type) ? found.push(x) : Object.values(x).forEach(walk)));
  walk(blocks);
  return found;
};

/**
 * What `writer` gets wrong of `block`, written alone. A writer that reads its blocks back keeps a
 * stats block that comes back with the same stats; one it writes as words (round-trip Markdown's
 * stat-grid, a list) is read as text, as every other writer's is.
 */
function wrongs(writer, block) {
  const { output, readBack } = writer.write([block]);
  const back = readBack ? readBackStats(readBack) : [];
  if (back.length === 1 && JSON.stringify(fieldsOf(back[0])) === JSON.stringify(fieldsOf(block))) return [];
  return statsWrongs(block, READ[writer.writes](output));
}

test('every writer keeps each stat whole, with its sign, in order, or a listed row excuses it', async () => {
  // A writer whose file says this test does not read it (keeps['stats'].unread, with why) is left out.
  const read = readOf('stats');
  assert.deepEqual(read.filter((w) => !READ[w.writes]).map((w) => w.name), [], 'a writer whose format this test cannot read');
  const blocks = await sharedStats();
  // The stats and stat-grid goldens are read, maybe first as the shared round-trip cases made of them.
  const shared = blocks.filter(({ where }) => !where.startsWith('this test: ')).map(({ block }) => JSON.stringify(block));
  for (const name of STATS) {
    const { input } = JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8'));
    assert.ok(shared.includes(JSON.stringify(input)), `the ${name} golden is read`);
  }
  const used = new Set();
  const wrong = [];
  for (const { where, block } of blocks) {
    for (const writer of read) {
      const got = wrongs(writer, block);
      if (!got.length) continue;
      const row = EXCUSED.find(([w, c]) => w === writer.name && c === where);
      if (row) used.add(row);
      else wrong.push(`${writer.name}, ${where}: ${got.join('; ')}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} stats blocks written wrong`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, c]) => `${w} ${c}`), [], 'excused rows no case needs: take them out');
  for (const [w, , why] of EXCUSED) assert.ok(nonblank(why), `${w}: an excuse says why`);
});

test('a stat split from its label, stats read across in columns, a lost sign and a fall shown only by colour all fail', () => {
  const block = OWN['a KPI row with a rise, a fall and no change'];
  assert.deepEqual(statsWrongs(block, '1,204 users — Signups: +12% vs last week\n-3% — Churn\n99.9% — Uptime'), []);
  // Columns that read across: the labels in one row, the values in the next.
  assert.notDeepEqual(statsWrongs(block, 'Signups Churn Uptime\n1,204 users +12% vs last week -3% 99.9%'), []);
  // The sign of a rise dropped.
  assert.match(statsWrongs(block, '1,204 users — Signups: 12% vs last week\n-3% — Churn\n99.9% — Uptime').join(), /drops the sign of "\+12% vs last week"/);
  // A fall shown only by a colour class: the text reads 3%, not −3%.
  const colour = '<div class="bp-stat__v">1,204 users</div><div>Signups</div><div>+12% vs last week</div><div class="bp-stat__v bp-stat__v--loss">3%</div><div>Churn</div><div>99.9%</div><div>Uptime</div>';
  assert.match(statsWrongs(block, READ.html(colour)).join(), /stat 2 \(Churn\): drops the sign of "-3%"/);
  // Two stats swapped.
  assert.notDeepEqual(statsWrongs(block, '-3% — Churn\n1,204 users — Signups: +12% vs last week\n99.9% — Uptime'), []);
});
