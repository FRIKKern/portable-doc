import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { blockDetail, hasType, listBlocks, loadCatalog } from './catalog.js';
import { REFUSED_WHEN } from './explain.js';
import { docSchema } from '../cli/commands/schema.js';
import { TEMPLATES } from '../cli/templates.js';

// Resources a client can attach to a chat without a tool call: the reason codes table
// (CODES.md, through readCodes), the whole-doc JSON Schema `portable-doc schema` prints,
// the starter docs `portable-doc new --template` writes, and one blocks-tool detail per block type.
export const CODES_URI = 'portable-doc://codes';
export const SCHEMA_URI = 'portable-doc://schema';
const BLOCKS_PREFIX = 'portable-doc://blocks/';
const TEMPLATES_PREFIX = 'portable-doc://templates/';
const STARTER_TITLE = 'Untitled';
const JSON_TYPE = 'application/json';

let catalog;
const getCatalog = () => (catalog ??= loadCatalog());

const json = (uri, value) => ({ contents: [{ uri, mimeType: JSON_TYPE, text: JSON.stringify(value, null, 2) }] });

/** What resources/list gives: the codes table, the doc schema, the starter templates, then one resource per block type, sorted. */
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
  return { resources: [codes, schema, ...templates, ...blocks] };
}

/** What resources/read gives. An unknown uri is InvalidParams naming it; a block alias reads too. */
export function readResource(uri) {
  const shown = JSON.stringify(String(uri).slice(0, 100));
  if (uri === CODES_URI) return json(uri, { codes: [...REFUSED_WHEN].map(([code, refusedWhen]) => ({ code, refusedWhen })) });
  if (uri === SCHEMA_URI) return json(uri, docSchema());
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
  throw new McpError(ErrorCode.InvalidParams, `no resource ${shown}; resources/list gives ${CODES_URI}, ${SCHEMA_URI}, ${TEMPLATES_PREFIX}<name> and ${BLOCKS_PREFIX}<type>`);
}
