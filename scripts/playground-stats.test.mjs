// The playground's Check pane ends with the doc's size, the numbers `portable-doc stats` prints:
// words, headings, links and reading time. Broken JSON keeps the last good numbers, tagged.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { stats } from '../packages/cli/commands/stats.js';
import { bundlePlayground } from './playground/build.mjs';
import { playgroundExamples } from './playground/examples.mjs';

const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const lineOf = (s) => `${plural(s.words, 'word')} · ${plural(s.headings, 'heading')} · ${plural(s.links, 'link')} · about ${s.minutes} min read`;
const OTHER = {
  blocks: [
    { type: 'heading', level: 2, text: 'One' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Go to the docs', marks: [{ type: 'link', href: 'https://example.com' }] }] },
  ],
};

const pages = [];
after(() => pages.forEach((window) => window.close()));

test('viewOf carries the stats line', async () => {
  const [starter] = playgroundExamples();
  assert.equal(starter.id, 'starter');
  const want = stats(starter.doc);
  assert.ok(want.words > 0 && want.headings > 0 && want.links > 0, 'the starter doc has words, headings and links to count');

  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify([starter]);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundlePlayground().toString('utf8'));
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what}`);
  };
  const counts = () => document.querySelector('.pg-checks [data-state="counts"]')?.textContent ?? '';
  const typeIn = (text) => {
    const area = document.querySelector('textarea[aria-label="PortableDoc JSON"]');
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area, text);
    area.dispatchEvent(new window.Event('input', { bubbles: true }));
  };

  await until(() => counts() !== '', 'the counts line');
  assert.equal(counts(), lineOf(want), 'the starter doc: the same words, headings, links and minutes as stats()');

  typeIn(JSON.stringify(OTHER));
  await until(() => counts() === '5 words · 1 heading · 1 link · about 1 min read', `the new doc's counts, not ${counts()}`);
  assert.equal(counts(), lineOf(stats(OTHER)));

  typeIn('{ "blocks": [');
  await until(() => document.querySelector('[data-state="json-error"]'), 'the JSON error');
  assert.equal(counts(), `${lineOf(stats(OTHER))} last good render`, 'broken JSON keeps the last good numbers, tagged');
});
