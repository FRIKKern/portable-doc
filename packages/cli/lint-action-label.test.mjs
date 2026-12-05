// SPDX-License-Identifier: Apache-2.0
// lint's action-label: an action block (a call-to-action button) with no label, a vague one ("Click here", link-vague's
// list), or an empty, placeholder or unsafe address, which every writer shows as words alone. On by default; an
// action's own label and address are this rule's alone, so link-vague and link-empty do not name them too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_EXAMPLES, LINT_FIXABLE, LINT_RULES } from './check-sarif.js';
import { RULES, lint } from './lint-core.js';

const action = (label, href) => ({ type: 'action', label, href, priority: 'primary' });
const row = ({ rule, path }) => [rule, path];

test('an empty label, "Click here" and a javascript: address are action-label, and nothing else names them', () => {
  const blocks = [action('', 'https://example.com/book'), action('Click here', 'https://example.com/book'), action('Book a visit', 'javascript:alert(1)')];
  const found = lint(blocks);
  assert.deepEqual(found.map(row), [['action-label', '/blocks/0'], ['action-label', '/blocks/1'], ['action-label', '/blocks/2']]);
  assert.match(found[0].message, /has no label/);
  assert.equal(found[1].message, 'the action says only "Click here"; give it words that say what it does, such as "Book a visit"');
  assert.match(found[2].message, /^the action "Book a visit" goes to "javascript:alert\(1\)", which no writer links/);
});

test('an empty or placeholder address is action-label, not link-empty; a card action is checked too', () => {
  const blocks = [action('Book a visit', ''), action('Book a visit', '#'), { type: 'card', slots: { action: [action('Read more', 'page.json')] } }];
  assert.deepEqual(lint(blocks).map(row), [['action-label', '/blocks/0'], ['action-label', '/blocks/1'], ['action-label', '/blocks/2/slots/action/0'], ['action-label', '/blocks/2/slots/action/0']]);
});

test('a clear label to a web, mail, tel or in-folder address is clean', () => {
  for (const href of ['https://example.com/book', 'mailto:desk@example.com', 'tel:+4712345678', './book.json', '../book.json#times', '/book', '#times']) {
    assert.deepEqual(lint([action('Book a visit', href)]).filter((p) => p.rule === 'action-label'), [], href);
  }
});

test('the rule is listed, explained and not fixable, and MCP lint gives the same', async () => {
  assert.ok(RULES.includes('action-label'));
  assert.ok(LINT_RULES['action-label']);
  assert.deepEqual(lint(LINT_EXAMPLES['action-label'].fails).map((p) => p.rule), ['action-label']);
  assert.deepEqual(lint(LINT_EXAMPLES['action-label'].fixed), []);
  assert.ok(!LINT_FIXABLE.has('action-label'));
  const doc = { blocks: [action('Click here', 'javascript:go()')] };
  const mcp = (await callTool({}, 'lint', { doc })).structuredContent.problems.map(row);
  assert.deepEqual(mcp, lint(doc.blocks).map(row));
  assert.equal(mcp.length, 2);
});
