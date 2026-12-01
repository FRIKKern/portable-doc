// The docs site's Old names page: each old field name a reader still accepts, by block type, with
// its current name and why, from the alias table (packages/text/alias-table.js); then each other
// spelling of a type (x-alias-of in spec/blocks.schema.json), linking its type page. Old names are
// read silently, so this page is where an author finds out a name is old and how to move a doc.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TABLE } from '../../packages/text/alias-table.js';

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

/**
 * The page body. `aliases` is TABLE.aliases ({ '<owner>.<old>': { to, reason } }); `spellings` is
 * [[name, definition], …] from the schema's aliases, each definition with its 'x-alias-of'.
 */
export function oldNamesBody(aliases, spellings) {
  const byType = new Map();
  for (const [key, alias] of Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b))) {
    const type = blockTypeOf(key);
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(`<tr data-alias="${escapeHtml(key)}"><td><code>${escapeHtml(key)}</code></td><td><code>${escapeHtml(alias.to)}</code></td><td>${escapeHtml(alias.reason)}</td></tr>`);
  }
  const fields = [...byType].map(([type, rows]) => `<h3>${escapeHtml(type)}</h3><table class="fields"><thead><tr><th>Old name</th><th>Current name</th><th>Why</th></tr></thead><tbody>${rows.join('')}</tbody></table>`).join('');
  const types = [...spellings].sort(([a], [b]) => a.localeCompare(b)).map(([name, definition]) => {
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
  const { aliases } = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'blocks.schema.json'), 'utf8')).definitions;
  const spellings = Object.entries(aliases).filter(([, definition]) => typeof definition['x-alias-of'] === 'string');
  fs.writeFileSync(path.join(staging, 'old-names.html'), page('Old names', stamp, oldNamesBody(TABLE.aliases, spellings)));
  return { page: 'old-names.html', fields: Object.keys(TABLE.aliases).length, spellings: spellings.length };
}
