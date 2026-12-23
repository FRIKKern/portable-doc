// The playground's Open file way in: a .json file goes in as it is, a .md file is imported as
// pasted Markdown, a file over the cap is refused, and the page has the control and a drop target.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bundlePlayground } from './playground/build.mjs';
import { MAX_DOC_BYTES } from './playground/share.js';
import { docFromMarkdown } from './playground/outputs.js';
import { WAYS_IN, enter } from './playground/ways-in.js';

const MARKDOWN = 'Intro\n\n```portabledoc\n[{"type": "divider"\n```\n';
const NOTICE = 'Made a doc of 2 blocks from the Markdown. 1 notice, the first fence_not_json at line 3.';

test('the file way takes a .json text as it is', async () => {
  const json = '{\n  "blocks": [{ "type": "divider" }]\n}';
  assert.deepEqual(await WAYS_IN.file(new File([json], 'doc.json')), { text: json, status: 'Opened doc.json as JSON.' });
  assert.deepEqual(await WAYS_IN.file(new File([json], 'no-extension')), { text: json, status: 'Opened no-extension as JSON.' }, 'no known extension: the content decides');
});

test('the file way imports a .md text as pasted Markdown, with its notice count', async () => {
  const taken = await WAYS_IN.file(new File([MARKDOWN], 'Notes.MD'));
  assert.equal(taken.text, docFromMarkdown(MARKDOWN).text);
  assert.equal(taken.status, `Opened Notes.MD. ${NOTICE}`);
  assert.equal((await WAYS_IN.file(new File(['# Hi'], 'notes.txt'))).status, 'Opened notes.txt. Made a doc of 1 block from the Plain text note.');
});

test('the file way refuses a file one byte over MAX_DOC_BYTES and the doc stays; one at the cap goes in', async () => {
  const over = await enter('file', new File(['a'.repeat(MAX_DOC_BYTES + 1)], 'big.json'), 'kept');
  assert.equal(over.entered, false);
  assert.equal(over.text, 'kept');
  assert.equal(over.status, `big.json is too big for the editor (over ${MAX_DOC_BYTES / 1_000_000} MB). The editor still holds your doc.`);
  const at = await enter('file', new File(['{"blocks":['.padEnd(MAX_DOC_BYTES, 'a')], 'big.json'), 'kept');
  assert.equal(at.entered, true);
  const unread = await enter('file', { name: 'gone.json', size: 1, text: () => Promise.reject(new Error('NotReadableError')) }, 'kept');
  assert.equal(unread.status, 'Could not read gone.json. The editor still holds your doc.');
});

const pages = [];
after(() => pages.forEach((window) => window.close()));

test('the bundled page has the Open file control, and a .md file dropped on the editor is imported', async () => {
  const bundle = bundlePlayground().toString('utf8');
  assert.ok(bundle.includes('"Open file"'), 'bundle has no "Open file"');
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify([{ id: 'tiny', group: 'Block types', label: 'A tiny doc', doc: { blocks: [{ type: 'divider' }] } }]);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundle);
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what()}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  await until(area, () => 'the editor');
  assert.ok([...document.querySelectorAll('button')].some((b) => b.textContent === 'Open file'), 'no Open file button');
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open file');
  const chooser = document.querySelector('input[type="file"][aria-describedby]');
  for (const control of [button, chooser]) {
    const note = document.getElementById(control.getAttribute('aria-describedby'));
    assert.equal(note?.textContent, 'Check the document for passwords and keys before you share it.', `the line describes the ${control.localName}`);
    assert.ok(!note.closest('[hidden], [aria-hidden]'), 'the line is shown');
  }
  const input = document.querySelector('input[type="file"]');
  assert.ok(input?.hidden, 'a hidden file input');
  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [new File([MARKDOWN], 'notes.md')], types: ['Files'] } });
  area().dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true, 'the drop does not open the file in the browser');
  const status = () => document.querySelector('.pg-status').textContent;
  await until(() => status() === `Opened notes.md. ${NOTICE}`, () => `the import status, not "${status()}"`);
  assert.equal(area().value, docFromMarkdown(MARKDOWN).text);
});
