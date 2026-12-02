import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { startPreview } from './preview.js';
import { load } from './shared.js';
import { HANG_MS } from '../../scripts/lib/hang.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-health-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (level, text) => ({ type: 'heading', level, text });
const bad = { blocks: [{ type: 'nope' }] };
const messy = { blocks: [heading(2, 'Setup'), heading(4, 'Fuel')] }; // lint: heading-jump
const clean = { blocks: [heading(2, 'Setup'), heading(3, 'Fuel')] };
const renderHtml = async (doc) => ({ html: `<p>${doc.blocks?.[0]?.text}</p>` });
const io = { stdout() {}, stderr() {} };
const CSP = /^default-src 'self'; script-src 'nonce-[A-Za-z0-9+/=]+'; style-src 'self' 'unsafe-inline'; img-src \* data: blob:; media-src \*; frame-src \*; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/;

/** The folder page's row for `name`: from its <li> to its </li>. */
const row = (html, name) => html.split('<li>').find((r) => r.includes(`<a href="/doc/${name}">`))?.split('</li>')[0];

const waitFor = async (check, ms = HANG_MS) => {
  const end = Date.now() + ms; // hang deadline: only stops a wait that would never end
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out'); // hang deadline
    await new Promise((r) => setTimeout(r, 50));
  }
};

test("the folder page shows each doc's check counts, filters to the docs that need work, sorts by them and follows a save", async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  for (const [name, doc] of Object.entries({ bad, messy, clean })) fs.writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(doc));
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  const get = (target) => fetch(new URL(target, session.url));
  const page = async (target = '/') => (await get(target)).text();
  try {
    assert.match(session.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    await waitFor(async () => !(await page()).includes('counting'));
    const index = await get('/');
    assert.match(index.headers.get('content-security-policy'), CSP);
    const html = await index.text();
    assert.doesNotMatch(html, /<script(?![^>]*nonce=)/, 'every script carries the nonce');

    const errors = validate(bad).errors.length;
    assert.ok(errors > 0);
    assert.ok(row(html, 'bad.json').includes(`<a class="pd-badge" href="/doc/bad.json#pd-validate">validate ${errors}</a>`), row(html, 'bad.json'));
    assert.ok(row(html, 'messy.json').includes('<span class="pd-health" data-problems="1"><a class="pd-badge" href="/doc/messy.json#pd-lint">lint 1</a></span>'), row(html, 'messy.json'));
    assert.ok(row(html, 'clean.json').includes('<span class="pd-health" data-problems="0">clean</span>'), row(html, 'clean.json'));
    assert.doesNotMatch(html, /budget/, 'no portable-doc.json budget, no budget badge');

    // Each badge opens the doc at the box that lists that kind of problem.
    assert.match(await page('/doc/bad.json'), /<section class="pd-problems" role="alert" id="pd-validate">/);
    assert.match(await page('/doc/messy.json'), /<div id="pd-lint"><section class="pd-problems pd-lint"/);

    const needsWork = await page('/?only=needs-work');
    assert.ok(row(needsWork, 'bad.json') && row(needsWork, 'messy.json'));
    assert.equal(row(needsWork, 'clean.json'), undefined, 'Needs work hides the clean doc');
    assert.match(needsWork, /<a href="\/" aria-current="true">Needs work<\/a>/);

    const sorted = await page('/?sort=problems');
    const at = (name) => sorted.indexOf(`<a href="/doc/${name}">`);
    assert.ok(at('bad.json') < at('clean.json') && at('messy.json') < at('clean.json'), 'most problems first, the clean doc last');
    assert.equal((await get('/?only=everything')).status, 404);

    fs.writeFileSync(path.join(folder, 'messy.json'), JSON.stringify(clean));
    await waitFor(async () => row(await page(), 'messy.json').includes('data-problems="0">clean</span>'));
    assert.equal(row(await page('/?only=needs-work'), 'messy.json'), undefined, 'the fixed doc leaves Needs work');
    assert.match((await get('/')).headers.get('content-security-policy'), CSP);
  } finally {
    await session.close();
  }
});
