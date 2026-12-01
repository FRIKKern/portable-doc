// The Check pane ends with one line on how big the doc is: the words, headings, links and
// reading time `portable-doc stats` prints for the same doc, kept while the JSON is broken.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { stats } from '../packages/cli/commands/stats.js';
import { bundlePlayground } from './playground/build.mjs';
import { playgroundExamples } from './playground/examples.mjs';
import { statsLine } from './playground/stats-line.js';

const pages = [];
after(() => pages.forEach((window) => window.close()));

async function mountPage(examples) {
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify(examples);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.document.execCommand = () => false;
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundlePlayground().toString('utf8'));
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what()}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  await until(area, () => 'the editor');
  const type = (value) => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area(), value);
    area().dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  return { document, type, until };
}

const numbers = (line) => /^(\d+) words? · (\d+) headings? · (\d+) links? · about (\d+) min read$/.exec(line)?.slice(1).map(Number) ?? null;

test('viewOf carries the stats line', async () => {
  const [starter] = playgroundExamples();
  const counts = stats(starter.doc);
  assert.ok(counts.words > 0 && counts.headings > 0 && counts.links > 0, 'the starter doc has words, headings and links to count');
  const expected = statsLine(starter.doc);
  assert.deepEqual(numbers(expected), [counts.words, counts.headings, counts.links, counts.minutes], expected);

  const page = await mountPage([starter]);
  const line = () => page.document.querySelector('.pg-checks .pg-stats');
  await page.until(line, () => 'the stats line in the Check pane');
  assert.equal(line().textContent, expected);

  page.type('{"blocks": [');
  await page.until(() => page.document.querySelector('[data-state="json-error"]'), () => 'the JSON error');
  assert.equal(line().querySelector('.pg-stale')?.textContent, 'last good JSON', 'broken JSON keeps the last numbers, tagged');
  assert.ok(line().textContent.startsWith(expected), line().textContent);

  page.type('{"blocks":[{"type":"paragraph","content":[{"type":"text","value":"One word"}]}]}');
  await page.until(() => line().textContent === '2 words · 0 headings · 0 links · about 1 min read', () => `the new numbers, not "${line().textContent}"`);
  assert.equal(line().querySelector('.pg-stale'), null);
});
