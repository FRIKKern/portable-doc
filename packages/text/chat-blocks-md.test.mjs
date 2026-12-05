// SPDX-License-Identifier: Apache-2.0
// An agent session's chat blocks as a shared report reads them: Markdown and email write a plan with
// its approval status, todos as a checklist, an approval on one line, a question's options as a list,
// thinking as a quote (a <details> in GitLab's flavour) and a tool diff as a diff, read once in blocks-apps.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmailHtml } from './email-html.js';
import { toMarkdown, toPlainText } from './index.js';

const plan = { type: 'chat-plan', title: 'Move the login form', preview: 'Split the form into its own file.', approval_status: 'approved' };
const todo = { type: 'chat-todo', todos: [{ content: 'Write the tests', status: 'completed' }, { content: 'Ship the form', status: 'in_progress', active_form: 'Shipping the form' }, { content: 'Tell the team', status: 'pending' }] };
const approval = { type: 'chat-approval', tool_name: 'Bash', summary: 'Run the build', approval_status: 'denied' };
const question = { type: 'chat-question', questions: [{ question: 'Which colour?', options: ['Red', 'Blue'] }], approval_status: 'pending' };
const thinking = { type: 'chat-thinking', tokens: 120 };
const diff = { type: 'chat-tool-diff', input: { file_path: 'src/form.js', old_string: 'x = 1', new_string: 'x = 2' } };
const session = [plan, todo, approval, question, thinking, diff];

test('a plan writes a titled section with its approval status label and its preview', () => {
  const md = toMarkdown([plan]);
  assert.match(md, /^\*\*Move the login form\*\* — Approved\n\nSplit the form into its own file\.\n$/);
  assert.match(toMarkdown([{ ...plan, approval_status: 'rejected' }]), /— Rejected/);
  assert.match(toMarkdown([{ type: 'chat-plan' }]), /^\*\*Proposed plan\*\* — Pending/);
});

test('todos write a checklist, done items checked, an in-progress one marked with its active line', () => {
  const md = toMarkdown([todo]);
  assert.match(md, /^\*\*Update todos\*\* · 1\/3 done$/m);
  assert.match(md, /^- \[x\] Write the tests$/m);
  assert.match(md, /^- \[ \] Ship the form \(in progress\)\n {2}→ Shipping the form$/m);
  assert.match(md, /^- \[ \] Tell the team$/m);
});

test('an approval writes the tool, the summary and the outcome on one line', () => {
  assert.equal(toMarkdown([approval]), '**Bash** — Run the build — ⊘ denied\n');
  assert.equal(toPlainText([{ ...approval, approval_status: 'pending' }]), 'Allow Bash? — Run the build — Pending\n');
});

test('a question writes its options as a list under it', () => {
  assert.match(toMarkdown([question]), /^\*\*Question\*\* — Pending\n\n- Which colour\?\n {2}- Red\n {2}- Blue\n$/);
});

test('thinking is a quote in Markdown and a collapsed <details> in GitLab flavour', () => {
  assert.equal(toMarkdown([thinking]), '> *thought for ~120 tokens*\n');
  assert.equal(toMarkdown([thinking], { flavor: 'gitlab' }), '<details><summary>Thought for ~120 tokens</summary></details>\n');
  assert.equal(toPlainText([thinking]), 'thought for ~120 tokens\n');
});

test('a tool diff writes its file and counts, then a fenced diff block', () => {
  assert.match(toMarkdown([diff]), /^Edit `src\/form\.js` \(\+1 −1\)\n\n```diff\n- x = 1\n\+ x = 2\n```\n$/);
});

test('email writes the same with inline styles: status, checklist, one-line approval, options, diff', () => {
  const html = toEmailHtml(session);
  assert.match(html, /<strong>Move the login form<\/strong> — Approved<\/p>/);
  assert.match(html, /<strong>Update todos<\/strong> · 1\/3 done/);
  assert.match(html, /☑ Write the tests<\/li>/);
  assert.match(html, /☐ Ship the form \(in progress\)<br>→ Shipping the form<\/li>/);
  assert.match(html, /<p style="[^"]+"><strong>Bash<\/strong> — Run the build — ⊘ denied<\/p>/);
  assert.match(html, /<span>Which colour\?<\/span><ul style="[^"]+"><li style="[^"]+">Red<\/li><li style="[^"]+">Blue<\/li><\/ul>/);
  assert.match(html, /font-style:italic[^"]*">thought for ~120 tokens<\/p>/);
  assert.match(html, /<code style="[^"]+">src\/form\.js<\/code> \(\+1 −1\)<\/p><pre style="[^"]+"><code><span style="color:#[0-9a-f]+">- x = 1<\/span>\n<span style="color:#[0-9a-f]+">\+ x = 2<\/span><\/code><\/pre>/);
  // Every element styled inline: no class, no stylesheet.
  assert.doesNotMatch(html, /class=|<style/);
  for (const m of html.matchAll(/<(p|ul|li|pre)(?=[\s>])([^>]*)>/g)) assert.match(m[2], /style="/, `<${m[1]}> has its style inline`);
});

test('email escapes what an agent wrote', () => {
  const html = toEmailHtml([{ type: 'chat-approval', tool_name: '<script>', summary: 'a & b' }, { type: 'chat-tool-diff', input: { file_path: 'x', content: '<b>' } }]);
  assert.doesNotMatch(html, /<script>|<b>/);
  assert.match(html, /Allow &lt;script&gt;\?<\/strong> — a &amp; b — Pending/);
});

test('every word an agent wrote is in the Markdown and the email', () => {
  const words = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
  const written = [plan.title, plan.preview, ...todo.todos.flatMap((t) => [t.content, t.active_form ?? '']), approval.tool_name, approval.summary, question.questions[0].question, ...question.questions[0].options, diff.input.file_path];
  const md = toMarkdown(session);
  const text = toEmailHtml(session).replace(/<[^>]*>/g, ' ');
  for (const w of written.flatMap(words)) {
    assert.ok(words(md).includes(w), `Markdown keeps ${w}`);
    assert.ok(words(text).includes(w), `email keeps ${w}`);
  }
});
