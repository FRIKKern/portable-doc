import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { blockDetail, hasType, listBlocks, loadCatalog } from './catalog.js';
import { REFUSED_WHEN } from './explain.js';
import { docSchema } from '../cli/commands/schema.js';
import { codeDetail } from '../cli/commands/codes.js';
import { CODES } from '@portable-doc/validate';
import { TEMPLATES } from '../cli/templates.js';
import { closest } from '../cli/shared.js';
import { LINT_ALL_OPTIONS, LINT_OPTIONS } from '../cli/check-sarif.js';
import { RULES } from '../cli/lint-core.js';
import { explainText, ruleInfo } from '../cli/lint-explain.js';

// Resources a client can attach to a chat without a tool call: the reason codes table
// (CODES.md, through readCodes), the whole-doc JSON Schema `portable-doc schema` prints,
// the starter docs `portable-doc new --template` writes, one blocks-tool detail per block type,
// each code in full as `portable-doc codes <code>` gives it: meaning, example doc and fix, and each lint
// rule as Markdown made from its metadata (lint --rules, lint --explain and check --sarif's option table).
export const CODES_URI = 'portable-doc://codes';
export const RULES_URI = 'portable-doc://rules';
const RULE_PREFIX = 'portable-doc://rules/';
/** The resource of lint rule `id`, which each problem the lint tool gives links to. */
export const ruleUri = (id) => RULE_PREFIX + id;
export const SCHEMA_URI = 'portable-doc://schema';
const BLOCKS_PREFIX = 'portable-doc://blocks/';
const TEMPLATES_PREFIX = 'portable-doc://templates/';
const CODE_PREFIX = 'portable-doc://codes/';
const STARTER_TITLE = 'Untitled';
const JSON_TYPE = 'application/json';
const MARKDOWN = 'text/markdown';
const FENCE = '```';
// MCP's resource-not-found error code.
const RESOURCE_NOT_FOUND = -32002;

let catalog;
const getCatalog = () => (catalog ??= loadCatalog());

const json = (uri, value) => ({ contents: [{ uri, mimeType: JSON_TYPE, text: JSON.stringify(value, null, 2) }] });
const markdown = (uri, lines) => ({ contents: [{ uri, mimeType: MARKDOWN, text: `${lines.join('\n')}\n` }] });
const jsonBlock = (value) => [FENCE + 'json', JSON.stringify(value, null, 2), FENCE];

/** What resources/templates/list gives: one lint rule's resource by its id. */
export function listResourceTemplates() {
  return { resourceTemplates: [{ uriTemplate: `${RULE_PREFIX}{id}`, name: 'rules/{id}', title: 'Lint rule', description: 'One lint rule as Markdown: what it flags, the fix, whether lint --fix repairs it, a doc that fails it with what lint gives, the doc fixed, and its portable-doc.json options', mimeType: MARKDOWN }] };
}

/** portable-doc://rules: one line per rule in lint's order, its uri, what it flags, and --fix when lint --fix repairs it. */
function rulesList() {
  const line = (r) => `- [${r.rule}](${ruleUri(r.rule)}): ${r.short}.${r.fix ? ' lint --fix repairs it.' : ''}${r.offUntil ? ` Off until portable-doc.json sets ${r.offUntil}.` : ''}`;
  return ['# Lint rules', '', ...RULES.map((id) => line(ruleInfo(id))), ''];
}

/** One rule's Markdown, made from lint --explain's JSON and its options in LINT_OPTIONS. */
function ruleText(id) {
  const { short, help, fix, offUntil, example } = JSON.parse(explainText(id, true));
  const option = (o) => [`### ${o.key}`, '', o.meaning, '', `- Type: ${o.type}`, `- Default: ${o.default}`, '', 'In portable-doc.json:', '', ...jsonBlock({ lint: { [o.key]: o.example } }), ''];
  const own = Object.hasOwn(LINT_OPTIONS, id) ? LINT_OPTIONS[id] : [];
  return [
    `# ${id}`, '', `${short}.`, '',
    ...(offUntil ? [`Off until portable-doc.json sets ${offUntil}.`, ''] : []),
    '## Fix', '', help, '', fix ? 'lint --fix repairs it.' : 'lint --fix leaves it to you: the words are yours to choose.', '',
    '## Example', '', example.config ? 'This doc fails, with this portable-doc.json:' : 'This doc fails:', '',
    ...(example.config ? [...jsonBlock(example.config), ''] : []),
    ...jsonBlock(example.fails), '', `${example.command} gives:`, '',
    ...example.problems.map((p) => `- ${p.rule} at ${p.path}: ${p.message}`), '',
    'Fixed:', '', ...jsonBlock(example.fixed), '',
    '## Options', '', ...(own.length ? own.flatMap(option) : ['None of its own.', '']),
    `Every rule also takes ${LINT_ALL_OPTIONS.map((o) => `lint.${o.key}`).join(', ')}.`,
  ];
}

/** A rule resource that is not there: resource-not-found naming the closest rule id, else the list. */
function noRule(uri, id) {
  const near = id.length > 200 ? undefined : closest(id, RULES);
  throw new McpError(RESOURCE_NOT_FOUND, `no rule ${JSON.stringify(String(uri).slice(0, 100))}; ${near === undefined ? `${RULES_URI} lists the rules` : `did you mean ${ruleUri(near)}?`}`);
}

