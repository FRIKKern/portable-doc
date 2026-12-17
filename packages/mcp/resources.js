import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { blockDetail, hasType, listBlocks, loadCatalog } from './catalog.js';
import { REFUSED_WHEN } from './explain.js';
import { docSchema } from '../cli/commands/schema.js';
import { codeDetail } from '../cli/commands/codes.js';
import { CODES } from '@portable-doc/validate';
import { TEMPLATES } from '../cli/templates.js';
import { closest } from '../cli/shared.js';
import { RULES } from '../cli/lint-core.js';
import { RULES_URI, RULE_PREFIX, RULE_TEMPLATE, listRuleResources, readRule, readRuleList } from './rule-resources.js';
import { argumentText } from './tool-kit.js';

// Resources a client can attach to a chat without a tool call: the reason codes table
// (CODES.md, through readCodes), the whole-doc JSON Schema `portable-doc schema` prints,
// the starter docs `portable-doc new --template` writes, one blocks-tool detail per block type,
// each code in full as `portable-doc codes <code>` gives it: meaning, example doc and fix, and
// each lint rule as Markdown (rule-resources.js).
export const CODES_URI = 'portable-doc://codes';
export const SCHEMA_URI = 'portable-doc://schema';
const BLOCKS_PREFIX = 'portable-doc://blocks/';
const TEMPLATES_PREFIX = 'portable-doc://templates/';
const CODE_PREFIX = 'portable-doc://codes/';
const STARTER_TITLE = 'Untitled';
const JSON_TYPE = 'application/json';

let catalog;
const getCatalog = () => (catalog ??= loadCatalog());

const json = (uri, value) => ({ contents: [{ uri, mimeType: JSON_TYPE, text: JSON.stringify(value, null, 2) }] });

/** What resources/list gives: the codes table, the doc schema, the starter templates, one resource per block type, sorted, one per reason code, then the lint rules and one per rule. */
export function listResources() {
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
  return { resources: [codes, schema, ...templates, ...blocks, ...details, ...listRuleResources()] };
}

/** What resources/templates/list gives: portable-doc://rules/{id}, one lint rule by its id. */
export function listResourceTemplates() {
  return { resourceTemplates: [{ uriTemplate: RULE_TEMPLATE, name: 'rules', title: 'Lint rule', description: 'One lint rule by its id, as portable-doc lint --rules names it: what it flags, a doc that fails it, the fix and its options', mimeType: 'text/markdown' }] };
}

/** What resources/read gives. An unknown uri is InvalidParams naming it; a block alias reads too. */
export function readResource(uri) {
  const shown = JSON.stringify(argumentText(uri).slice(0, 100));
  if (uri === CODES_URI) return json(uri, { codes: [...REFUSED_WHEN].map(([code, refusedWhen]) => ({ code, refusedWhen })) });
  if (uri === SCHEMA_URI) return json(uri, docSchema());
  if (uri === RULES_URI) return readRuleList();
  if (typeof uri === 'string' && uri.startsWith(RULE_PREFIX)) return readRule(uri);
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
  throw new McpError(ErrorCode.InvalidParams, `no resource ${shown}; resources/list gives ${CODES_URI}, ${CODE_PREFIX}<code>, ${SCHEMA_URI}, ${TEMPLATES_PREFIX}<name>, ${RULES_URI}, ${RULE_PREFIX}<id> and ${BLOCKS_PREFIX}<type>${near ? `. Did you mean ${near}?` : ''}`);
}

const NAMED = [CODE_PREFIX, TEMPLATES_PREFIX, BLOCKS_PREFIX, RULE_PREFIX];

// The names that read under each prefix: reason codes with a detail, templates, lint rules, block types and aliases.
function namesUnder(prefix) {
  if (prefix === CODE_PREFIX) return CODES.filter((code) => codeDetail(code));
  if (prefix === TEMPLATES_PREFIX) return Object.keys(TEMPLATES);
  if (prefix === RULE_PREFIX) return RULES;
  const cat = getCatalog();
  return cat.error ? [] : Object.keys(cat.blocks).concat(Object.keys(cat.aliases));
}

/**
 * The real resource uri closest to an unknown one, or undefined: the name within two edits under
 * its prefix (an unknown prefix within two edits of one of the four), else the codes table, the schema or the rules list.
 */
function nearest(uri) {
  if (typeof uri !== 'string' || uri.length > 200) return undefined;
  const exact = NAMED.find((p) => uri.startsWith(p));
  const cut = exact ? exact.length : uri.lastIndexOf('/') + 1;
  const prefix = exact ?? closest(uri.slice(0, cut), NAMED);
  const name = prefix && uri.length > cut && closest(uri.slice(cut), namesUnder(prefix));
  return name ? prefix + name : closest(uri, [CODES_URI, SCHEMA_URI, RULES_URI]);
}
