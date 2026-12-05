// render --standalone's JSON-LD: a TechArticle from the doc's meta (else its git dates) and a BreadcrumbList from its
// folder path, in one <script type="application/ld+json"> no doc text can close; --no-structured-data leaves it out.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stylesheet } from './shared.js';
import { breadcrumbs, structuredData, techArticle } from './structured-data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-json-ld-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const built = stylesheet() !== null;
const blocks = [{ type: 'paragraph', text: 'The tide turns at noon.' }];
const BASE = 'https://docs.example.org/guides/';

// A docs folder with a portable-doc.json at its top, a guides folder whose index doc is titled Guides, and a notes folder with none.
const site = path.join(tmp, 'site');
const write = (name, doc) => {
  fs.mkdirSync(path.dirname(path.join(site, name)), { recursive: true });
  fs.writeFileSync(path.join(site, name), JSON.stringify(doc));
  return path.join(site, name);
};
write('portable-doc.json', {});
write('guides/index.json', { title: 'Guides', blocks });
const setup = write('guides/setup.json', {
  title: 'Setup',
  meta: { summary: 'Install it in a minute.', date: '2026-03-01', updated: '2026-04-02', author: ['Ada Byron', { name: 'Grace Hopper' }], lang: 'nb' },
  blocks,
});
const tides = write('notes/tides.json', { title: 'Tides', blocks });
const ldOf = (page) => [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('a published doc at guides/setup.json writes its TechArticle and the trail Home > Guides > Setup', () => {
  assert.deepEqual(techArticle(JSON.parse(fs.readFileSync(setup, 'utf8')), setup, { title: 'Setup', base: BASE, output: 'setup.html' }), {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: 'Setup',
    description: 'Install it in a minute.',
    datePublished: '2026-03-01',
    dateModified: '2026-04-02',
    author: [{ '@type': 'Person', name: 'Ada Byron' }, { '@type': 'Person', name: 'Grace Hopper' }],
    inLanguage: 'nb',
    url: 'https://docs.example.org/guides/setup.html',
  });
  assert.deepEqual(breadcrumbs(setup, { title: 'Setup', base: BASE, output: 'setup.html' }), {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://docs.example.org/' },
      { '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://docs.example.org/guides/' },
      { '@type': 'ListItem', position: 3, name: 'Setup', item: 'https://docs.example.org/guides/setup.html' },
    ],
  });
  assert.deepEqual(breadcrumbs(tides, { title: 'Tides' }).itemListElement.map((i) => i.name), ['Home', 'notes', 'Tides'], 'a folder with no index doc is named as it is');
  assert.equal(breadcrumbs(path.join(site, 'guides/index.json'), { title: 'Guides' }).itemListElement.length, 2, 'an index doc is its folder\'s own step');
});

test('the description falls back to meta.description, then the excerpt; no value the doc has not is written', () => {
  assert.equal(techArticle({ meta: { description: 'From meta.' }, blocks }, '-', { title: 'T' }).description, 'From meta.');
  const plain = techArticle({ blocks }, '-', { title: 'T' });
  assert.match(plain.description, /^The tide turns at noon\./);
  assert.deepEqual(Object.keys(plain), ['@context', '@type', 'headline', 'description'], 'no dates, author, language or url from stdin');
  assert.equal(breadcrumbs('-', { title: 'T' }), null);
});

test('with no meta.date the dates are the doc\'s first and last commit', () => {
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(path.join(repo, 'guides'), { recursive: true });
  const doc = path.join(repo, 'guides', 'setup.json');
  const commit = (when, title) => {
    fs.writeFileSync(doc, JSON.stringify({ title, blocks }));
    const env = { ...process.env, GIT_AUTHOR_NAME: 'Docs', GIT_AUTHOR_EMAIL: 'docs@example.com', GIT_COMMITTER_NAME: 'Docs', GIT_COMMITTER_EMAIL: 'docs@example.com', GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
    for (const args of [['add', '.'], ['commit', '-qm', title]]) assert.equal(spawnSync('git', ['-C', repo, '-c', 'commit.gpgsign=false', ...args], { env, encoding: 'utf8' }).status, 0);
  };
  assert.equal(spawnSync('git', ['-C', repo, 'init', '-q']).status, 0);
  commit('2026-01-05T12:00:00Z', 'Setup');
  commit('2026-02-07T12:00:00Z', 'Set up');
  const article = techArticle({ title: 'Set up', blocks }, doc, { title: 'Set up' });
  assert.equal(new Date(article.datePublished).toISOString(), '2026-01-05T12:00:00.000Z');
  assert.equal(article.dateModified, '2026-02-07', 'the footer\'s day of the last commit');
  assert.deepEqual(breadcrumbs(doc, { title: 'Set up' }).itemListElement.map((i) => i.name), ['Home', 'guides', 'Set up'], 'the git repo\'s top is Home without a portable-doc.json');
});

test('a title holding </script> stays inside the script as escaped text, and the JSON parses back to it', () => {
  const evil = 'Tides </script><script>alert(1)</script> <!-- & more';
  const html = structuredData({ title: evil, meta: { author: '</SCRIPT>' }, blocks }, setup, { title: evil });
  assert.equal(html.match(/<\/script/gi).length, 1, 'only the script\'s own end tag');
  assert.doesNotMatch(html, /<!--|<script>/);
  const [article, trail] = ldOf(html)[0];
  assert.equal(article.headline, evil);
  assert.equal(article.author[0].name, '</SCRIPT>');
  assert.equal(trail.itemListElement.at(-1).name, evil);
});

test('render --standalone writes the JSON-LD in the head; --no-structured-data leaves it out', { skip: !built && '@portable-doc/react is not built' }, () => {
  const out = path.join(tmp, 'setup.html');
  const r = run(['render', setup, '--format', 'html', '--standalone', '--base-url', BASE, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  const head = page.slice(0, page.indexOf('</head>'));
  const ld = ldOf(head);
  assert.equal(ld.length, 1, 'one JSON-LD script, in the head');
  const [article, trail] = ld[0];
  assert.equal(article['@type'], 'TechArticle');
  assert.equal(article.headline, 'Setup');
  assert.equal(article.url, 'https://docs.example.org/guides/setup.html');
  assert.deepEqual(trail.itemListElement.map((i) => i.name), ['Home', 'Guides', 'Setup']);
  const off = run(['render', setup, '--format', 'html', '--standalone', '--no-structured-data']);
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /application\/ld\+json/);
  assert.match(off.stdout, /<meta property="og:title" content="Setup">/, 'the social tags stay');
});

test('--no-structured-data without --standalone is a usage error', () => {
  const r = run(['render', setup, '--format', 'html', '--no-structured-data']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--no-structured-data is for --format html --standalone/);
});
