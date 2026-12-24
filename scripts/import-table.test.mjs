// SPDX-License-Identifier: Apache-2.0
// One rule for the imports in the table: the same made-up secrets are hidden in all of them,
// and the same ordinary values stay as written. The cases and how each format writes them are in fixtures/import-table.mjs. A format import
// registers with no line there, and none in as-written.json, fails here. `node scripts/import-table.test.mjs --table`
// prints the table: per import, how many are shown and how many ordinary values are gone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { formatRows } from '../packages/cli/import-format-rows.js';
import { INPUT_FORMATS } from '../packages/cli/import-formats.js';
import { FLOOR, harmless } from '../packages/text/secret-floor.js';
import { SETTINGS } from '../packages/cli/refused-files.js';
import { secret as addressField } from '../packages/text/url-mask-readers.js';
import { CASES, FIELD_NAMES, IMPORTS, PLACES } from './fixtures/import-table.mjs';

const AS_WRITTEN = JSON.parse(fs.readFileSync(new URL('./fixtures/import-secrets/as-written.json', import.meta.url), 'utf8'));
const rows = new Map(INPUT_FORMATS.map((row) => [row.id, row]));
// The imports that have rules of their own (hidesByOwnRules in packages/text/hides-keys.js).
const OWN_RULES = ['bruno', 'insomnia', 'postman'];
const rowOf = (id) => rows.get(id) ?? rows.get(id.replace(/-\w+$/, ''));

/** Every text in the doc and its notices, one on each line. */
function texts(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (node && typeof node === 'object') for (const key in node) texts(node[key], out);
  return out;
}

/**
 * Whether the import's own list (secret-floor.js) hides this ordinary value, or an older step of its own (`before`). It
 * keeps to what it has hidden, but for the values that are harmless by themselves; an import of requests (`own`) to all of it.
 */
function asBefore(entry, id, c) {
  if (c.name && entry.own) return [c.name.join('_'), c.name.join('')].some((one) => entry.own.test(one));
  const list = FLOOR[entry.floor ?? id];
  const name = c.name && [c.name.join('_'), c.name.join('')].find((one) => list?.test(one));
  return c.name ? Boolean(name) && !harmless(c.name.join('_'), c.value) : Boolean(entry.before?.includes(c.value));
}

/** What `id` shows of the cases of `place`: { shown: secrets in it, gone: ordinary values not in it, of: how many ran }. */
function run(id, place, all = false) {
  const entry = IMPORTS[id];
  const row = rowOf(id);
  const shown = [];
  const gone = [];
  const of = [0, 0];
  for (const [where, write] of Object.entries(entry[place] ?? {})) {
    const read = (c) => {
      const file = c.name ? write(c.name, c.value) : write(c.value);
      const result = row.read(file, { name: entry.name });
      assert.equal(result.failure, undefined, `${id} ${place} ${where} ${c.id}: ${JSON.stringify(result.failure)}\n${file}`);
      // Markdown makes a text and a link of one note, so its parts are looked at joined too.
      const all = texts({ doc: result.doc, notices: result.notices });
      return `${all.join('\n')}\n${all.filter((one) => one !== 'text' && one !== 'link' && !one.startsWith('mailto:')).join('')}`;
    };
    const skipped = (c) => place === 'value' && entry.skip?.(c);
    // The first ordinary case shows that the place is in the doc at all; without it nothing here would be tested.
    const [first] = CASES[place].plain.filter((c) => !skipped(c));
    const always = entry.hides?.includes(where);
    if (!always && !entry.split?.includes(where)) assert.ok(read(first).includes(first.shown), `${id} ${place} ${where} is not in the doc:\n${read(first)}`);
    for (const c of [...CASES[place].secret, ...(place === 'setting' && entry.fields ? FIELD_NAMES : [])]) {
      if (skipped(c)) continue;
      of[0]++;
      const text = read(c);
      const left = c.secrets.filter((secret) => [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)].some((form) => text.includes(form)));
      if (left.length) shown.push(`${where}: ${c.id}`);
      // What stands beside the secret stays, and something says that a secret was there, but where a login is left out.
      const leavesOut = Boolean(entry.leavesOut?.includes(where)) && c.value.includes('://');
      if (left.length) continue;
      if (!always && c.keeps && !entry.whole?.includes(c.id) && !c.keeps.every((one) => text.includes(leavesOut ? one.replace('(hidden)@', '') : one))) gone.push(`${where}: ${c.id}, beside the secret`);
      else if (!leavesOut && !/\((?:hidden|set)\)|hidden/.test(text)) gone.push(`${where}: ${c.id}, without a word`);
    }
    if (always) continue;
    for (const c of CASES[place].plain) {
      if ((skipped(c) || (entry.address?.includes(where) && addressField(c.name.join('_')))) && !(all && !skipped(c))) continue;
      of[1]++;
      const text = read(c);
      const stays = entry.split?.includes(where) ? c.shown.split(' ').every((word) => text.includes(word)) : text.includes(c.shown);
      if (!stays && (all || !asBefore(entry, id, c))) gone.push(`${where}: ${c.id}`);
    }
  }
  return { shown, gone, of };
}

