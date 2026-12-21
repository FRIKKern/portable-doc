import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isMedium, readMediumPost } from './medium-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-medium-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const t = (value) => ({ type: 'text', value });

// A post as Medium's export writes it: header, subtitle section, body sections and footer.
const post = ({ title, subtitle, body, date, link }) => `<!DOCTYPE html><html><head><title>${title}</title></head><body><article class="h-entry">
<header><h1 class="p-name">${title}</h1></header>
<section data-field="subtitle" class="p-summary">${subtitle}</section>
<section data-field="body" class="e-content">
<section name="a1" class="section section--body section--first"><div class="section-divider"><hr class="section-divider"></div><div class="section-content"><div class="section-inner sectionLayout--insetColumn">
<h3 name="b1" id="b1" class="graf graf--h3 graf--leading graf--title">${title}</h3>
<h4 name="b2" id="b2" class="graf graf--h4 graf-after--h3 graf--subtitle">${subtitle}</h4>
${body}
</div></div></section>
</section>
<footer><p>By <a href="https://medium.example/@writer" class="p-author h-card">A Writer</a> on <a href="${link}"><time class="dt-published" datetime="${date}">some day</time></a>.</p><p><a href="${link}" class="p-canonical">Canonical link</a></p><p>Exported from <a href="https://medium.example">Medium</a>.</p></footer></article></body></html>`;

const exp = path.join(tmp, 'medium-export');
const posts = path.join(exp, 'posts');
fs.mkdirSync(posts, { recursive: true });
fs.writeFileSync(path.join(exp, 'README.html'), '<p>Your Medium export</p>');
fs.writeFileSync(
  path.join(posts, '2019-01-15_Sailing-Notes-1a2b3c4d5e6f.html'),
  post({
    title: 'Sailing Notes',
    subtitle: 'What the tides taught me',
    date: '2019-01-15T09:30:00.000Z',
    link: 'https://medium.example/@writer/sailing-notes-1a2b3c4d5e6f',
    body: [
      '<p name="c1" class="graf graf--p">Moor at the <strong class="markup--strong">fuel dock</strong> first.</p>',
      '<h3 name="c2" class="graf graf--h3">Tides</h3>',
      '<h4 name="c3" class="graf graf--h4">Spring tides</h4>',
      '<blockquote name="c4" class="graf graf--pullquote">Time and tide wait for no one.</blockquote>',
      '<pre name="c5" class="graf graf--pre">tide --at harbour<br>tide --at bay</pre>',
      '<figure name="c6" class="graf graf--figure"><img class="graf-image" data-image-id="dock.png" alt="The dock at noon" src="https://images.example/dock.png"><figcaption class="imageCaption">The fuel dock</figcaption></figure>',
    ].join('\n'),
  }),
);
fs.writeFileSync(
  path.join(posts, '2020-03-02_Second-Post-abcdef123456.html'),
  post({ title: 'Second Post', subtitle: 'Short', date: '2020-03-02T12:00:00.000Z', link: 'https://medium.example/@writer/second-post-abcdef123456', body: '<p class="graf graf--p">Hello.</p>' }),
);
fs.writeFileSync(
  path.join(posts, 'draft_Half-Done-0f0f0f0f0f0f.html'),
  post({ title: 'Half Done', subtitle: 'Not yet', date: '2021-05-05T08:00:00.000Z', link: 'https://medium.example/p/0f0f0f0f0f0f', body: '<p class="graf graf--p">Later.</p>' }),
);

test('a Medium export is recognised by its graf-- classes; a folder of other HTML is not', () => {
  assert.equal(isMedium(exp), true);
  assert.equal(isMedium(posts), true);
  const other = path.join(tmp, 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'a.html'), '<h1>Page</h1><p>Words.</p>');
  assert.equal(isMedium(other), false);
});

