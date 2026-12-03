// SPDX-License-Identifier: Apache-2.0
// A team's own templates for `portable-doc new --template NAME`: each NAME.json in the folder
// portable-doc.json's "templates" names. new looks a name up there first, then among the built-in
// starters (templates.js); --list shows both with where each comes from.

import fs from 'node:fs';
import path from 'node:path';
import { readConfig } from './config.js';
import { parseDoc, readUtf8, readWords } from './shared.js';
import { placeholders } from './template-file.js';
import { TEMPLATES } from './templates.js';
import { shown } from './words.js';

/** The most template files a folder may hold. */
export const MAX_TEMPLATES = 200;
/** The largest template file new reads, the size the CLI's other doc readers stop at. */
export const MAX_TEMPLATE_BYTES = 32 * 1024 * 1024;

export const relative = (file) => shown(path.relative(process.cwd(), file) || '.');

/**
 * The templates folder of the portable-doc.json in effect from the working folder: { templates: Map name → file },
 * an empty map with no file or no "templates" key, or { error } as one line naming the folder.
 */
export function teamTemplates(config = readConfig()) {
  const templates = new Map();
  if (!config?.templates) return { templates };
  const where = relative(config.templates);
  let entries;
  try {
    entries = fs.readdirSync(config.templates, { withFileTypes: true });
  } catch (error) {
    return { error: `${where}: cannot read the templates folder portable-doc.json names: ${readWords(error)}` };
  }
  const names = entries.filter((e) => e.name.endsWith('.json') && e.name.length > 5 && !e.isDirectory()).map((e) => e.name).sort();
  if (names.length > MAX_TEMPLATES) return { error: `${where}: ${names.length} templates; a templates folder holds at most ${MAX_TEMPLATES}` };
  for (const name of names) templates.set(name.slice(0, -'.json'.length), path.join(config.templates, name));
  return { templates };
}

/** `file` as a template new may read: null, or one line saying why not. */
export function tooBig(file) {
  try {
    const { size } = fs.statSync(file);
    return size > MAX_TEMPLATE_BYTES ? `${relative(file)}: the template is over 32 MiB; nothing written` : null;
  } catch (error) {
    return `${relative(file)}: cannot read template: ${readWords(error)}`;
  }
}

const plain = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n?.value === 'string' ? n.value : plain(n?.content))).join('') : '');

/** A team template's one line: its meta.description, else its first heading's words; then the names it needs from --set. */
function about(file) {
  if (tooBig(file)) return '';
  let parsed;
  try {
    parsed = parseDoc(relative(file), readUtf8(file).replace(/^﻿/, ''));
  } catch {
    return '';
  }
  const doc = parsed.doc;
  const heading = Array.isArray(doc?.blocks) ? doc.blocks.find((b) => b?.type === 'heading') : undefined;
  const line = typeof doc?.meta?.description === 'string' && doc.meta.description.trim() ? doc.meta.description.trim() : plain(heading?.content).trim();
  const names = [...placeholders(doc ?? null)].filter((name) => name !== 'title' && name !== 'date');
  return names.length ? `${line}${line ? ' ' : ''}(--set ${names.join(', ')})` : line;
}

/** Every template new knows, a line each: name, where it comes from, and its one line; a team's own first. */
export function allTemplatesList(templates) {
  const rows = [];
  for (const [name, file] of templates) rows.push([name, relative(file), shown(about(file)).replace(/\s+/g, ' ')]);
  for (const name of Object.keys(TEMPLATES)) if (!templates.has(name)) rows.push([name, 'built-in', TEMPLATES[name].about]);
  let nameWidth = 0, fromWidth = 0;
  for (const [name, from] of rows) (nameWidth = Math.max(nameWidth, name.length)), (fromWidth = Math.max(fromWidth, from.length));
  return rows.map(([name, from, line]) => `${name.padEnd(nameWidth)}  ${from.padEnd(fromWidth)}  ${line}`.trimEnd() + '\n').join('');
}
