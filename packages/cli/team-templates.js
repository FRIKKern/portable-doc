// SPDX-License-Identifier: Apache-2.0
// A team's own templates for `portable-doc new`: the .json files in the folder portable-doc.json's
// "templates" key names, each found by its name (runbook.json is runbook). new --template NAME looks
// there first, then among the built-in starters (templates.js); new --list prints both.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { closest, parseDoc, readUtf8, readWords, UsageError } from './shared.js';
import { fromTemplateFile } from './template-file.js';
import { TEMPLATES } from './templates.js';
import { shown } from './words.js';

/** The most template files the folder may hold. */
export const MAX_TEMPLATES = 200;

/** The team's templates under `config`: { label, files: Map of name to path }, or null when it names no folder. A UsageError when the folder cannot be read or holds too many. */
export function teamTemplates(config) {
  if (!config?.templates) return null;
  const dir = path.resolve(config.dir, config.templates);
  const label = shown(path.relative(process.cwd(), dir) || '.');
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    throw new UsageError(`${label}: cannot read the templates folder portable-doc.json names: ${readWords(error)}`);
  }
  const names = entries.filter((e) => e.isFile() && e.name.endsWith('.json') && e.name.length > 5).map((e) => e.name).sort();
  if (names.length > MAX_TEMPLATES) throw new UsageError(`${label}: ${names.length} templates; the templates folder may hold at most ${MAX_TEMPLATES}`);
  return { label, files: new Map(names.map((n) => [n.slice(0, -5), path.join(dir, n)])) };
}

const tooBig = (file) => fs.statSync(file).size > MAX_DOC_BYTES;
const shownPath = (file) => shown(path.relative(process.cwd(), file) || file);

/** The team template `file`, filled as a --template file is: { doc } or { error }. */
function fromTeam(file, opts) {
  try {
    if (tooBig(file)) return { error: `${shownPath(file)}: over ${MAX_DOC_BYTES} bytes, too large for a template` };
  } catch (error) {
    return { error: `${shownPath(file)}: cannot read template: ${readWords(error)}` };
  }
  return fromTemplateFile(path.relative(process.cwd(), file) || file, opts);
}

/** The template `name` from the team's folder, then the built-ins: { doc } or { error }; a UsageError naming the closest when neither has it. */
export function namedTemplate(name, team, title = 'Untitled') {
  if (team?.files.has(name)) return fromTeam(team.files.get(name), { title });
  if (Object.hasOwn(TEMPLATES, name)) return { doc: TEMPLATES[name].make(title) };
  const near = closest(name, [...(team?.files.keys() ?? []), ...Object.keys(TEMPLATES)]);
  throw new UsageError(`unknown template ${shown(name)}${near === undefined ? '' : `\nDid you mean ${near}?`}`);
}

const inline = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n?.value === 'string' ? n.value : inline(n?.content ?? n?.children))).join('') : '');

/** A template doc's one line: its meta.description, else its first heading's words, else its title. */
function about(file) {
  try {
    if (tooBig(file)) return 'over the size limit';
    const { doc, failure } = parseDoc(file, readUtf8(file).replace(/^\uFEFF/, ''));
    if (failure) return 'cannot be read as JSON';
    const heading = Array.isArray(doc?.blocks) ? doc.blocks.find((b) => b?.type === 'heading') : undefined;
    const line = [doc?.meta?.description, typeof heading?.text === 'string' ? heading.text : inline(heading?.content), doc?.title].find((s) => typeof s === 'string' && s.trim() !== '');
    return shown((line ?? '').replace(/\s+/g, ' ').trim());
  } catch (error) {
    return `cannot read: ${readWords(error)}`;
  }
}

/** Every template name with where it comes from and its one line, as `new --list` prints them: the team's first, then each built-in it does not hide. */
export function listTemplates(team) {
  const rows = [];
  for (const [name, file] of team?.files ?? []) rows.push([shown(name), `${team.label}/${shown(path.basename(file))}`, about(file)]);
  for (const [name, t] of Object.entries(TEMPLATES)) if (!team?.files.has(name)) rows.push([name, 'built-in', t.about]);
  let w0 = 0, w1 = 0;
  for (const [name, from] of rows) (w0 = Math.max(w0, name.length)), (w1 = Math.max(w1, from.length));
  return rows.map(([name, from, line]) => `${name.padEnd(w0)}  ${from.padEnd(w1)}  ${line}`.trimEnd() + '\n').join('');
}
