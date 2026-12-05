// SPDX-License-Identifier: Apache-2.0
// Agent chat blocks as a readable transcript in Markdown and email: plans with their approval
// status, todos as checklists, approvals on one line, questions with their options, thinking
// folded or quoted, and tool diffs as diff blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toEmailHtml, toMarkdown, toPlainText } from './index.js';

const SESSION = [
  { type: 'chat-plan', title: 'Unify the renderers', preview: 'Collapse five renderers to three.', approval_status: 'approved' },
  { type: 'chat-todo', todos: [{ content: 'Write the reader', status: 'completed' }, { content: 'Run the suite', status: 'in_progress', active_form: 'Running the suite' }, { content: 'Ship it' }] },
  { type: 'chat-approval', tool_name: 'Bash', summary: 'list the folder', approval_status: 'denied' },
  { type: 'chat-question', questions: [{ question: 'Which branch?', options: ['main', 'staging'] }] },
  { type: 'chat-thinking', tokens: 120 },
  { type: 'chat-tool-diff', input: { file_path: 'notes.txt', old_string: 'old line', new_string: 'new line' } },
];
const md = toMarkdown(SESSION);
const lines = md.split('\n');
// The email's text, its tags and entities taken out.
const emailText = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('a plan writes its title, its approval status and its preview', () => {
  assert.ok(lines.includes('**Unify the renderers** — Approved'), md);
  assert.ok(lines.includes('Collapse five renderers to three.'), md);
  assert.ok(toMarkdown([{ type: 'chat-plan', approval_status: 'rejected' }]).startsWith('**Proposed plan** — Rejected'));
  assert.ok(toMarkdown([{ type: 'chat-plan' }]).startsWith('**Proposed plan** — Pending'));
});

test('todos write a checklist, done items checked and the active one marked', () => {
  assert.ok(lines.includes('**Update todos** · 1/3 done'), md);
  assert.ok(lines.includes('- [x] Write the reader'), md);
  assert.ok(lines.includes('- [ ] Run the suite (in progress)'), md);
  assert.ok(lines.includes('  → Running the suite'), md);
  assert.ok(lines.includes('- [ ] Ship it'), md);
});

test('an approval writes the tool, the summary and the outcome on one line', () => {
  assert.ok(lines.includes('**Bash** — list the folder — Denied'), md);
  assert.ok(toMarkdown([{ type: 'chat-approval', tool_name: 'Edit', summary: 'a\nb' }]).startsWith('**Allow Edit?** — a b — Pending\n'));
});

test('a question lists its options under it', () => {
  const at = lines.indexOf('- Which branch?');
  assert.ok(at > 0, md);
  assert.deepEqual(lines.slice(at + 1, at + 3), ['  - main', '  - staging']);
});

test('thinking is quoted, and folded in a <details> where the flavour shows HTML', () => {
  assert.ok(lines.includes('> *thought for ~120 tokens*'), md);
  const gitlab = toMarkdown([{ type: 'chat-thinking', tokens: 3 }], { flavor: 'gitlab' });
  assert.equal(gitlab, '<details><summary>Thinking</summary>\n\nthought for ~3 tokens\n\n</details>\n');
});

test('a tool diff writes a fenced diff block', () => {
  assert.ok(md.includes('Edit `notes.txt` (+1 −1)\n\n```diff\n- old line\n+ new line\n```'), md);
});

test('plain text keeps its own forms', () => {
  const text = toPlainText(SESSION);
  assert.ok(text.includes('Unify the renderers — approved'), text);
  assert.ok(text.includes('- Which branch? (main / staging)'), text);
  assert.ok(text.includes('thought for ~120 tokens'), text);
});

test('email writes the same transcript, styled inline', () => {
  const html = toEmailHtml(SESSION);
  const text = emailText(html);
  for (const want of ['Unify the renderers — Approved', 'Collapse five renderers to three.', 'Update todos — 1/3 done', '☑ Write the reader', '☐ Run the suite (in progress)', '→ Running the suite', 'Bash — list the folder — Denied', 'Question — Pending', 'Which branch?', 'main', 'staging', 'Thinking', 'thought for ~120 tokens', 'Edit notes.txt (+1 −1)', '- old line', '+ new line']) {
    assert.ok(text.includes(want) || html.includes(want), `${want} in ${text}`);
  }
  assert.ok(html.includes('&#9745; Write the reader'));
  assert.ok(html.includes('<details style="'));
  assert.ok(/<pre style="[^"]+"><code><span style="color:#a63a2e">- old line<\/span>\n<span style="color:#1e6b52">\+ new line<\/span><\/code><\/pre>/.test(html), html);
  // Inline styles only: no class, no stylesheet.
  assert.ok(!/\sclass=|<style/.test(html));
  // A <code> inside a <pre> takes the pre's style, as the code block's does.
  assert.ok(!/<(p|ul|li|pre|details|summary|div)>/.test(html), 'every element carries its style');
});

// A todo's status is a setting, written as its box and an "(in progress)" mark, not as its word.
test('every word of the session is in its Markdown and its email', () => {
  const words = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
  const strings = (x, k) => (typeof x === 'string' ? (k === 'type' ? [] : [x]) : Array.isArray(x) ? x.flatMap((y) => strings(y)) : x && typeof x === 'object' ? Object.entries(x).filter(([key]) => key !== 'status').flatMap(([key, v]) => strings(v, key)) : []);
  const want = SESSION.flatMap((b) => strings(b)).flatMap(words).map((w) => w.toLowerCase());
  for (const [name, out] of [['Markdown', md], ['email', emailText(toEmailHtml(SESSION))]]) {
    const have = new Set(words(out).map((w) => w.toLowerCase()));
    assert.deepEqual(want.filter((w) => !have.has(w)), [], name);
  }
});

test('blocks with nothing to show write nothing broken', () => {
  assert.equal(toEmailHtml([{ type: 'chat-tool-diff', input: {} }]), toEmailHtml([]));
  assert.ok(emailText(toEmailHtml([{ type: 'chat-todo' }])).includes('Update todos — no items'));
  assert.ok(emailText(toEmailHtml([{ type: 'chat-question', questions: [null] }])).includes('no question'));
  assert.ok(toEmailHtml([{ type: 'chat-plan', title: '<b>x</b>' }]).includes('&lt;b&gt;x&lt;/b&gt;'));
});