if (process.argv.includes('--table')) {
  const all = process.argv.includes('--all');
  const cell = ({ shown, gone, of }, k) => (of[0] ? `${(k ? gone : shown).length}/${of[k]}` : '–');
  const out = [];
  const total = [0, 0, 0, 0];
  for (const id in IMPORTS) {
    const got = PLACES.map((place) => run(id, place, true));
    for (const { shown, gone, of } of got) (total[0] += shown.length), (total[1] += of[0]), (total[2] += gone.length), (total[3] += of[1]);
    out.push(`| ${id} | ${got.map((one) => cell(one, 0)).join(' | ')} | ${got.map((one) => cell(one, 1)).join(' | ')} |`);
    if (all) got.forEach((one, i) => (one.shown.length || one.gone.length) && console.log(`${id} ${PLACES[i]}\n  shown: ${one.shown.join(' · ') || '–'}\n  gone:  ${one.gone.join(' · ') || '–'}`));
  }
  console.log(`| Import | ${PLACES.map((p) => `${p}: shown`).join(' | ')} | ${PLACES.map((p) => `${p}: gone`).join(' | ')} |\n|${'---|'.repeat(9)}\n${out.join('\n')}`);
  console.log(`\n${total[0]} of ${total[1]} secrets are shown, ${total[2]} of ${total[3]} ordinary values are gone.`);
} else {
  test('every import is in the table, or says it keeps text as written', () => {
    const missing = [...rows.keys()].filter((id) => !Object.hasOwn(IMPORTS, id) && !Object.hasOwn(AS_WRITTEN, id) && !OWN_RULES.includes(id));
    assert.deepEqual(missing, [], `Fix: say how ${missing.join(', ')} writes a setting, a value, a command and a note in IMPORTS in scripts/fixtures/import-table.mjs`);
    assert.deepEqual(Object.keys(IMPORTS).filter((id) => !rowOf(id)), [], 'Fix: these name no import; rename or remove them');
    assert.deepEqual(Object.keys(IMPORTS).filter((id) => Object.hasOwn(AS_WRITTEN, id)), [], 'Fix: these are in as-written.json too');
  });
  test('the imports that have rules of their own are these', () => {
    assert.deepEqual([...rows.values()].filter((row) => row.read?.ownRules).map((row) => row.id).sort(), OWN_RULES);
    assert.deepEqual(OWN_RULES.filter((id) => Object.hasOwn(IMPORTS, id)), []);
  });
  test('the formats a file is refused as by its name are those that hide what is secret, each in the table', () => {
    const inTable = [...new Set([...Object.keys(IMPORTS).map((id) => rowOf(id).id), ...OWN_RULES])].sort();
    assert.deepEqual([...SETTINGS].sort(), inTable, 'Fix: a settings format stands in SETTINGS (packages/cli/refused-files.js) and has a line in fixtures/import-table.mjs');
    for (const id of inTable) assert.equal(rows.get(id).read.hides, true, id);
  });
  test('what an importer lets through is caught by the last check, in every format but those that keep text as written', () => {
    const doc = () => ({ doc: { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'https://ada:Sommer9@h.example.com/x' }] }] }, notices: [] });
    const row = (id) => formatRows([[`${id}.js`, { format: { order: 1, id, name: id, ends: [id], read: () => doc() } }]])[0];
    for (const id of ['a-new-one', ...rows.keys()]) assert.equal(JSON.stringify(row(id).read('')).includes('Sommer9'), Object.hasOwn(AS_WRITTEN, id), id);
  });
  test('what is shown only in part is hidden first: a password just before, over or after where the text is cut', () => {
    const job = (v) => [`0 1 * * * run ${v}\n`, 'a.crontab', 'crontab'];
    const vercel = (v) => [JSON.stringify({ buildCommand: v }), 'vercel.json', 'vercel'];
    const tsconfig = (v) => [JSON.stringify({ compilerOptions: { plugins: [{ name: 'a', at: v }] } }), 'tsconfig.json', 'tsconfig'];
    const secret = 'Kq7Vx2Rn9Lm4Tz8Wb3Pd6Hs';
    const forms = [(x) => `https://ada:${x}@h.example.com/x`, (x) => `DB_PASS=${x} x`, (x) => `--password ${x} x`, (x) => `ada:${x}@h.example.com x`];
    let cut = 0;
    for (const [write, limits] of [[job, [200]], [vercel, [500, 1000, 2000]], [tsconfig, [80, 120, 200, 300, 500]]]) {
      for (const limit of limits) for (const form of forms) for (let before = limit - 75; before <= limit + 3; before++) {
        const [text, name, id] = write(`${'a'.repeat(before)} ${form(secret)}`);
        const all = JSON.stringify(rows.get(id).read(text, { name }));
        // Six of its signs are too many.
        assert.ok(!all.includes(secret.slice(0, 6)), `${id} ${before} ${form('…')}: ${all.slice(-300)}`);
        if (!all.includes('h.example.com/x')) cut++;
      }
    }
    assert.ok(cut > 500, `${cut} were cut`);
  });
  test("a password as redis.conf writes it is hidden wherever it is read, and the words about it stay", () => {
    for (const [id, name] of [['gemfile', 'Gemfile'], ['brewfile', 'Brewfile'], ['podfile', 'Podfile'], ['caddyfile', 'Caddyfile'], ['http', 'a.rest']]) {
      const all = JSON.stringify(rows.get(id).read('requirepass Sommer1x\nport 6379\n', { name }));
      assert.doesNotMatch(all, /Sommer/, id);
      assert.match(all, /requirepass/, id);
    }
    // A : in a secret's value is no placeholder of an address.
    const rule = JSON.stringify(rows.get('redirects').read('/a db_password=null:Sommer1x id=:id /b/:id 301\n', { name: '_redirects' }));
    assert.doesNotMatch(rule, /Sommer/);
    assert.match(rule, /:id passed on/);
    const note = JSON.stringify(rows.get('dotenv').read('# requirepass Sommer1x\nA=1\n# The requirepass setting is in redis.conf\nB=2\n', { name: '.env.example' }));
    assert.doesNotMatch(note, /Sommer/);
    assert.match(note, /The requirepass setting is in redis\.conf/);
  });
  for (const id in IMPORTS) {
    test(`${id}: each place a setting, value, command or note can stand is in the table, or says why there is none`, () => {
      for (const place of PLACES) assert.notEqual(Boolean(IMPORTS[id][place]), Boolean(IMPORTS[id].lacks?.[place]), `Fix: give ${id} a way to write a ${place}, or say in lacks why it has none`);
    });
    for (const { id: what, text, secrets, keeps } of IMPORTS[id].more ?? []) {
      test(`${id}: ${what}`, () => {
        const result = rowOf(id).read(text, { name: IMPORTS[id].name });
        const all = texts({ doc: result.doc, notices: result.notices }).join('\n');
        for (const secret of secrets) assert.ok(!all.includes(secret), all);
        for (const one of keeps) assert.ok(all.includes(one), `${one}\n${all}`);
      });
    }
    for (const place of PLACES) {
      if (!IMPORTS[id][place]) continue;
      test(`${id}: a ${place}: the secrets are hidden and the ordinary values stay`, () => {
        const { shown, gone, of } = run(id, place);
        assert.ok(of[0] > 0, `Fix: ${id} runs no secret as a ${place}`);
        assert.deepEqual({ shown, gone }, { shown: [], gone: [] });
      });
    }
  }
}
