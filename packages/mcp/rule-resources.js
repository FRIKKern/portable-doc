// SPDX-License-Identifier: Apache-2.0
// Each lint rule as a Markdown resource, portable-doc://rules/<id>, and the list of them,
// portable-doc://rules, so an agent reads why a rule fired before it changes the doc. Each is built
// from the rule table lint --rules and lint --explain print (lint-explain.js) and the portable-doc.json
// keys the docs site's Lint rules page lists (LINT_OPTIONS), so a new rule needs no edit here.

import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { LINT_ALL_OPTIONS, LINT_OPTIONS } from '../cli/check-sarif.js';
import { RULES } from '../cli/lint-core.js';
import { explainText, ruleInfo } from '../cli/lint-explain.js';
import { closest } from '../cli/shared.js';

export const RULES_URI = 'portable-doc://rules';
export const RULE_PREFIX = 'portable-doc://rules/';
export const RULE_TEMPLATE = 'portable-doc://rules/{id}';
const MARKDOWN = 'text/markdown';
// MCP's code for a resource that is not there; the SDK names no constant for it.
const RESOURCE_NOT_FOUND = -32002;

/** The uri of rule `rule`'s resource, as each MCP lint problem names it. */
export const ruleUri = (rule) => RULE_PREFIX + rule;

const markdown = (uri, text) => ({ contents: [{ uri, mimeType: MARKDOWN, text }] });
const json = (value) => ['```json', JSON.stringify(value, null, 2), '```'];
const off = (info) => (info.offUntil ? ` (off until portable-doc.json sets ${info.offUntil})` : '');

/** What resources/list gives for the rules: the list, then one resource per rule in lint's order. */
export function listRuleResources() {
  const list = { uri: RULES_URI, name: 'rules', title: 'Lint rules', description: 'Each lint rule with what it flags, one line each, as portable-doc lint --rules lists them', mimeType: MARKDOWN };
  return [list, ...RULES.map((rule) => ({
    uri: ruleUri(rule), name: `rules/${rule}`, title: `Lint rule ${rule}`, description: `What ${rule} flags, a doc that fails it, the fix and its options, as portable-doc lint --explain ${rule} gives them`, mimeType: MARKDOWN,
  }))];
}

/** portable-doc://rules: one line per rule, its id linked to its resource, and what it flags. */
export function readRuleList() {
  const lines = RULES.map(ruleInfo).map((info) => `- [${info.rule}](${ruleUri(info.rule)}): ${info.short}${off(info)}`);
  return markdown(RULES_URI, ['# Lint rules', '', ...lines, ''].join('\n'));
}

// A rule's own portable-doc.json keys: each with its type, default and the lines that set it.
function options(rule) {
  const own = LINT_OPTIONS[rule] ?? [];
  const every = `Every rule also takes ${LINT_ALL_OPTIONS.map((o) => `\`lint.${o.key}\``).join(', ')} in portable-doc.json.`;
  if (own.length === 0) return ['## Options', '', `${rule} has no options of its own. ${every}`];
  return ['## Options', '', ...own.flatMap((o) => [
    `### \`lint.${o.key}\``, '', o.meaning, '', `- Type: ${o.type}`, `- Default: ${o.default}`, '', 'In portable-doc.json:', '', ...json({ lint: { [o.key]: o.example } }), '',
  ]), every];
}

/** portable-doc://rules/<id>: what the rule flags, the fix, a doc that fails it with lint's output, the doc fixed, and its options. */
export function readRule(uri) {
  const id = uri.slice(RULE_PREFIX.length);
  if (!RULES.includes(id)) {
    const near = id.length <= 100 ? closest(id, RULES) : undefined;
    throw new McpError(RESOURCE_NOT_FOUND, `no lint rule ${JSON.stringify(id.slice(0, 100))}; ${near ? `did you mean ${ruleUri(near)}?` : `${RULES_URI} lists them`}`);
  }
  const info = JSON.parse(explainText(id, true));
  const ex = info.example;
  return markdown(uri, [
    `# ${id}`, '', `${info.short}.`, '', `**Fix:** ${info.help}`, '',
    info.fix ? '`portable-doc lint --fix` repairs it.' : '`portable-doc lint --fix` leaves it to you: the words are yours to choose.',
    ...(info.offUntil ? ['', `Off until portable-doc.json sets \`${info.offUntil}\`.`] : []),
    '', '## Example', '',
    ...(ex.config ? ['With this portable-doc.json:', '', ...json(ex.config), ''] : []),
    'This doc fails:', '', ...json(ex.fails), '',
    `\`${ex.command}\` prints:`, '', ...ex.problems.map((p) => `- \`${p.rule}\` at \`${p.path}\`: ${p.message}`), '',
    'Fixed:', '', ...json(ex.fixed), '',
    ...options(id), '',
  ].join('\n'));
}
