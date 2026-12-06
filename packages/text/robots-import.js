// SPDX-License-Identifier: Apache-2.0
// fromRobots: a robots.txt (RFC 9309) as a crawler rules doc, read as text only: no address is fetched, no
// sitemap read. Read: groups of one or more User-agent lines followed by Allow, Disallow and Crawl-delay lines;
// Sitemap lines anywhere; # comments (the lines right above a group or a rule are its note); blank lines; * and
// $ in path patterns; every other field left out with one notice per name.
// Written: the file name as the title; one line on which rule wins; per group a heading naming its crawlers
// (* as "all crawlers"), a table of each rule (Allow or Disallow, its pattern as code, what it matches in words)
// and its Crawl-delay; then the Sitemaps as links (through safeUrl; one that is not safe stays code).
// Every line is charged to the import's work meter (import-work.js) before it is read, and every cell before
// its table is built; where the budget runs out the rest is left out, said in a last paragraph and the budget
// notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one source line over its length. */
export const LINE_WORK = 8;
export const UNKNOWN = 'robots_unknown_field';
export const NO_RULES = 'robots_no_rules';
export const OUTSIDE = 'robots_rule_outside_group';
export const SYNTAX = 'robots_syntax';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const WINS =
  'A crawler follows the group that names it (else the group for all crawlers); within it the most specific (longest) matching rule wins, and Allow wins a tie. A path no rule matches is allowed.';

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const and = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** What a path pattern matches, in words: "everything", "nothing", "paths starting /x", "paths ending .pdf". */
export function ruleWords(pattern) {
  if (!pattern) return 'nothing';
  let anchored = pattern.endsWith('$');
  let body = anchored ? pattern.slice(0, -1) : pattern;
  if (!anchored || body.endsWith('*')) {
    anchored = false;
    body = body.replace(/\*+$/, '');
  }
  if (!anchored && (body === '' || body === '/')) return 'everything';
  const parts = body.split(/\*+/);
  if (parts.length === 1) return anchored ? `only the path ${body}` : `paths starting ${body}`;
  const [first, ...rest] = parts;
  const open = first === '' || first === '/';
  if (open && rest.length === 1) return `${anchored ? 'paths ending' : 'paths containing'} ${rest[0]}`;
  const head = open ? `paths containing ${rest.shift()}` : `paths starting ${first}`;
  return `${head}${rest.map((part) => `, then anything, then ${part}`).join('')}${anchored ? ', at the end' : ''}`;
}

/**
 * A robots.txt as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromRobots(text, limits, { title = 'robots.txt' } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const groups = [];
  const sitemaps = [];
  const unknown = new Map();
  const notices = [];
  let group = null;
  let agents = false; // the last field read was a User-agent, so another joins its group
  let above = [];
  let outside = null;
  let syntax = null;
  let cutAt = -1;

  for (let n = 0; n < lines.length; n++) {
    if (!meter.spend(LINE_WORK + lines[n].length)) {
      cutAt = n;
      break;
    }
    const hash = lines[n].indexOf('#');
    const s = (hash === -1 ? lines[n] : lines[n].slice(0, hash)).trim();
    if (!s) {
      if (hash === -1) above = [];
      else above.push(lines[n].slice(hash).replace(/^#+\s*/, '').trim());
      continue;
    }
    const colon = s.indexOf(':');
    if (colon === -1) {
      syntax ??= { line: n + 1, count: 0 };
      syntax.count++;
      above = [];
      continue;
    }
    const key = s.slice(0, colon).trim().toLowerCase();
    const value = s.slice(colon + 1).trim();
    const note = above.filter(Boolean).join(' ');
    above = [];
    if (/^user[-_ ]?agent$/.test(key)) {
      if (!group || !agents) groups.push((group = { agents: [], rules: [], note, line: n + 1 }));
      group.agents.push(value || '(no name)');
      agents = true;
    } else if (key === 'allow' || key === 'disallow' || key === 'crawl-delay') {
      agents = false;
      if (!group) {
        outside ??= { line: n + 1, count: 0 };
        outside.count++;
      } else if (key === 'crawl-delay') group.delay = value;
      else group.rules.push({ kind: key === 'allow' ? 'Allow' : 'Disallow', pattern: value.split(/\s/)[0], note });
    } else if (key === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if (!unknown.has(key)) unknown.set(key, n + 1);
  }

  const blocks = [{ type: 'paragraph', content: t(WINS) }];
  for (const g of groups) {
    if (meter.over || !meter.spend(g.agents.length * CELL_WORK)) break;
    const names = [...new Set(g.agents.map((a) => (a === '*' ? 'all crawlers' : a)))];
    blocks.push({ type: 'heading', level: 1, content: t(`For ${and(names)}`) });
    if (g.note) blocks.push({ type: 'paragraph', content: t(g.note) });
    if (!g.rules.length) {
      blocks.push({ type: 'paragraph', content: t('No rules: every path is allowed.') });
      notices.push({ code: NO_RULES, path: `/blocks/${blocks.length - 1}`, line: g.line, fix: `the group for ${and(names)} has no Allow or Disallow rule, so it allows every path` });
    } else {
      const work = g.rules.reduce((sum, r) => sum + r.pattern.length * 12, 0);
      if (!meter.spend((g.rules.length + 1) * 4 * CELL_WORK + work)) break;
      const notes = g.rules.some((r) => r.note);
      blocks.push({
        type: 'table',
        head: [t('Rule'), t('Path'), t('Matches'), ...(notes ? [t('Note')] : [])],
        rows: g.rules.map((r) => [t(r.kind), code(r.pattern), t(ruleWords(r.pattern)), ...(notes ? [t(r.note)] : [])]),
      });
    }
    if (g.delay) blocks.push({ type: 'paragraph', content: t(`Crawl-delay: wait ${g.delay} ${g.delay === '1' ? 'second' : 'seconds'} between requests.`) });
  }
  if (sitemaps.length && !meter.over && meter.spend(sitemaps.length * CELL_WORK)) {
    blocks.push({ type: 'heading', level: 1, content: t('Sitemaps') });
    blocks.push({
      type: 'list',
      ordered: false,
      items: sitemaps.map((url) => {
        const href = safeUrl(url);
        return { content: href ? [{ type: 'link', href, children: t(url) }] : code(url) };
      }),
    });
  }
  if (outside) notices.push({ code: OUTSIDE, path: '', line: outside.line, fix: `${outside.count === 1 ? 'a rule comes' : `${outside.count} rules come`} before any User-agent line, so no crawler follows ${outside.count === 1 ? 'it; it is' : 'them; they are'} left out` });
  for (const [key, line] of unknown) notices.push({ code: UNKNOWN, path: '', line, fix: `the field ${key} is not one robots.txt defines (User-agent, Allow, Disallow, Crawl-delay, Sitemap), so its lines are left out` });
  if (syntax) notices.push({ code: SYNTAX, path: '', line: syntax.line, fix: `${syntax.count === 1 ? 'a line has' : `${syntax.count} lines have`} no field: value, so ${syntax.count === 1 ? 'it is' : 'they are'} left out` });
  if (cutAt !== -1 || meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const line = cutAt === -1 ? lines.length : cutAt + 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, line, lines.length - line + 1));
  } else if (!groups.length) blocks.push({ type: 'paragraph', content: t('This file names no crawler, so every path is allowed for all of them.') });
  return { doc: importMeta({ title, blocks }), notices };
}