/** What resources/list gives: the codes table, the doc schema, the starter templates, one resource per block type, sorted, one per reason code, then the lint rules list. */
export function listResources() {
  const rules = { uri: RULES_URI, name: 'rules', title: 'Lint rules', description: `Each lint rule, what it flags and whether lint --fix repairs it; ${RULE_PREFIX}{id} reads one in full`, mimeType: MARKDOWN };
  const codes = { uri: CODES_URI, name: 'codes', title: 'Reason codes', description: 'Each validator reason code and when it is refused, from CODES.md', mimeType: JSON_TYPE };
  const schema = { uri: SCHEMA_URI, name: 'schema', title: 'Doc JSON Schema', description: 'The draft-07 JSON Schema for a whole doc, as portable-doc schema prints it', mimeType: JSON_TYPE };
  const templates = Object.entries(TEMPLATES).map(([name, { about }]) => ({
    uri: TEMPLATES_PREFIX + name, name: `templates/${name}`, title: `Template ${name}`, description: `A starter doc, as portable-doc new --template ${name} writes it: ${about}`, mimeType: JSON_TYPE,
  }));
  const cat = getCatalog();
  const blocks = cat.error ? [] : listBlocks(cat).blocks.map(({ type, description }) => ({
    uri: BLOCKS_PREFIX + type, name: `blocks/${type}`, title: `Block ${type}`, description, mimeType: JSON_TYPE,
  }));
  const details = CODES.filter((code) => codeDetail(code)).map((code) => ({
    uri: CODE_PREFIX + code, name: `codes/${code}`, title: `Code ${code}`, description: `What ${code} means, an example doc that gets it, and the fix, as portable-doc codes ${code} gives it`, mimeType: JSON_TYPE,
  }));
  return { resources: [codes, schema, ...templates, ...blocks, ...details, rules] };
}

/** What resources/read gives. An unknown uri is InvalidParams naming it, an unknown rule resource-not-found; a block alias reads too. */
export function readResource(uri) {
  const shown = JSON.stringify(String(uri).slice(0, 100));
  if (uri === CODES_URI) return json(uri, { codes: [...REFUSED_WHEN].map(([code, refusedWhen]) => ({ code, refusedWhen })) });
  if (uri === SCHEMA_URI) return json(uri, docSchema());
  if (uri === RULES_URI) return markdown(uri, rulesList());
  if (typeof uri === 'string' && uri.startsWith(RULE_PREFIX)) {
    const id = uri.slice(RULE_PREFIX.length);
    return RULES.includes(id) ? markdown(uri, ruleText(id)) : noRule(uri, id);
  }
  if (typeof uri === 'string' && uri.startsWith(CODE_PREFIX)) {
    const detail = codeDetail(uri.slice(CODE_PREFIX.length));
    if (detail) return json(uri, detail);
  }
  if (typeof uri === 'string' && uri.startsWith(TEMPLATES_PREFIX)) {
    const name = uri.slice(TEMPLATES_PREFIX.length);
    if (Object.hasOwn(TEMPLATES, name)) return json(uri, TEMPLATES[name].make(STARTER_TITLE));
  }
  if (typeof uri === 'string' && uri.startsWith(BLOCKS_PREFIX)) {
    const cat = getCatalog();
    if (cat.error) throw new McpError(ErrorCode.InternalError, cat.error);
    const type = uri.slice(BLOCKS_PREFIX.length);
    if (hasType(cat, type)) return json(uri, blockDetail(cat, type));
  }
  const near = nearest(uri);
  throw new McpError(ErrorCode.InvalidParams, `no resource ${shown}; resources/list gives ${CODES_URI}, ${CODE_PREFIX}<code>, ${SCHEMA_URI}, ${TEMPLATES_PREFIX}<name> and ${BLOCKS_PREFIX}<type>${near ? `. Did you mean ${near}?` : ''}`);
}

const NAMED = [CODE_PREFIX, TEMPLATES_PREFIX, BLOCKS_PREFIX];

// The names that read under each prefix: reason codes with a detail, templates, block types and aliases.
function namesUnder(prefix) {
  if (prefix === CODE_PREFIX) return CODES.filter((code) => codeDetail(code));
  if (prefix === TEMPLATES_PREFIX) return Object.keys(TEMPLATES);
  const cat = getCatalog();
  return cat.error ? [] : Object.keys(cat.blocks).concat(Object.keys(cat.aliases));
}

/**
 * The real resource uri closest to an unknown one, or undefined: the name within two edits under
 * its prefix (an unknown prefix within two edits of one of the three), else the codes table or the schema.
 */
function nearest(uri) {
  if (typeof uri !== 'string' || uri.length > 200) return undefined;
  const exact = NAMED.find((p) => uri.startsWith(p));
  const cut = exact ? exact.length : uri.lastIndexOf('/') + 1;
  const prefix = exact ?? closest(uri.slice(0, cut), NAMED);
  const name = prefix && uri.length > cut && closest(uri.slice(cut), namesUnder(prefix));
  return name ? prefix + name : closest(uri, [CODES_URI, SCHEMA_URI]);
}
