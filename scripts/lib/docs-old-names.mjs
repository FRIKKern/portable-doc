// The docs site's Old names page: each old field name a reader still accepts, by block type, with
// its current name and why, from the alias table (packages/text/alias-table.js); then each other
// spelling of a type (x-alias-of in spec/blocks.schema.json), linking its type page. Old names are
// read silently, so this page is where an author finds out a name is old and how to move a doc.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TABLE } from '../../packages/text/alias-table.js';
import { readBlockSchema } from '../../packages/validate/spec-schema.js';
import { oldNameFixtures } from '../playground/examples.mjs';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

// A key is "<owner>.<name>", split at its last "."; the owner's block type is the owner up to its
// first "." ("steps.steps[]" is steps), or the whole owner for an inline node ("inline:text").
const blockTypeOf = (key) => {
  const owner = key.slice(0, key.lastIndexOf('.'));
  return owner.startsWith('inline:') ? owner : owner.split('.')[0];
};

// The nodes an alias key's owner names in `block`: "list.items[]" is each of block.items,
// "task-detail.task.criteria[]" each of block.task.criteria; "inline:code" each inline code node.
const ownersIn = (key, block) => {
  const owner = key.slice(0, key.lastIndexOf('.'));
  if (owner.startsWith('inline:')) {
    const all = (node) => (node && typeof node === 'object' ? [node, ...Object.values(node).flatMap(all)] : []);
    return all(block).filter((node) => node !== block && !Array.isArray(node) && node.type === owner.slice('inline:'.length));
  }
  return owner.split('.').slice(1).reduce((nodes, step) => nodes.flatMap((node) => {
    const value = node?.[step.replace(/\[\]$/, '')];
    return step.endsWith('[]') ? (Array.isArray(value) ? value : []) : [value];
  }), [block]).filter((node) => node && typeof node === 'object');
};

/**
 * Each alias key's playground example: Map of key to "old-<name>", the first old-alone fixture (by
 * name) whose block, of the key's block type, holds the old name as a key where the key says.
 * `fixtures` is [[name, block], …]; by default the blocks of fixtures/aliases/old-alone-*.json.
 */
export function tryItFor(aliases, fixtures = oldNameFixtures().map(([name, file]) => [name, JSON.parse(fs.readFileSync(path.join(root, 'fixtures', 'aliases', file), 'utf8')).block])) {
  const examples = new Map();
  for (const key of Object.keys(aliases)) {
    const old = key.slice(key.lastIndexOf('.') + 1);
    const type = blockTypeOf(key);
    const match = fixtures.find(([, block]) => (type.startsWith('inline:') || block?.type === type) && ownersIn(key, block).some((node) => Object.hasOwn(node, old)));
    if (match) examples.set(key, `old-${match[0]}`);
  }
  return examples;
}

// Each alias key's table row, grouped by block type in key order; `base` prefixes the Try it link.
function rowsByType(aliases, tryIt, base = '') {
  const byType = new Map();
  for (const [key, alias] of Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    const type = blockTypeOf(key);
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(`<tr data-alias="${escapeHtml(key)}"><td><code>${escapeHtml(key)}</code></td><td><code>${escapeHtml(alias.to)}</code></td><td>${escapeHtml(alias.reason)}</td><td>${tryIt.has(key) ? `<a class="try-it" href="${base}playground.html#example=${encodeURIComponent(tryIt.get(key))}">Try it</a>` : ''}</td></tr>`);
  }
  return byType;
}
const fieldsTable = (rows) => `<table class="fields"><thead><tr><th>Old name</th><th>Current name</th><th>Why</th><th>Playground</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;

let tableTryIt;
/**
 * A block type page's Old field names section: that one type's rows of the Old names page, its
 * Try it links one folder up; '' when the alias table holds no old name for `type`.
 */
export function oldNamesFor(type, aliases = TABLE.aliases, tryIt = aliases === TABLE.aliases ? (tableTryIt ??= tryItFor(TABLE.aliases)) : tryItFor(aliases)) {
  const rows = rowsByType(aliases, tryIt, '../').get(type);
  return rows ? `<h2 id="old-names">Old field names</h2><p>A reader still accepts these; write the current name. See <a href="../old-names.html">Old names</a>.</p>${fieldsTable(rows)}` : '';
}

/**
 * The page body. `aliases` is TABLE.aliases ({ '<owner>.<old>': { to, reason } }); `spellings` is
 * [[name, definition], …] from the schema's aliases, each definition with its 'x-alias-of'; `tryIt`
 * maps an alias key to its playground example id (tryItFor), and its row links there.
 */
export function oldNamesBody(aliases, spellings, tryIt = new Map()) {
  const fields = [...rowsByType(aliases, tryIt)].map(([type, rows]) => `<h3>${escapeHtml(type)}</h3>${fieldsTable(rows)}`).join('');
  const types = [...spellings].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([name, definition]) => {
    const type = definition['x-alias-of'];
    return `<tr data-spelling="${escapeHtml(name)}"><td><code>${escapeHtml(name)}</code></td><td><a href="blocks/${encodeURIComponent(type)}.html"><code>${escapeHtml(type)}</code></a></td></tr>`;
  }).join('');
  return `<h1>Old names</h1><p class="lede">A reader still accepts these old names, so a doc that uses one renders without a word. Each has a current name; write that one.</p>`
    + `<p>To move a doc to current names, run <code>portable-doc upgrade</code> (see <a href="cli.html#upgrade">Command line</a>), or paste it into the <a href="playground.html">playground</a> and press Use current names.</p>`
    + `<h2 id="fields">Old field names</h2><p>${Object.keys(aliases).length} old names, by block type. A <code>[]</code> marks each item of a list.</p>${fields}`
    + `<h2 id="types">Other spellings of a type</h2><p>${spellings.length} other spellings a reader takes as a block type.</p><table class="fields"><thead><tr><th>Spelling</th><th>Block type</th></tr></thead><tbody>${types}</tbody></table>`;
}

/** Writes old-names.html into `staging` with the site's `page` layout and returns its manifest entry. */
export function writeOldNames(staging, page, stamp) {
  const { aliases } = readBlockSchema(path.join(root, 'spec')).definitions;
  const spellings = Object.entries(aliases).filter(([, definition]) => typeof definition['x-alias-of'] === 'string');
  fs.writeFileSync(path.join(staging, 'old-names.html'), page('Old names', stamp, oldNamesBody(TABLE.aliases, spellings, tryItFor(TABLE.aliases))));
  return { page: 'old-names.html', fields: Object.keys(TABLE.aliases).length, spellings: spellings.length };
}
