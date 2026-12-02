// Every binary writer of the CLI is deterministic: docx and ipynb write each shared case in fixtures/,
// each golden and the dated docs below twice in this process and once more on "another machine"
// (scripts/lib/other-machine.mjs: another time zone, locale and random seed); `book` packs the same
// folder twice, and once more on the other machine. Each gives the same bytes every time, and for an
// archive the same entries, in the same order, with the same contents. An EPUB stamps no clock: its
// dcterms:modified is the docs' latest meta.updated or meta.date, else SOURCE_DATE_EPOCH, else
// 1980-01-01. The text writers are held by packages/text/writers-deterministic.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { CHILD, OTHER_MACHINE, inChild, onOtherMachine, zoneOffset } from '../../scripts/lib/other-machine.mjs';
import { toDocx } from './docx.js';
import { toIpynb } from './notebook-export.js';
import { unzip } from './zip.js';

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Docs with dates and numbers a time zone or a locale would write otherwise, and one with no date.
const DATED = {
  title: 'Istanbul İnfo',
  meta: { date: '2026-12-01', updated: '2026-12-02T23:30:00+14:00', version: '1.2.3', lang: 'tr' },
  blocks: [
    { type: 'heading', level: 1, text: 'İstanbul ıiIİ' },
    { type: 'paragraph', text: 'Fiyat 1234567.89, tarih 2026-12-01T10:00:00Z.' },
    { type: 'list', ordered: true, start: 1000, items: ['one', 'two'] },
    { type: 'code', lang: 'python', value: 'print(1_000)' },
    { type: 'image', src: './map.png', alt: 'Map' },
  ],
};
const UNDATED = { title: 'Undated', blocks: [{ type: 'heading', level: 1, text: 'Plain' }, { type: 'paragraph', text: 'No date at all.' }] };

/** Every shared case, every valid golden and the docs above, as [name, doc]. */
async function docs() {
  const out = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, { blocks }]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, { blocks: [input] }]);
    }
  }
  out.push(['this test: dated', DATED], ['this test: undated', UNDATED]);
  return out;
}

/** An archive as its entries in order, each `<name> <hash of its contents>`. */
const entriesOf = (bytes) => unzip(bytes).map((e) => `${e.name} ${hash(e.data)}`);
function attempt(write) {
  try {
    return write();
  } catch (error) {
    return `throws: ${error?.message ?? error}`;
  }
}

/** `<doc> :: <writer>` to what it wrote: an archive as { bytes, entries }, text as its hash. */
async function outputs() {
  const out = {};
  for (const [name, doc] of await docs()) {
    out[`${name} :: docx`] = attempt(() => {
      const { data } = toDocx(doc, { files: false });
      return { bytes: hash(data), entries: entriesOf(data) };
    });
    out[`${name} :: ipynb`] = attempt(() => hash(toIpynb(doc)));
    out[`${name} :: ipynb python`] = attempt(() => hash(toIpynb(doc, { language: 'python' })));
  }
  return out;
}

