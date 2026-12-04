// SPDX-License-Identifier: Apache-2.0
// Diagnostics explained in `portable-doc lsp`: each diagnostic links (codeDescription.href) to its section
// on the docs site, and a hover inside a diagnostic's range shows what `portable-doc codes <code>` prints
// for a validate reason code, what `lint --explain <rule>` prints for a lint rule, and check --sarif's
// fix for a budget rule. The texts are those commands' own; only dead-link's short note is written here.

import { CODES } from '@portable-doc/validate';
import { BUDGET_HELP, BUDGET_SHORT } from './check-sarif.js';
import { codeDetail, codeText } from './commands/codes.js';
import { RULES } from './lint-core.js';
import { explainText } from './lint-explain.js';
import { refusedWhen } from './words.js';

/** Where the docs site (npm run docs:site) is served; each page and anchor below is one of its own. */
export const DOCS_SITE = 'https://frikkern.github.io/portable-doc/';

const DEAD_LINK = 'dead-link: a #anchor names no heading or block id in this doc, or a relative .json path names no file from this doc\'s folder (or no heading or block id in it).\nFix: point the link at a heading, block id or file that is there; portable-doc links --check lists every dead link in a folder.\n';

const isBudget = (code) => Object.hasOwn(BUDGET_SHORT, code);

/** The docs site address that explains diagnostic `code`: its codes.html or lint-rules.html section, else the command's section on cli.html. */
export function docsHref(code) {
  if (CODES.includes(code)) return `${DOCS_SITE}codes.html#${encodeURIComponent(code)}`;
  if (RULES.includes(code)) return `${DOCS_SITE}lint-rules.html#${encodeURIComponent(code)}`;
  if (code === 'dead-link') return `${DOCS_SITE}cli.html#links`;
  if (code === 'overdue' || code === 'bad-due') return `${DOCS_SITE}cli.html#tasks`;
  if (code === 'stale-toc') return `${DOCS_SITE}cli.html#toc`;
  if (code === 'citation-missing') return `${DOCS_SITE}cli.html#lsp`;
  if (isBudget(code) || code === 'unknown-var' || code === 'unsafe-var') return `${DOCS_SITE}cli.html#check`;
  return `${DOCS_SITE}cli.html#validate`;
}

/** Each diagnostic with its codeDescription: the docs site section for its code. */
export const described = (list) => list.map((d) => ({ ...d, codeDescription: { href: docsHref(d.code) } }));

/** The full explanation of diagnostic `code` as plain text, or null for one with none (bad JSON: the message is all). */
export function explanation(code) {
  if (CODES.includes(code)) {
    const detail = codeDetail(code);
    return detail ? codeText(detail) : `${code}\n  Refused when ${refusedWhen(code)}.\n`;
  }
  if (RULES.includes(code)) return explainText(code, false);
  if (code === 'dead-link') return DEAD_LINK;
  if (isBudget(code)) return `${code}: ${BUDGET_SHORT[code]}.\nFix: ${BUDGET_HELP}\n`;
  return null;
}

const before = (a, b) => a.line < b.line || (a.line === b.line && a.character <= b.character);
const inside = (range, position) => before(range.start, position) && before(position, range.end);

/**
 * The hover for the diagnostics of `list` whose range holds `position`: each code's explanation once,
 * as Markdown with a link to its docs section, and the first such diagnostic's range; null for none.
 */
export function diagnosticHover(list, position) {
  const here = (list ?? []).filter((d) => d?.range && inside(d.range, position));
  const parts = [];
  const seen = new Set();
  for (const d of here) {
    if (seen.has(d.code)) continue;
    seen.add(d.code);
    const text = explanation(d.code);
    if (text !== null) parts.push(`**[${d.code}](${d.codeDescription?.href ?? docsHref(d.code)})**\n\n\`\`\`text\n${text.endsWith('\n') ? text : `${text}\n`}\`\`\``);
  }
  return parts.length ? { value: parts.join('\n\n---\n\n'), range: here[0].range } : null;
}

/** A type's hover (or null) with the diagnostics' explanations after it. */
export function withDiagnostics(typeHover, list, position) {
  const more = diagnosticHover(list, position);
  if (!more) return typeHover;
  if (!typeHover) return { contents: { kind: 'markdown', value: more.value }, range: more.range };
  return { ...typeHover, contents: { kind: 'markdown', value: `${typeHover.contents.value}\n\n---\n\n${more.value}` } };
}
