// What is wrong with the HTML of a built docs site, page by page, read with the HTML import's own
// tokenizer (packages/text/from-html.js): an element left open, closed out of order or closed with
// nothing open; an id used twice on a page; an empty href; a #fragment, or a page.html#fragment to
// another built page, that names no id there. Each problem names the page, the element and its line.
// scripts/docs-site-html.test.mjs runs it over the whole site.
import fs from 'node:fs';
import path from 'node:path';
import { htmlTokens } from '../../packages/text/from-html.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// A fragment a browser scrolls to with no id behind it.
const BUILT_IN = new Set(['', 'top']);
// A fragment that is a page's own state, not a place on it (the playground's #example=block-card).
const STATE = /=/;
// The Elixir reader's frozen output, copied from goldens/ as synced: a block page's <div class="golden">
// and the whole snapshot pages under fixtures/. A lone toc block there links to headings the sample
// does not hold, so its #links are left out; its tags and ids are checked as the page's own.
const SAMPLE = /(?:^|\s)golden(?:\s|$)/;
const SAMPLE_PAGE = /^fixtures\//;

/** Each .html file under `dir`, as a path relative to it with / separators, sorted. */
export function htmlFiles(dir, sub = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
    const rel = sub ? `${sub}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...htmlFiles(dir, rel));
    else if (entry.name.endsWith('.html')) out.push(rel);
  }
  return out.sort();
}

/** A page's elements as { name, attrs, line } and its nesting problems, as `file:line: words`. */
function readPage(file, html) {
  const problems = [];
  const elements = [];
  const stack = [];
  let line = 1;
  let counted = 0;
  const lineAt = (at) => {
    for (let k = html.indexOf('\n', counted); k !== -1 && k < at; k = html.indexOf('\n', k + 1)) line += 1;
    counted = Math.max(counted, at);
    return line;
  };
  const tag = (el) => `<${el.name}> (line ${el.line})`;
  for (const tok of htmlTokens(html)) {
    if (tok.kind === 'text') continue;
    const at = lineAt(tok.at);
    if (tok.kind === 'open') {
      const el = { name: tok.name, attrs: tok.attrs, line: at, sample: Boolean(stack.at(-1)?.sample) || SAMPLE.test(tok.attrs.get('class') ?? '') };
      elements.push(el);
      if (!VOID.has(tok.name) && html[tok.end - 2] !== '/') stack.push(el);
      continue;
    }
    if (VOID.has(tok.name)) {
      problems.push(`${file}:${at}: </${tok.name}> closes a void element`);
      continue;
    }
    const k = stack.findLastIndex((el) => el.name === tok.name);
    if (k === -1) {
      problems.push(`${file}:${at}: </${tok.name}> closes nothing open`);
      continue;
    }
    for (const el of stack.slice(k + 1).reverse()) problems.push(`${file}:${at}: </${tok.name}> closes ${tag(stack[k])} while ${tag(el)} is still open`);
    stack.length = k;
  }
  for (const el of stack) problems.push(`${file}:${el.line}: ${tag(el)} is never closed`);
  return { elements, problems };
}

/** Every problem on the built site in `dir`, as `page:line: words`; [] when there are none. */
export function siteHtmlProblems(dir, files = htmlFiles(dir)) {
  const pages = new Map();
  const problems = [];
  for (const file of files) {
    const page = readPage(file, fs.readFileSync(path.join(dir, file), 'utf8'));
    page.ids = new Map();
    for (const el of page.elements) {
      const id = el.attrs.get('id');
      if (id === undefined) continue;
      if (page.ids.has(id)) problems.push(`${file}:${el.line}: <${el.name}> repeats id="${id}" of line ${page.ids.get(id)}`);
      else page.ids.set(id, el.line);
    }
    pages.set(file, page);
    problems.push(...page.problems);
  }
  for (const [file, page] of pages) {
    for (const el of page.elements) {
      const href = el.attrs.get('href');
      if (href === undefined) continue;
      if (!href.trim()) {
        problems.push(`${file}:${el.line}: <${el.name}> has an empty href`);
        continue;
      }
      const m = /^([^:?#]*\.html)?#(.*)$/.exec(href);
      if (!m || el.sample || SAMPLE_PAGE.test(file)) continue;
      let fragment;
      try {
        fragment = decodeURIComponent(m[2]);
      } catch {
        fragment = m[2];
      }
      const target = m[1] ? path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1])) : file;
      const other = pages.get(target);
      if (!other) problems.push(`${file}:${el.line}: <${el.name} href="${href}"> links to ${target}, which the site does not build`);
      else if (!BUILT_IN.has(fragment) && !STATE.test(fragment) && !other.ids.has(fragment)) problems.push(`${file}:${el.line}: <${el.name} href="${href}"> links to #${fragment}, which no element of ${target} has as its id`);
    }
  }
  return problems;
}