if (inChild()) {
  process.stdout.write(JSON.stringify({ zone: zoneOffset(), outputs: await outputs() }));
} else {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bin = path.join(here, 'bin', 'portable-doc.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-deterministic-'));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  // The runs below set SOURCE_DATE_EPOCH themselves.
  const clean = { ...process.env };
  delete clean.SOURCE_DATE_EPOCH;

  /** `book <folder>` written by the binary, as its bytes; `env` added, `other` on the other machine. */
  function book(folder, out, { env = {}, other = false } = {}) {
    const file = path.join(tmp, out);
    const r = spawnSync(process.execPath, [...(other ? ['--random-seed=7'] : []), bin, 'book', folder, '-o', file, '--force'], {
      cwd: tmp,
      encoding: 'utf8',
      env: { ...clean, ...(other ? OTHER_MACHINE : {}), ...env, [CHILD]: '' },
    });
    assert.equal(r.status, 0, r.stderr);
    return fs.readFileSync(file);
  }
  const modifiedOf = (bytes) => {
    const opf = unzip(bytes).find((e) => e.name.endsWith('.opf'));
    return opf?.data.toString('utf8').match(/<meta property="dcterms:modified">([^<]*)<\/meta>/)?.[1];
  };
  function folderOf(name, list) {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'map.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]));
    list.forEach((doc, i) => fs.writeFileSync(path.join(dir, `${String(i + 1).padStart(2, '0')}.json`), JSON.stringify(doc)));
    return dir;
  }

  test('docx and ipynb write the same bytes twice, and on another machine (time zone, locale, random seed)', async () => {
    const first = await outputs();
    const keys = Object.keys(first);
    const written = (await docs()).length;
    // No skip-pass (Z8): every doc was written by each writer, and the archives hold entries.
    assert.ok(written > 100, `only ${written} docs`);
    assert.equal(keys.length, written * 3, 'each doc written once by each writer');
    assert.ok(Object.values(first).filter((v) => isMap(v) && v.entries.length > 3).length === written, 'every docx is an archive of its parts');
    const again = await outputs();
    const twice = keys.filter((k) => JSON.stringify(again[k]) !== JSON.stringify(first[k]));
    assert.deepEqual(twice, [], `${twice.length} outputs differ the second time in one process`);
    const other = onOtherMachine(import.meta.url);
    assert.equal(other.zone, -840, 'the other machine runs fourteen hours ahead of UTC');
    assert.deepEqual(Object.keys(other.outputs).sort(), [...keys].sort(), 'the other machine wrote the same docs with the same writers');
    for (const k of keys) {
      if (isMap(first[k])) assert.deepEqual(other.outputs[k].entries, first[k].entries, `${k}: entry names, order and contents on another machine`);
      assert.deepEqual(other.outputs[k], first[k], `${k}: bytes on another machine`);
    }
  });

  test('book of the same folder gives identical EPUB bytes twice and on another machine, stamped with the docs\' latest date', () => {
    const dir = folderOf('dated', [DATED, UNDATED, ...JSON.parse(fs.readFileSync(new URL('../../fixtures/writers/list-item-with-other-blocks.json', import.meta.url), 'utf8')).blocks.map((b) => ({ blocks: [b] }))]);
    const one = book(dir, 'one.epub');
    const two = book(dir, 'two.epub');
    const away = book(dir, 'away.epub', { other: true });
    assert.ok(unzip(one).length > 5, 'the book holds its chapters');
    assert.deepEqual(entriesOf(two), entriesOf(one), 'entry names, order and contents the second time');
    assert.ok(two.equals(one), 'the same bytes the second time');
    assert.deepEqual(entriesOf(away), entriesOf(one), 'entry names, order and contents on another machine');
    assert.ok(away.equals(one), 'the same bytes on another machine');
    // 2026-12-02T23:30+14:00 is later than 2026-12-01; a doc's own date wins over SOURCE_DATE_EPOCH.
    assert.equal(modifiedOf(one), '2026-12-02T09:30:00Z');
    assert.equal(modifiedOf(book(dir, 'epoch.epub', { env: { SOURCE_DATE_EPOCH: '0' } })), '2026-12-02T09:30:00Z');
  });

  test('a book with no date is stamped with SOURCE_DATE_EPOCH, else 1980-01-01, never the clock', () => {
    const dir = folderOf('undated', [UNDATED]);
    assert.equal(modifiedOf(book(dir, 'fixed.epub')), '1980-01-01T00:00:00Z');
    assert.equal(modifiedOf(book(dir, 'zero.epub', { env: { SOURCE_DATE_EPOCH: '0' } })), '1970-01-01T00:00:00Z');
    assert.equal(modifiedOf(book(dir, 'later.epub', { env: { SOURCE_DATE_EPOCH: '1000000000' } })), '2001-09-09T01:46:40Z');
  });
}
