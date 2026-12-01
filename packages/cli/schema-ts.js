// SPDX-License-Identifier: Apache-2.0
// `portable-doc schema --ts`: the block schema as TypeScript declarations, since TypeScript does
// not read JSON Schema. One interface per block type and alias, closed so a misspelt field is an
// error; Block, the union of them keyed by type; Inline, open; and PortableDoc, a whole doc.

const IDENT = /^[A-Za-z_$][\w$]*$/;
const REFS = { '#': 'Block', '#/definitions/block': 'Block', '#/definitions/inline': 'Inline' };

const key = (name) => (IDENT.test(name) ? name : JSON.stringify(name));
const literal = (value) => (typeof value === 'object' && value !== null ? 'unknown' : JSON.stringify(value));

function union(types) {
  const unique = [...new Set(types)];
  return unique.length === 0 || unique.includes('unknown') ? 'unknown' : unique.join(' | ');
}

/** The TypeScript type a schema node accepts; `pad` is the indent of the line it starts on. */
function typeOf(node, pad) {
  if (typeof node !== 'object' || node === null) return 'unknown';
  if (typeof node.$ref === 'string') return Object.hasOwn(REFS, node.$ref) ? REFS[node.$ref] : 'unknown';
  if (Object.hasOwn(node, 'const')) return literal(node.const);
  if (Array.isArray(node.enum)) return union(node.enum.map(literal));
  if (Array.isArray(node.anyOf)) return union(node.anyOf.map((branch) => typeOf(branch, pad)));
  if (Array.isArray(node.type)) return union(node.type.map((type) => typeOf({ ...node, type }, pad)));
  switch (node.type) {
    case 'string':
      return 'string';
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'null':
      return 'null';
    case 'array':
      return typeof node.items === 'object' && node.items !== null && !Array.isArray(node.items) ? `Array<${typeOf(node.items, pad)}>` : 'unknown[]';
    case 'object':
      return objectOf(node, pad);
    default:
      return 'unknown';
  }
}

/** An object type, one field a line: a field is optional unless required; `extra` lines go last. */
function objectOf(node, pad, extra = []) {
  const inner = `${pad}  `;
  const required = new Set(node.required ?? []);
  const lines = Object.entries(node.properties ?? {}).map(([name, field]) => `${inner}${key(name)}${required.has(name) ? '' : '?'}: ${typeOf(field, inner)};`);
  for (const line of extra) lines.push(`${inner}${line}`);
  return lines.length ? `{\n${lines.join('\n')}\n${pad}}` : 'Record<string, unknown>';
}

/** HeadingBlock for heading, ApiEndpointBlock for api-endpoint; an underscore stays, so bullet_list and bulletList differ. */
const baseName = (type) => `${type.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('').replace(/[^\w$]/g, '_')}Block`;

/** [type, interface name, definition] for each block type, then each alias, every name unique. */
function entries(definitions) {
  const used = new Set(['Block', 'BlockTypes', 'Inline', 'PortableDoc']);
  const out = [];
  for (const group of [definitions.blocks ?? {}, definitions.aliases ?? {}]) {
    for (const [type, def] of Object.entries(group)) {
      const base = /^[A-Za-z_$]/.test(baseName(type)) ? baseName(type) : `T${baseName(type)}`;
      let name = base;
      for (let n = 2; used.has(name); n++) name = `${base}${n}`;
      used.add(name);
      out.push([type, name, def]);
    }
  }
  return out;
}

/** One block type's interface, its type field first and required. */
function blockInterface(type, name, def) {
  const node = { ...def, properties: { type: { const: type }, ...def.properties }, required: [...new Set(['type', ...(def.required ?? [])])] };
  return `export interface ${name} ${objectOf(node, '')}\n`;
}

/**
 * The declarations for `definitions` (schema.js's blockDefinitions()): every interface, Block,
 * Inline and PortableDoc; or, given `only`, a block type's name, that type's interface alone.
 */
export function tsFor(definitions, only) {
  const all = entries(definitions);
  if (only !== undefined) {
    const found = all.find(([type]) => type === only);
    if (!found) throw new Error(`no block type ${only} in the schema`);
    return blockInterface(found[0], found[1], found[2]);
  }
  const inline = definitions.inline ?? { properties: { type: { type: 'string' } }, required: ['type'] };
  const parts = [
    '// PortableDoc types, written by `portable-doc schema --ts` from the block schema validate checks.\n',
    '/** An inline node (text, link, mark carrier). Its other fields are free. */',
    `export interface Inline ${objectOf(inline, '', ['[key: string]: unknown;'])}\n`,
    ...all.map(([type, name, def]) => blockInterface(type, name, def)),
    '/** Every block interface, keyed by its type; aliases such as h2 too. */',
    `export interface BlockTypes {\n${all.map(([type, name]) => `  ${key(type)}: ${name};`).join('\n')}\n}\n`,
    '/** One block: any of the block interfaces, told apart by type. */',
    'export type Block = BlockTypes[keyof BlockTypes];\n',
    '/** A whole doc: a blocks array, or an object with one. Keys beside blocks are free. */',
    'export type PortableDoc = Block[] | {\n  title?: unknown;\n  meta?: unknown;\n  blocks: Block[];\n  [key: string]: unknown;\n};',
  ];
  return `${parts.join('\n')}\n`;
}
