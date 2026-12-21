// SPDX-License-Identifier: Apache-2.0
// The digest MCP tool. tools.js lists this file as the tool digest, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { dayOf, digestEntry, digestMail } from '../../cli/commands/digest.js';
import { feedRoot } from '../../cli/commands/feed.js';
import { DOC, LOCAL, argumentText, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_DIGEST_DOCS = 500;

export const order = 325;
export const help = 'write the email of the docs sent published or changed since a day: subject, HTML and plain text, nothing sent';
export const flow = 'packages/cli/commands/digest.js digestEntry + digestMail ─► { subject, html, text, entries }';
export const readme = `| \`digest\` | \`docs\` (1 to ${MAX_DIGEST_DOCS} \`{ name, doc }\`, \`name\` the relative \`.json\` path the doc would have in the folder), \`since\` (an ISO date), \`base_url\` (http or https), optional \`title\` (default \`Docs since <since>\`) and \`by_tag\` (default \`false\`) | \`{ subject, html, text, entries: [{ name, title, date }] }\`: \`html\` and \`text\` the bodies \`portable-doc digest --html --text\` writes for the same docs written as files under those names, \`subject\` the title, \`entries\` the docs in it, newest first and then by name, \`date\` the day each was published or last updated; drafts and docs dated before \`since\` are left out; nothing is sent or fetched, \`base_url\` is only written into links; a \`since\` that is no day, a \`base_url\` that is not http or https, or a duplicate \`name\` or one that is not a relative \`.json\` path is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Draft the email of the docs published or changed since a day, exactly as portable-doc digest writes it for the same docs saved as files under their names in a folder: the subject, the HTML body and the plain-text body (wrapped at 72 with numbered link notes). ' +
    `docs is 1 to ${MAX_DIGEST_DOCS} { name, doc }, name the relative .json path the doc has in that folder (posts/hello.json); its link is base_url plus that path with .json replaced by .html. ` +
    'A doc is in the email when its meta.date, meta.published or meta.updated is on or after since; a draft (meta.draft true) is left out. Each is its title as a link, its 160-character excerpt and its date, newest first, then by name; by_tag: true groups them under each tag in meta.tags (a doc with none under Other). ' +
    'Nothing is sent and nothing is fetched: this tool asks no network, base_url is only written into links, and sending the email is up to you. ' +
    'Gives { subject, html, text, entries: [{ name, title, date }] }, date the day each doc was published or last updated. A since that is no day, a base_url that is not http or https, a duplicate name or a name that is not a relative .json path is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DIGEST_DOCS,
        description: 'The docs: each its relative .json path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative .json path, such as posts/hello.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      since: { type: 'string', description: 'An ISO date such as 2026-11-01: the docs published or changed on or after it' },
      base_url: { type: 'string', description: 'The http or https address the pages live under; only written into links, never fetched' },
      title: { type: 'string', description: 'The subject and heading (Docs since <since> when not given)' },
      by_tag: { type: 'boolean', default: false, description: 'true groups the docs under each tag in their meta.tags' },
    },
    required: ['docs', 'since', 'base_url'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(argumentText(v).slice(0, 200));
const isName = (name) => typeof name === 'string' && name.endsWith('.json') && !/[\\\0]/.test(name) && !name.split('/').some((p) => p === '' || p === '.' || p === '..');

export async function handler(args, size) {
  if (!Array.isArray(args.docs) || args.docs.length < 1 || args.docs.length > MAX_DIGEST_DOCS) throw bad(`docs must hold 1 to ${MAX_DIGEST_DOCS} { name, doc } entries`);
  const day = typeof args.since === 'string' ? dayOf(args.since) : null;
  if (!day) throw bad(`since must be an ISO date such as 2026-11-01, not ${quoted(args.since)}`);
  const root = typeof args.base_url === 'string' ? feedRoot(args.base_url) : null;
  if (!root) throw bad(`base_url must be an http or https address, not ${quoted(args.base_url)}`);
  if (args.title !== undefined && typeof args.title !== 'string') throw bad('title must be a string');
  if (args.by_tag !== undefined && typeof args.by_tag !== 'boolean') throw bad('by_tag must be true or false');

  const seen = new Set();
  const entries = [];
  args.docs.forEach((item, i) => {
    if (!isMap(item)) throw bad(`docs[${i}] must be { name, doc }`);
    if (!isName(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is not a relative .json path such as posts/hello.json`);
    if (seen.has(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is a duplicate; each doc has its own name`);
    seen.add(item.name);
    checkDoc(item.doc, size, `docs[${i}].doc`);
    const entry = digestEntry(item.doc, item.name, root, '.html', day);
    if (entry) entries.push(entry);
  });

  const subject = args.title ?? `Docs since ${args.since}`;
  const { html, text } = digestMail(subject, entries, args.by_tag === true);
  return result({ subject, html, text, entries: entries.map((e) => ({ name: e.rel, title: e.title, date: e.day })) }, false, 'digest');
}
