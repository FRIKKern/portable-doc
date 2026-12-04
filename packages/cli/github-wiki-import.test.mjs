import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isWiki, readWikiPage } from './github-wiki-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-github-wiki-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });

// A wiki clone as GitHub writes it: Home, a page, a page in a subfolder, the sidebar and the footer.
const wiki = path.join(tmp, 'project.wiki');
const files = {
  'Home.md': 'Start with [[Install Guide]] or [[the guide|Install Guide]].\n\n![Logo](images/logo.png)\n',
  'Install-Guide.md': '# Installing\n\nBack [[Home]]; then [[Deep Dive#Setup]].\n',
  'topics/Deep-Dive.md': 'See [[install guide]] and [[No Such Page]].\n',
  '_Sidebar.md': '* [[Install Guide]]\n* [Deep](Deep-Dive)\n* [[Home]]\n',
  '_Footer.md': 'Footer words\n',
};
for (const [name, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(wiki, name)), { recursive: true });
  fs.writeFileSync(path.join(wiki, name), text);
}

test('a wiki clone is told by Home.md and _Sidebar.md; a folder of notes is not', () => {
  assert.equal(isWiki(wiki), true);
  const notes = path.join(tmp, 'notes');
  fs.mkdirSync(notes);
  fs.writeFileSync(path.join(notes, 'Home.md'), '# Home\n');
  assert.equal(isWiki(notes), false);
  // A path it cannot read as a folder (a file here; a locked folder alike) is no wiki, not a thrown error.
  assert.equal(isWiki(path.join(wiki, 'Home.md')), false);
});

test('import writes three page docs with wiki links to their docs, an index in sidebar order and no sidebar or footer doc', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', wiki, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.files.map((f) => f.file), ['Home.md', 'Install-Guide.md', 'topics/Deep-Dive.md', '_Sidebar.md']);
  assert.deepEqual(report.notices.map((n) => [n.code, n.path]), [['wiki_page_left_out', '_Footer.md'], ['wiki_page_left_out', '_Sidebar.md']]);
  const written = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(written(out), ['Home.json', 'Install-Guide.json', 'index.json', path.join('topics', 'Deep-Dive.json')]);

  const home = json(path.join(out, 'Home.json'));
  assert.deepEqual(home.title, 'Home');
  assert.deepEqual(home.meta, { order: 3 });
  assert.deepEqual(home.blocks[0].content, [t('Start with '), link('./Install-Guide.json', 'Install Guide'), t(' or '), link('./Install-Guide.json', 'the guide'), t('.')]);
  assert.match(JSON.stringify(home.blocks[1]), /"\.\/images\/logo\.png"/);

  const guide = json(path.join(out, 'Install-Guide.json'));
  assert.equal(guide.meta.order, 1);
  assert.deepEqual(guide.blocks[1].content, [t('Back '), link('./Home.json', 'Home'), t('; then '), link('./topics/Deep-Dive.json#Setup', 'Deep Dive#Setup'), t('.')]);

  const deep = json(path.join(out, 'topics', 'Deep-Dive.json'));
  assert.equal(deep.title, 'Deep Dive');
  assert.equal(deep.meta.order, 2);
  assert.deepEqual(deep.blocks[0].content.slice(0, 2), [t('See '), link('../Install-Guide.json', 'install guide')]);
  assert.equal(deep.blocks[0].content[3].type, 'wikilink', 'a name no page has stays a wikilink');
  assert.ok(report.files[2].notices.some((n) => n.code === 'wiki_link_kept'));

  const index = json(path.join(out, 'index.json'));
  assert.equal(index.title, 'Index');
  assert.deepEqual(index.blocks[0].items.map((item) => item[0].href), ['./Install-Guide.json', './topics/Deep-Dive.json', './Home.json']);
  assert.ok(!JSON.stringify(written(out)).includes('_'), 'no sidebar or footer doc');
  for (const name of written(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('--from github-wiki reads a folder with no sidebar, Home first; on a file it is a usage error', () => {
  const bare = path.join(tmp, 'bare');
  fs.mkdirSync(bare);
  fs.writeFileSync(path.join(bare, 'Alpha.md'), 'See [[Home]].\n');
  fs.writeFileSync(path.join(bare, 'Home.md'), 'Read [[alpha]].\n');
  const out = path.join(tmp, 'bare-out');
  assert.equal(run(['import', bare, '-o', out, '--from', 'github-wiki']).status, 0);
  assert.deepEqual(json(path.join(out, 'index.json')).blocks[0].items.map((item) => item[0].href), ['./Home.json', './Alpha.json']);
  assert.equal(json(path.join(out, 'Home.json')).blocks[0].content[1].href, './Alpha.json');
  assert.equal(run(['import', path.join(bare, 'Home.md'), '-o', path.join(tmp, 'x.json'), '--from', 'github-wiki']).status, 2);
  assert.equal(run(['import', bare, '-o', path.join(tmp, 'y'), '--from', 'gitea']).status, 2);
});

test('a page of 100,000 wiki links and 50,000 open brackets is cut by the meter under 1 s', () => {
  const text = `${'[[Home]] '.repeat(100_000)}\n\n${'[['.repeat(50_000)}\n\nafter`;
  const byName = new Map([['home', 'Home.md']]);
  const got = underBudget(1000, () => readWikiPage(text, 'Page.md', byName, { budget: Math.round(text.length * 1.5) }));
  assert.ok(got.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the page');
  assert.match(JSON.stringify(got.doc.blocks), /after/);
  // Parsed within the budget, the link rewriting draws on the same meter and stops where it runs out.
  const links = '[[Home]] '.repeat(5_000);
  const cut = readWikiPage(links, 'Page.md', byName, { budget: links.length * 2 + 100 });
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent' && /links past/.test(n.fix)));
  assert.ok(cut.doc.blocks[0].content.some((n) => n.type === 'wikilink'), 'links past the budget kept as written');
});

test('--from github-wiki leaves out a page hard-linked to a file outside the folder, and refuses such a sidebar, each by name', { skip: process.platform === 'win32' }, () => {
  const secret = path.join(tmp, 'secret.md');
  fs.writeFileSync(secret, 'SECRET\n');
  const hard = path.join(tmp, 'hard');
  fs.mkdirSync(hard);
  fs.writeFileSync(path.join(hard, 'Home.md'), 'Home words.\n');
  fs.linkSync(secret, path.join(hard, 'Leak.md'));
  const out = path.join(tmp, 'hard-out');
  const r = run(['import', hard, '-o', out, '--from', 'github-wiki', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).notices.filter((n) => n.code === 'wiki_page_unreadable'), [{ code: 'wiki_page_unreadable', path: 'Leak.md', fix: 'Leak.md is a hard link, which can be a file from outside the export, so it is not read' }]);
  assert.deepEqual(fs.readdirSync(out).sort(), ['Home.json', 'index.json']);
  assert.doesNotMatch(fs.readFileSync(path.join(out, 'index.json'), 'utf8'), /SECRET/);
  fs.linkSync(secret, path.join(hard, '_Sidebar.md'));
  const side = run(['import', hard, '-o', path.join(tmp, 'hard-out-2'), '--from', 'github-wiki']);
  assert.equal(side.status, 2);
  assert.match(side.stderr, /_Sidebar\.md is a hard link, which can be a file from outside the export, so it is not read/);
});
