// The playground's Import notices panel: each notice an import gives, with its code, the message
// `portable-doc import` prints for the same file, what the code means from notice-codes.js and its
// source line; a click shows that line marked in a read-only source view, "Select its block" selects
// its block in the JSON, 30 notices of one code are one group with a count, and a clean import shows no panel.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { importText, noticeLine } from '../packages/cli/commands/import.js';
import { noticeCode } from '../packages/text/notice-codes.js';
import { bundlePlayground } from './playground/build.mjs';
import { GROUP_PAST, blockPath, noticePanel, sourceWindow } from './playground/import-notices.js';
import { WAYS_IN } from './playground/ways-in.js';

// An unknown MyST directive (line 3) and a portabledoc fence with a javascript: link (line 9).
const LINK = '[{"type":"paragraph","content":[{"type":"text","text":"go","marks":[{"type":"link","href":"javascript:alert(1)"}]}]}]';
const MARKDOWN = `# Notes\n\n\`\`\`{unknownthing}\nhi\n\`\`\`\n\nText.\n\n\`\`\`portabledoc\n${LINK}\n\`\`\`\n`;
const SHORTCODES = Array.from({ length: 30 }, (_, i) => `{{< widget${i} >}}`).join('\n\n');

test('a Markdown file with an unknown directive and a javascript: link lists two notices with their lines, in the words import prints', () => {
  const { notes } = WAYS_IN.markdown(MARKDOWN);
  assert.equal(notes.source, MARKDOWN);
  const panel = noticePanel(notes.notices);
  assert.equal(panel.count, 2);
  const [rows] = panel.groups.map((group) => group.rows);
  assert.deepEqual(rows.map((row) => [row.code, row.line, row.block]), [
    ['myst_directive_kept_as_code', 3, null],
    ['fence_unsafe_address', 9, '/blocks/3'],
  ]);
  const cli = importText('notes.md', MARKDOWN).notices;
  assert.equal(cli.length, rows.length);
  cli.forEach((n, i) => {
    assert.equal(noticeLine('notes.md', n), `notes.md:${rows[i].line}: ${rows[i].message}\n`, 'the message is what import prints after file:line');
    assert.equal(rows[i].meaning, noticeCode(n.code).meaning, 'the meaning is the CLI table row, not a copy');
  });
});

test('past GROUP_PAST notices group by code with a count; up to it they are one list; a clean import has no panel', () => {
  const many = noticePanel(WAYS_IN.markdown(SHORTCODES).notes.notices);
  assert.deepEqual(many.groups.map((group) => [group.code, group.count, group.rows.length]), [['shortcode_kept_as_text', 30, 30]]);
  assert.equal(many.groups[0].meaning, noticeCode('shortcode_kept_as_text').meaning);
  const few = Array.from({ length: GROUP_PAST }, (_, i) => ({ code: i % 2 ? 'comments_dropped' : 'fence_not_json', path: '/blocks', line: i + 1 }));
  assert.deepEqual(noticePanel(few).groups.map((group) => [group.code, group.count]), [[null, GROUP_PAST]]);
  assert.equal(noticePanel([]), null);
  assert.equal(noticePanel(WAYS_IN.markdown('# Clean\n\nNothing lost.').notes.notices), null);
});

test('the source window marks the line, keeps it within the file, and blockPath reads only /blocks/n paths', () => {
  const source = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`).join('\n');
  const near = sourceWindow(source, 100);
  assert.equal(near.marked, 100);
  assert.equal(near.lines[near.marked - near.from], 'line 100');
  assert.ok(near.from > 1 && near.from + near.lines.length - 1 < 200, 'a window, not the whole file');
  assert.equal(sourceWindow('a\r\nb', 9).marked, 2);
  assert.deepEqual([blockPath('/blocks/3/content/0'), blockPath('/blocks'), blockPath(''), blockPath(undefined)], ['/blocks/3', null, null, null]);
});

const pages = [];
after(() => pages.forEach((window) => window.close()));

test('the page lists a dropped file\'s notices, a click marks the line in a text-only source view, and a clean file hides the panel', async () => {
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify([{ id: 'tiny', group: 'Block types', label: 'A tiny doc', doc: { blocks: [{ type: 'divider' }] } }]);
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
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  const panel = () => document.querySelector('.pg-notices-pane');
  const drop = (name, text) => {
    const event = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files: [new File([text], name)], types: ['Files'] } });
    area().dispatchEvent(event);
  };
  await until(area, 'the editor');
  assert.equal(panel(), null, 'no panel before any import');

  drop('notes.md', MARKDOWN);
  await until(panel, 'the Import notices panel');
  const items = [...panel().querySelectorAll('.pg-notices > li')];
  assert.deepEqual(items.map((li) => li.dataset.code), ['myst_directive_kept_as_code', 'fence_unsafe_address']);
  assert.match(items[0].textContent, /line 3 myst_directive_kept_as_code at \/blocks/);
  items[1].querySelector('.pg-jump').click();
  await until(() => panel().querySelector('.pg-marked'), 'the marked source line');
  const marked = panel().querySelector('.pg-marked');
  assert.equal(marked.dataset.line, '9');
  assert.ok(marked.textContent.includes('```portabledoc'), marked.textContent);
  [...items[1].querySelectorAll('button')].find((b) => b.textContent === 'Select its block').click();
  const picked = JSON.parse(area().value.slice(area().selectionStart, area().selectionEnd));
  assert.equal(picked.type, 'code', 'the fence kept as code is block 3');

  drop('page.html', '<p>Hi</p>\n<table><tr><td colspan="2">wide</td></tr><tr><td>a</td><td>b</td></tr></table>\n<img src="x" onerror="alert(1)">');
  await until(() => panel()?.querySelector('.pg-notices > li[data-code="html_table_spans_spread"]'), 'the HTML file\'s notice');
  panel().querySelector('.pg-jump').click();
  await until(() => panel().querySelector('.pg-source'), 'the source view');
  const source = panel().querySelector('.pg-source');
  assert.equal(source.querySelector('img, table, p'), null, 'the HTML is shown as text, never rendered');
  assert.ok(source.textContent.includes('<img src="x" onerror="alert(1)">'));

  drop('many.md', SHORTCODES);
  await until(() => panel()?.querySelector('details[data-code="shortcode_kept_as_text"]'), 'the grouped notices');
  assert.equal(panel().querySelector('details > summary').textContent, 'shortcode_kept_as_text (30)');

  drop('clean.md', '# Clean\n\nNothing lost.');
  await until(() => panel() === null, 'no panel for a clean import');
});
