import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { htmlFiles, siteHtmlProblems } from './lib/docs-site-html.mjs';
import { MIN_BLOCK_GOLDENS } from './lib/pack.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-site-html-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const site = path.join(tmp, 'site');
generateDocsSite(site);

/** A site of `pages` ({ 'a.html': body }) in a fresh folder, each body in a bare page. */
function fakeSite(name, pages) {
  const dir = path.join(tmp, name);
  for (const [file, body] of Object.entries(pages)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>t</title></head>\n<body>\n${body}\n</body>\n</html>\n`);
  }
  return dir;
}

test('every built docs-site page is well-formed, with unique ids and fragment links that resolve', () => {
  const files = htmlFiles(site);
  for (const page of ['index.html', 'spec.html', 'cli.html', 'mcp.html', 'codes.html', 'formats.html', 'lint-rules.html', 'starters.html', 'playground.html', 'blocks/paragraph.html']) {
    assert.ok(files.includes(page), `${page} was not built`);
  }
  assert.ok(files.filter((f) => f.startsWith('blocks/')).length >= MIN_BLOCK_GOLDENS, 'the block pages were not built');
  const problems = siteHtmlProblems(site, files);
  assert.deepEqual(problems, [], `${problems.length} problems in the built site:\n${problems.join('\n')}`);
});

test('a duplicate id or an unclosed <section> in a built page fails, naming the page and element', () => {
  const dir = path.join(tmp, 'broken');
  fs.cpSync(site, dir, { recursive: true });
  const file = path.join(dir, 'cli.html');
  const html = fs.readFileSync(file, 'utf8');
  const id = /<h[2-6] id="([^"]+)"/.exec(html)[1];
  fs.writeFileSync(file, html.replace('</h1>', `</h1>\n<p id="${id}">again</p>\n<section class="stray"><p>open</p>`));
  const problems = siteHtmlProblems(dir);
  assert.ok(problems.some((p) => p.startsWith('cli.html:') && /<(?:p|h[2-6])> repeats id="/.test(p) && p.includes(`id="${id}"`)), problems.join('\n'));
  assert.ok(problems.some((p) => p.startsWith('cli.html:') && /<section> \(line \d+\) is still open|<section> \(line \d+\) is never closed/.test(p)), problems.join('\n'));
  assert.ok(problems.every((p) => p.startsWith('cli.html:')), problems.join('\n'));
});

test('each kind of problem is named with its page, element and line', () => {
  const dir = fakeSite('kinds', {
    'a.html': [
      '<div id="one"><span>x</div></span>',
      '<p id="one">twice</p>',
      '<a href="">empty</a>',
      '<a href="#nowhere">gone</a>',
      '<a href="sub/b.html#missing">gone</a>',
      '<a href="c.html#one">no page</a>',
      '</em>',
      '<section>',
    ].join('\n'),
    'sub/b.html': '<h2 id="here">Here</h2><a href="../a.html#one">back</a>',
  });
  assert.deepEqual(siteHtmlProblems(dir), [
    'a.html:6: <p> repeats id="one" of line 5',
    'a.html:5: </div> closes <div> (line 5) while <span> (line 5) is still open',
    'a.html:5: </span> closes nothing open',
    'a.html:11: </em> closes nothing open',
    'a.html:13: </body> closes <body> (line 4) while <section> (line 12) is still open',
    'a.html:7: <a> has an empty href',
    'a.html:8: <a href="#nowhere"> links to #nowhere, which no element of a.html has as its id',
    'a.html:9: <a href="sub/b.html#missing"> links to #missing, which no element of sub/b.html has as its id',
    'a.html:10: <a href="c.html#one"> links to c.html, which the site does not build',
  ]);
});

test('fine pages pass: void and self-closed tags, #top, page state, other pages, golden samples', () => {
  const dir = fakeSite('fine', {
    'a.html': [
      '<p>a<br>b<img src="x.png" alt=""></p>',
      '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>',
      '<a href="#top">top</a><a href="#">top</a><a href="#here">here</a><a href="sub/b.html#there">there</a>',
      '<a href="playground.html#example=block-card">try</a><a href="https://example.com/#x">out</a>',
      '<div class="golden bp-paper-surface"><nav><a href="#getting-started">Getting started</a></nav></div>',
      '<h2 id="here">Here</h2><script>if (a < b) document.body.innerHTML = "<div>";</script>',
    ].join('\n'),
    'sub/b.html': '<h2 id="there">There</h2><a href="../a.html#here">back</a>',
    'playground.html': '<div id="playground"></div>',
    'fixtures/light.html': '<a href="#getting-started">Getting started</a>',
  });
  assert.deepEqual(siteHtmlProblems(dir), []);
});
