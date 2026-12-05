// SPDX-License-Identifier: Apache-2.0
// action-label: an action (call-to-action button) with no label, a vague label (link-vague's words), or
// an empty address or one that is not http, https, mailto or relative. On by default; link-vague leaves
// an action's own words to it, so "Click here" on an action is named once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINT_EXAMPLES } from './check-sarif.js';
import { LINT_RULES } from './lint-meaning.js';
import { RULES, lint } from './lint-core.js';

const action = (label, href) => ({ type: 'action', label, href });
const found = (blocks) => lint(blocks).map((p) => [p.rule, p.path]);

test('action-label is a rule with a meaning and an example, before alt-long', () => {
  assert.ok(RULES.includes('action-label'));
  assert.equal(RULES.indexOf('action-label'), RULES.indexOf('alt-long') - 1);
  assert.ok(LINT_RULES['action-label']);
  assert.deepEqual(found(LINT_EXAMPLES['action-label'].fails), [['action-label', '/blocks/0']]);
  assert.deepEqual(found(LINT_EXAMPLES['action-label'].fixed), []);
});

test('a labelled action to a web, mail or relative address passes', () => {
  assert.deepEqual(found([action('Book a berth', 'https://example.com/berths'), action('Write to the desk', 'mailto:desk@example.com'), action('Read the guide', './guide.json#setup'), action('See prices', '#prices')]), []);
});

test('an empty label, "Click here" and an unsafe or empty address are named', () => {
  const problems = lint([action('', 'https://example.com/a'), action('Click here', 'https://example.com/b'), action('Run it', 'javascript:alert(1)'), action('Go on', ''), action('Elsewhere', '//example.com/x'), action('Run', ' java\tscript:alert(1)')]);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [
    ['action-label', '/blocks/0'],
    ['action-label', '/blocks/1'],
    ['action-label', '/blocks/2'],
    ['action-label', '/blocks/3'],
    ['action-label', '/blocks/4'],
    ['action-label', '/blocks/5'],
  ]);
  assert.match(problems[0].message, /no label/);
  assert.match(problems[1].message, /"Click here" says nothing of what it does/);
  assert.match(problems[2].message, /goes to javascript:alert\(1\)/);
  assert.match(problems[3].message, /no address/);
});

test('an action in a card slot is checked too', () => {
  const card = { type: 'card', slots: { title: [{ type: 'heading', level: 3, content: [{ type: 'text', value: 'Plans' }] }], action: [action('Read more', 'https://example.com/plans')] } };
  assert.deepEqual(found([card]).filter(([rule]) => rule === 'action-label'), [['action-label', '/blocks/0/slots/action/0']]);
});
