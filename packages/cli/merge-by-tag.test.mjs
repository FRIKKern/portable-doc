import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-by-tag-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const t = (value) => ({ type: 'text', value });
const para = (id, value) => ({ type: 'paragraph', id, content: [t(value)] });
const head = (id, level, content) => ({ type: 'heading', id, level, content });

// Four docs: two tagged billing (one also ops), one with a #billing section, one with neither.
const DOCS = {
  '1-invoices.json': { title: 'Invoices', meta: { tags: ['billing'], date: '2026-03-01' }, blocks: [para('intro', 'How invoices go out.'), para('more', 'See ./2-refunds.json.')] },
  '2-refunds.json': { title: 'Refunds', meta: { tags: ['billing', 'ops'], date: '2026-01-01' }, blocks: [para('intro', 'How refunds go back.')] },
  '3-faq.json': {
    title: 'FAQ',
    blocks: [
      head('start', 2, [t('Getting started')]),
      para('start-text', 'Sign up first.'),
      head('pay', 2, [t('Paying '), { type: 'tag', name: 'billing' }]),
      para('intro', 'Cards and transfers.'),
      head('help', 2, [t('Help')]),
      para('help-text', 'Write to us.'),
    ],
  },
  '4-team.json': { title: 'Team', meta: { tags: ['people'] }, blocks: [para('team', 'Who we are.')] },
};

function folder(dir) {
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(docs);
  for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
  return docs;
}

const textOf = (b) => b.content.map((n) => n.value ?? `#${n.name}`).join('');

test('merge --by-tag billing --sections gives a topic doc of three parts, headings linking back and ids deduplicated, that validates', () =>
  inTmp(async (dir) => {
    const docs = folder(dir);
    const out = path.join(dir, 'billing.json');
    const r = await call(['merge', docs, '--by-tag', 'billing', '--sections', '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const topic = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(topic.title, 'billing');
    assert.deepEqual(validate(topic), { ok: true });
    assert.equal(textOf(topic.blocks[0]), 'Everything tagged #billing: 3 parts.');
    // One h2 per part, in folder order, each linking back to its file.
    const parts = topic.blocks.filter((b) => b.type === 'heading' && b.content[0].marks);
    assert.deepEqual(parts.map((b) => [b.content[0].value, b.content[0].marks[0].href]), [
      ['Invoices', './docs/1-invoices.json'],
      ['Refunds', './docs/2-refunds.json'],
      ['FAQ', './docs/3-faq.json'],
    ]);
    // Only the tagged section of the FAQ comes along.
    const words = topic.blocks.map((b) => (b.content ? textOf(b) : ''));
    assert.ok(words.includes('Paying #billing') && words.includes('Cards and transfers.'));
    assert.ok(!words.includes('Getting started') && !words.includes('Help') && !words.includes('Who we are.'));
    // intro is in all three parts: the later two are renamed, each named on stderr.
    const ids = topic.blocks.map((b) => b.id).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids.filter((id) => id.startsWith('intro')), ['intro', 'intro-2', 'intro-3']);
    assert.match(r.stderr, /2-refunds\.json: \/blocks\/0: id intro -> intro-2/);
  }));

test('merge --by-tag without --sections takes only the docs tagged in meta.tags; --by-date puts the oldest first; --toc adds contents', () =>
  inTmp(async (dir) => {
    const docs = folder(dir);
    const r = await call(['merge', docs, '--by-tag', 'billing', '--by-date', '--toc']);
    assert.equal(r.status, 0, r.stderr);
    const topic = JSON.parse(r.stdout);
    assert.deepEqual(validate(topic), { ok: true });
    assert.equal(textOf(topic.blocks[0]), 'Everything tagged #billing: 2 parts.');
    assert.equal(topic.blocks[1].type, 'toc');
    assert.deepEqual(topic.blocks.filter((b) => b.type === 'heading').map((b) => b.content[0].value), ['Refunds', 'Invoices']);
  }));

test('merge --by-tag exits 1 when no doc carries the tag, and refuses a tag with its #', () =>
  inTmp(async (dir) => {
    const docs = folder(dir);
    const none = await call(['merge', docs, '--by-tag', 'shipping']);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /no input doc carries the tag shipping/);
    assert.equal((await call(['merge', docs, '--by-tag', '#billing'])).status, 2);
    assert.equal((await call(['merge', docs, '--sections'])).status, 2);
  }));

