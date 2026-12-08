// Agent chat blocks write a readable transcript in Markdown and email: a plan with its status label,
// todos as a checklist, an approval on one line, a question's options as a list, thinking folded or
// quoted, a tool diff as a diff. Both read the blocks through the readers plain text uses (blocks-apps.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toEmailHtml, toMarkdown, toPlainText } from './index.js';
import { inlineText } from './inline.js';

const plan = { type: 'chat-plan', title: 'Ship the parser', preview: 'Split the lexer, then add tests.', approval_status: 'approved' };
const todo = {
  type: 'chat-todo',
  todos: [
    { content: 'Write the lexer', status: 'completed' },
    { content: 'Add tests', status: 'in_progress', active_form: 'Adding tests' },
    { content: 'Open the pull request', status: 'pending' },
  ],
};
const approval = { type: 'chat-approval', tool_name: 'Bash', summary: 'npm publish', approval_status: 'denied' };
const question = { type: 'chat-question', questions: [{ question: 'Which store?', options: ['Postgres', 'SQLite'] }] };
const thinking = { type: 'chat-thinking', tokens: 120 };
const diff = { type: 'chat-tool-diff', input: { file_path: 'lexer.js', old_string: 'let n = 1', new_string: 'let n = 2' } };
const all = [plan, todo, approval, question, thinking, diff];

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const textOf = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#9745;|&#9744;/g, ' ');

test('a plan writes a titled section with its status as a label', () => {
  assert.equal(toMarkdown([plan]), '**Ship the parser** — Approved\n\nSplit the lexer, then add tests.\n');
  assert.match(toMarkdown([{ ...plan, approval_status: 'rejected' }]), /— Rejected\n/);
  assert.match(toMarkdown([{ type: 'chat-plan' }]), /^\*\*Proposed plan\*\* — Pending\n$/);
});

test('todos write a checklist, done items checked, each with its status', () => {
  assert.equal(toMarkdown([todo]), '**Update todos** · 1/3 done\n\n- [x] Write the lexer\n- [ ] Add tests (in progress)\n  → Adding tests\n- [ ] Open the pull request\n');
});

test('an approval writes the tool, the summary and the outcome on one line', () => {
  assert.equal(toMarkdown([approval]), '**Bash** · npm publish — ⊘ Denied\n');
  assert.equal(toMarkdown([{ type: 'chat-approval', tool_name: 'Edit', summary: 'a.js' }]), '**Allow Edit?** · a.js — Pending\n');
});

test('unknown chat statuses are written as words even when they name inherited properties', () => {
  for (const [status, label] of [['constructor', 'Constructor'], ['__proto__', '__Proto__'], ['toString', 'ToString']]) {
    const blocks = [{ ...approval, approval_status: status }];
    assert.equal(toPlainText(blocks), `Bash — ${status}\n\nnpm publish\n`);
    const [paragraph] = fromMarkdown(toMarkdown(blocks));
    const expected = `Bash · npm publish — ${label}`;
    assert.equal(inlineText(paragraph.content), expected);
    assert.equal(textOf(toEmailHtml(blocks)).replace(/\s+/g, ' ').trim(), expected);
  }
});

test("a question writes its options as a list under it", () => {
  assert.equal(toMarkdown([question]), '**Question** — Pending\n\n- Which store?\n  - Postgres\n  - SQLite\n');
});

test('thinking is a folded <details> in GitLab Markdown and a quote elsewhere', () => {
  assert.equal(toMarkdown([thinking], { flavor: 'gitlab' }), '<details><summary>thought for ~120 tokens</summary>\n\n</details>\n');
  assert.equal(toMarkdown([thinking]), '> *thought for ~120 tokens*\n');
});

test('a tool diff writes a fenced diff block', () => {
  assert.equal(toMarkdown([diff]), 'Edit `lexer.js` (+1 −1)\n\n```diff\n- let n = 1\n+ let n = 2\n```\n');
});

test('email writes the same, each element styled inline', () => {
  const html = toEmailHtml(all);
  assert.doesNotMatch(html, /class=/);
  // Every element but <br> and a <pre>'s <code>, which the code block writes bare too, carries its style.
  for (const el of html.match(/<(?!\/|br\b|code>)[a-z]+[^>]*>/g)) assert.match(el, / style="/, el);
  const text = textOf(html).replace(/\s+/g, ' ');
  assert.match(text, /Ship the parser — Approved Split the lexer, then add tests\./);
  assert.match(html, /&#9745; Write the lexer<\/li>/);
  assert.match(html, /&#9744; Add tests<span[^>]*> \(in progress\)<\/span><br><span[^>]*>→ Adding tests<\/span>/);
  assert.match(text, /Bash · npm publish — ⊘ Denied/);
  assert.match(html, /<li[^>]*>Which store\?<ul[^>]*><li[^>]*>Postgres<\/li><li[^>]*>SQLite<\/li><\/ul>/);
  assert.match(text, /thought for ~120 tokens/);
  assert.match(html, /<pre[^>]*><code><span style="color:#a63a2e">- let n = 1<\/span>\n<span style="color:#1e6b52">\+ let n = 2<\/span><\/code><\/pre>/);
});

test('email escapes the words of a chat block', () => {
  const html = toEmailHtml([{ ...approval, summary: '<script>x</script>' }, { ...diff, input: { file_path: 'a"b', content: '<b>' } }]);
  assert.doesNotMatch(html, /<script>|<b>|a"b/);
});

test('Markdown and email keep every word of the chat blocks', () => {
  const words = new Set(wordsIn(JSON.stringify(all.map(({ type, ...rest }) => rest)).replace(/"[a-z_]+":/g, ' ')));
  // Settings the writers show as a checkbox or a label, not as the word.
  for (const w of ['completed', 'in_progress', 'pending', 'approved', 'denied']) words.delete(w);
  const md = new Set(wordsIn(toMarkdown(all)));
  const email = new Set(wordsIn(textOf(toEmailHtml(all))));
  for (const w of words) {
    assert.ok(md.has(w), `Markdown drops ${w}`);
    assert.ok(email.has(w), `email drops ${w}`);
  }
});