test('import reads two published posts into docs, skips the draft with a notice, and --drafts adds it', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', exp, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.files.map((f) => path.basename(f.output)).sort(), ['sailing-notes.json', 'second-post.json']);
  assert.ok(report.notices.some((n) => n.code === 'medium_draft_skipped' && n.path === 'draft_Half-Done-0f0f0f0f0f0f.html'));

  const doc = json(path.join(out, 'sailing-notes.json'));
  assert.equal(doc.title, 'Sailing Notes');
  assert.deepEqual(doc.meta, { description: 'What the tides taught me', date: '2019-01-15T09:30:00Z', source: 'https://medium.example/@writer/sailing-notes-1a2b3c4d5e6f' });
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Moor at the '), { type: 'strong', children: [t('fuel dock')] }, t(' first.')] },
    { type: 'heading', level: 2, content: [t('Tides')] },
    { type: 'heading', level: 3, content: [t('Spring tides')] },
    { type: 'blockquote', content: [t('Time and tide wait for no one.')] },
    { type: 'code', value: 'tide --at harbour\ntide --at bay' },
    { type: 'figure', child: { type: 'image', src: 'https://images.example/dock.png', alt: 'The dock at noon' }, caption: 'The fuel dock' },
  ]);
  const said = JSON.stringify(doc.blocks);
  for (const gone of ['Canonical link', 'A Writer', 'Exported from', 'What the tides taught me']) assert.ok(!said.includes(gone), gone);
  for (const name of fs.readdirSync(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);

  const all = path.join(tmp, 'all');
  const third = JSON.parse(run(['import', exp, '-o', all, '--json', '--drafts']).stdout);
  assert.deepEqual(third.files.map((f) => path.basename(f.output)).sort(), ['half-done.json', 'sailing-notes.json', 'second-post.json']);
  assert.equal(json(path.join(all, 'half-done.json')).meta.date, '2021-05-05T08:00:00Z');
});

test('--drafts on anything but a Medium export is a usage error', () => {
  assert.equal(run(['import', path.join(tmp, 'other'), '-o', path.join(tmp, 'x'), '--drafts']).status, 2);
});

test('a post of 100,000 nested spans is cut by the meter under 1 s, its words kept', () => {
  const deep = `${'<span>'.repeat(100_000)}deep words${'</span>'.repeat(100_000)}`;
  const html = post({ title: 'Deep', subtitle: 'Hostile', date: '2022-01-01T00:00:00.000Z', link: 'https://medium.example/p/deep', body: `<p class="graf graf--p">${deep}</p><p class="graf graf--p">after</p>` });
  const got = underBudget(1000, () => readMediumPost(html, { budget: Math.round(html.length * 1.5) }));
  assert.equal(got.skip, undefined);
  assert.ok(got.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the post');
  assert.match(JSON.stringify(got.blocks), /deep words.*after/);
});

// A post whose body is `body` alone, after a title.
const bare = (body) => `<html><body><section data-field="body"><h3 class="graf graf--title">T</h3>${body}</section><footer></footer></body></html>`;
const para = (value) => ({ type: 'paragraph', content: [t(value)] });

test("only the body's first <hr> naming section-divider and closed by > is left out", () => {
  const read = (body) => readMediumPost(bare(body));
  assert.deepEqual(read('<hr class="section-divider"><p>one</p><hr class="section-divider"><p>two</p>'), { title: 'T', meta: {}, blocks: [para('one'), { type: 'divider' }, para('two')], notices: [] });
  assert.deepEqual(read('<hr class="rule"><hr class="x section-divider"><p>one</p>'), { title: 'T', meta: {}, blocks: [{ type: 'divider' }, para('one')], notices: [] });
  assert.deepEqual(read('<hr class="section-divider"<p>one</p><hr class="section-divider">'), { title: 'T', meta: {}, blocks: [{ type: 'divider' }, para('one')], notices: [] });
  assert.deepEqual(read('<hr class="section-dividers"><p>one</p>'), { title: 'T', meta: {}, blocks: [{ type: 'divider' }, para('one')], notices: [] });
  assert.deepEqual(read('<HR CLASS="SECTION-DIVIDER"><p>one</p>'), { title: 'T', meta: {}, blocks: [para('one')], notices: [] });
});

test('an <hr holding 40,000 section-dividers and no > is read under 250 ms', () => {
  const html = bare(`<p>before</p><hr ${'section-divider '.repeat(40_000)}`);
  const got = underBudget(250, () => readMediumPost(html));
  assert.deepEqual(got, { title: 'T', meta: {}, blocks: [para('before'), { type: 'divider' }], notices: [] });
});