test('merge --all-tags writes one topic doc per tag to the -o folder, each valid, and never reads that folder back', () =>
  inTmp(async (dir) => {
    const docs = folder(dir);
    const topics = path.join(docs, 'topics');
    for (let run = 0; run < 2; run++) {
      const r = await call(['merge', docs, '--all-tags', '--sections', '-o', topics]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(fs.readdirSync(topics).sort(), ['billing.json', 'ops.json', 'people.json']);
      assert.match(r.stdout, /billing\.json: 3 parts tagged billing/);
    }
    for (const name of fs.readdirSync(topics)) {
      const topic = JSON.parse(fs.readFileSync(path.join(topics, name), 'utf8'));
      assert.deepEqual(validate(topic), { ok: true }, name);
      assert.equal(topic.title, name.replace(/\.json$/, ''));
    }
    const ops = JSON.parse(fs.readFileSync(path.join(topics, 'ops.json'), 'utf8'));
    assert.equal(ops.blocks[1].content[0].marks[0].href, '../2-refunds.json');
  }));

/** a/x.json and b/y.json under one folder, both tagged ops/harbour, the second ops too, each with its own img/kart.png. */
function twoMaps(dir) {
  const docs = path.join(dir, 'docs');
  for (const [name, file, tags] of [['a', 'x.json', ['ops/harbour']], ['b', 'y.json', ['ops/harbour', 'ops']]]) {
    fs.mkdirSync(path.join(docs, name, 'img'), { recursive: true });
    fs.writeFileSync(path.join(docs, name, 'img', 'kart.png'), `the map of ${name}`);
    const see = { type: 'paragraph', content: [{ type: 'text', value: 'The map', marks: [{ type: 'link', href: 'img/kart.png?v=2' }] }] };
    fs.writeFileSync(path.join(docs, name, file), JSON.stringify({ title: `Map ${name}`, meta: { tags }, blocks: [{ type: 'image', src: './img/kart.png', alt: 'Harbour map' }, see] }));
  }
  return docs;
}
const srcs = (doc) => doc.blocks.filter((b) => b.type === 'image').map((b) => b.src);
const mapHrefs = (doc) => doc.blocks.flatMap((b) => (b.type === 'paragraph' && b.content[0].marks ? [b.content[0].marks[0].href] : []));

test('merge --by-tag and --all-tags into another folder: each part\'s image and file link names its own file, and links --check finds 0 missing', () =>
  inTmp(async (dir) => {
    const docs = twoMaps(dir);
    const one = path.join(dir, 'pages', 'harbour.json');
    const topics = path.join(dir, 'topics');
    const by = await call(['merge', docs, '--by-tag', 'ops/harbour', '-o', one]);
    assert.equal(by.status, 0, by.stderr);
    const all = await call(['merge', docs, '--all-tags', '-o', topics]);
    assert.equal(all.status, 0, all.stderr);
    const [page, nested, ops] = [one, path.join(topics, 'ops', 'harbour.json'), path.join(topics, 'ops.json')].map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(srcs(page), ['../docs/a/img/kart.png', '../docs/b/img/kart.png']);
    assert.deepEqual(mapHrefs(page), ['../docs/a/img/kart.png?v=2', '../docs/b/img/kart.png?v=2']);
    // One doc in two topics: its address is counted from each topic's own folder.
    assert.deepEqual(srcs(nested), ['../../docs/a/img/kart.png', '../../docs/b/img/kart.png']);
    assert.deepEqual(srcs(ops), ['../docs/b/img/kart.png']);
    for (const where of [one, topics]) {
      const c = await call(['links', '--check', where]);
      assert.equal(c.status, 0, c.stdout + c.stderr);
      assert.match(c.stdout, / 0 missing;/);
    }
  }));

test('merge --by-tag leaves the parts\' relative addresses as written with --keep-links and on stdout', () =>
  inTmp(async (dir) => {
    const docs = twoMaps(dir);
    const one = path.join(dir, 'harbour.json');
    const kept = await call(['merge', docs, '--by-tag', 'ops/harbour', '--keep-links', '-o', one]);
    assert.equal(kept.status, 0, kept.stderr);
    const printed = await call(['merge', docs, '--by-tag', 'ops/harbour']);
    assert.equal(printed.status, 0, printed.stderr);
    for (const doc of [JSON.parse(fs.readFileSync(one, 'utf8')), JSON.parse(printed.stdout)]) {
      assert.deepEqual(srcs(doc), ['./img/kart.png', './img/kart.png']);
      assert.deepEqual(mapHrefs(doc), ['img/kart.png?v=2', 'img/kart.png?v=2']);
    }
  }));

test('merge --by-tag and --all-tags leave a {{name}} address, and a link to a topic page of the same run, as written', () =>
  inTmp(async (dir) => {
    const docs = twoMaps(dir);
    const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
    fs.writeFileSync(path.join(docs, 'c.json'), JSON.stringify({ title: 'C', meta: { tags: ['alpha', 'zeta'] }, blocks: ['{{download}}', './{{folder}}/a.png', './zeta.json', './alpha.json'].map(link) }));
    const one = path.join(dir, 'pages', 'alpha.json');
    const topics = path.join(dir, 'topics');
    const by = await call(['merge', docs, '--by-tag', 'alpha', '-o', one]);
    assert.equal(by.status, 0, by.stderr);
    assert.deepEqual(mapHrefs(JSON.parse(fs.readFileSync(one, 'utf8'))), ['{{download}}', './{{folder}}/a.png', '../docs/zeta.json', './alpha.json']);
    const all = await call(['merge', docs, '--all-tags', '-o', topics]);
    assert.equal(all.status, 0, all.stderr);
    for (const name of ['alpha.json', 'zeta.json']) assert.deepEqual(mapHrefs(JSON.parse(fs.readFileSync(path.join(topics, name), 'utf8'))), ['{{download}}', './{{folder}}/a.png', './zeta.json', './alpha.json']);
  }));
