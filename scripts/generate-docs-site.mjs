import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { CODES } from '@portable-doc/validate';
import { examplePart } from './lib/docs-type-example.mjs';
import { mistakeExampleId, mistakeFixtures } from './playground/examples.mjs';
import { writePlayground } from './playground/page.mjs';
import { codeAnchor } from './playground/code-link.js';
import { writeLlms } from './lib/docs-llms.mjs';
import { oldNamesFor, writeOldNames } from './lib/docs-old-names.mjs';
import { writeStarters } from './lib/docs-starters.mjs';
import { writeExamples } from './lib/docs-examples.mjs';
import { writeLintRules } from './lib/docs-lint-rules.mjs';
import { writeFormats } from './lib/docs-formats.mjs';
import { blockFormats, blockFormatsCss } from './lib/docs-block-formats.mjs';
import { codesFinder } from './lib/docs-codes-find.mjs';
import { insertRuns } from './lib/docs-cli-examples.mjs';
import { writeRecipes } from './lib/docs-recipes.mjs';
import { MANUAL_PAGES, manualPart, writeManual } from './lib/docs-manual.mjs';
import { writeWritingStyle } from './lib/docs-writing-style.mjs';
import { exampleEnv } from './lib/docs-clock.mjs';
import { rejectSymlinkPath, resolveOutputPath } from './lib/output-path.mjs';
import { searchBox, searchCss, sitePages, writeSearchIndex } from './docs-search.mjs';
import { readBlockSchema } from '../packages/validate/spec-schema.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const defaultOutput = path.join(root, 'dist', 'docs-site');
const markerName = '.portable-doc-docs-site.json';
const variants = [
  ['light-en', 'Light · English'],
  ['dark-en', 'Dark · English'],
  ['light-nb-NO', 'Light · Norsk bokmål'],
  ['dark-nb-NO', 'Dark · Norsk bokmål'],
];
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');
// The commit of this repository the site is built from, so the site can say which one it shows; null outside git.
function siteCommit() {
  const git = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' });
  return git.status === 0 ? git.stdout.trim() : null;
}
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const repoFileUrl = 'https://github.com/FRIKKern/portable-doc/blob/main/';
const safeId = /^[a-z\d][a-z\d_-]*$/i;

function headingText(tokens) {
  return tokens.map((token) => {
    if (token.type === 'image') return headingText(token.children ?? []);
    if (token.type === 'softbreak' || token.type === 'hardbreak') return ' ';
    return token.type === 'text' || token.type === 'code_inline' ? token.content : '';
  }).join('');
}

// SPEC.md (or a package README) as HTML, raw HTML off; a relative link points at that file on GitHub, since the
// site holds no copy of it, resolved against `folder`, the Markdown file's own folder in the repo ('' for the root).
// Headings sit one level down, so the page's own h1 stays the only one. Each heading gets an id from
// headingSlug and a link mark to itself; a Contents list of the #, ## and ### headings
// (the page's h2 to h4) leads the page.
export function renderSpec(markdown, folder = '') {
  const base = new URL(folder ? `${folder.replace(/\/+$/, '')}/` : '', repoFileUrl);
  const md = new MarkdownIt({ html: false });
  const linkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet('href') ?? '';
    if (href && !/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) tokens[idx].attrSet('href', new URL(href, base).href);
    return linkOpen(tokens, idx, options, env, self);
  };
  const tokens = md.parse(markdown, {});
  const seen = new Set();
  const contents = [];
  tokens.forEach((token, idx) => {
    if (token.type !== 'heading_open') return;
    const text = headingText(tokens[idx + 1].children ?? []);
    const id = headingSlug(text, seen);
    token.attrSet('id', id);
    tokens.slice(idx).find((t) => t.type === 'heading_close').meta = { id };
    if (Number(token.tag.slice(1)) <= 3) contents.push(`<li class="level-${token.tag.slice(1)}"><a href="#${escapeHtml(id)}">${escapeHtml(text)}</a></li>`);
  });
  for (const rule of ['heading_open', 'heading_close']) {
    md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
      tokens[idx].tag = `h${Math.min(Number(tokens[idx].tag.slice(1)) + 1, 6)}`;
      const mark = tokens[idx].meta?.id ? `<a class="anchor" href="#${escapeHtml(tokens[idx].meta.id)}" aria-label="Link to this section">#</a>` : '';
      return mark + self.renderToken(tokens, idx, options);
    };
  }
  const list = contents.length ? `<nav class="contents" aria-label="Contents"><p><strong>Contents</strong></p><ul>${contents.join('')}</ul></nav>` : '';
  return list + md.renderer.render(tokens, md.options, {});
}

// A heading's id: letters and digits of any script, lowercased, every other run one `-`, 'section'
// when nothing is left; made unique against `seen` with -2, -3 (the React headingIds rule).
export function headingSlug(text, seen = new Set()) {
  const base = String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'section';
  let id = base;
  for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
  seen.add(id);
  return id;
}

// One anchored section per reason code, from the rows of the CODES.md table: what refuses it and where
// the rule comes from, plus a broken fixture that expects it, when one does, and a link to the playground's
// Mistakes example for the code, when it has one. A code with no row throws.
export function codesBody(markdown, codes, broken = []) {
  const mistakes = new Set(mistakeFixtures(broken.map((entry) => entry.name)).map(([code]) => code));
  const md = new MarkdownIt({ html: false });
  const rows = new Map();
  for (const line of markdown.split('\n')) {
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    const code = /^`([a-z_]+)`$/.exec(cells[0] ?? '')?.[1];
    if (code && cells.length >= 3 && !rows.has(code)) rows.set(code, cells);
  }
  const missing = codes.filter((code) => !rows.has(code));
  if (missing.length) throw new Error(`packages/validate/CODES.md: no row for ${missing.join(', ')}`);
  const sections = codes.map((code) => {
    const [, refused, from] = rows.get(code);
    const fixture = broken.find((entry) => entry.expect.every((e) => e.code === code)) ?? broken.find((entry) => entry.expect.some((e) => e.code === code));
    const example = fixture
      ? `<h3>Example</h3><p>From <code>fixtures/broken/${escapeHtml(fixture.name)}</code>, refused at ${fixture.expect.filter((e) => e.code === code).map((e) => `<code>${escapeHtml(e.path)}</code>`).join(', ')}.</p><pre class="source"><code>${escapeHtml(JSON.stringify(fixture.doc, null, 2))}</code></pre>`
      : '';
    const tryIt = mistakes.has(code) ? `<p><a class="try-it" href="playground.html#example=${encodeURIComponent(mistakeExampleId(code))}">Try it in the playground</a></p>` : '';
    const anchor = escapeHtml(codeAnchor(code) ?? code);
    return `<section class="code" id="${anchor}"><h2><a href="#${anchor}"><code>${escapeHtml(code)}</code></a></h2><p>Refused when ${md.renderInline(refused)}.</p><p>From: ${md.renderInline(from)}.</p>${tryIt}${example}</section>`;
  }).join('');
  return `<h1>Reason codes</h1><p class="lede">Every error the check gives names one of these codes. Each has its own anchor, so a message can link straight to it: <code>codes.html#unknown_block_type</code>.</p>${codesFinder()}${sections}`;
}

// The MCP page's tool examples, one real call and reply per tool (scripts/lib/docs-mcp-examples.mjs).
// Three tools answer with a promise and the build is synchronous, so the examples run in a child, on the
// build's clock, in UTC and the C locale (docs-clock.mjs), as the CLI examples and recipes do.
function mcpExamples() {
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'lib', 'docs-mcp-examples.mjs')], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: exampleEnv() });
  if (run.status !== 0) throw new Error(`MCP examples: ${(run.stderr || run.error?.message || `exited ${run.status}`).trim().split('\n')[0]}`);
  return run.stdout;
}

// The Command line page's example runs, one per command (scripts/lib/docs-cli-examples.mjs): main()
// answers with a promise and the build is synchronous, so they run in a child, as the MCP examples do.
function cliRuns() {
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'lib', 'docs-cli-examples.mjs')], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: exampleEnv() });
  if (run.status !== 0) throw new Error(`CLI examples: ${(run.stderr || run.error?.message || `exited ${run.status}`).trim().split('\n')[0]}`);
  return JSON.parse(run.stdout);
}

function brokenFixtures() {
  const directory = path.join(root, 'fixtures', 'broken');
  return fs.readdirSync(directory).filter((file) => file.endsWith('.json')).sort().map((name) => ({ name, ...JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')) }));
}

function page(title, stamp, body, { base = '', htmlAttrs = '', head = '' } = {}) {
  return `<!doctype html>
<html lang="en"${htmlAttrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="portable-doc-pack-stamp" content="${stamp}"><title>${escapeHtml(title)} · PortableDoc</title>${head}
<style>
  :root { color-scheme: light dark; font-family: Inter, ui-sans-serif, system-ui, sans-serif; background: #f6faf9; color: #18302a; }
  * { box-sizing: border-box; } body { margin: 0; }
  @scope (body) to (.golden, .pg-render) {
  a { color: #08735d; } code, pre { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
  h1 { font-size: clamp(2rem, 5vw, 4.5rem); line-height: .98; letter-spacing: -.05em; max-width: 850px; } h2 { margin-top: 42px; }
  img { width: 100%; height: auto; border-radius: 8px; border: 1px solid #d5e0dd; }
  }
  body > header, body > main, body > footer { width: min(1120px, calc(100% - 32px)); margin: auto; } body > footer { padding: 0 0 32px; font-size: .9rem; } @media print { body > footer { display: none; } }
  body > header { padding: 28px 0 14px; display: flex; gap: 20px; align-items: baseline; flex-wrap: wrap; }
  body > header a { font-weight: 750; text-decoration: none; } nav { display: flex; gap: 14px; flex-wrap: wrap; } body > main { padding: 12px 0 64px; }
  .lede { max-width: 760px; font-size: 1.16rem; line-height: 1.6; } .stamp { overflow-wrap: anywhere; font-size: .86rem; color: #536b65; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
  .card { border: 1px solid #bcd0cb; border-radius: 14px; padding: 18px; background: #fff; } .card h3 { margin-top: 0; }
  .shots { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .names { columns: 14em; padding: 0; list-style: none; line-height: 1.8; } .find { margin: 18px 0 6px; } .names .field { font-size: .85em; opacity: .75; } .find input { font: inherit; padding: 4px 8px; margin-right: 8px; } .fields { border-collapse: collapse; width: 100%; } .fields th, .fields td { text-align: left; padding: 6px 12px 6px 0; border-bottom: 1px solid #d5e0dd; vertical-align: top; overflow-wrap: anywhere; }
  ${searchCss}
  .golden { padding: 24px; border: 1px solid #bcd0cb; border-radius: 12px; background: #fff; color: #111; overflow: auto; }
  .source { overflow: auto; padding: 16px; border: 1px solid #bcd0cb; border-radius: 12px; font-size: .86rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .spec { overflow-wrap: anywhere; padding: 20px; border: 1px solid #bcd0cb; border-radius: 12px; background: #fff; line-height: 1.55; }
  .spec nav.contents { display: block; } .spec .contents ul { margin: 0; padding-left: 20px; } .spec .contents li.level-2 { margin-left: 18px; } .spec .contents li.level-3 { margin-left: 36px; } .spec .anchor { margin-left: 8px; font-weight: 400; text-decoration: none; opacity: .5; } .spec .anchor:hover, .spec .anchor:focus { opacity: 1; }
  .spec pre { overflow: auto; line-height: 1.3; } .spec table { border-collapse: collapse; } .spec th, .spec td { text-align: left; padding: 6px 12px 6px 0; border-bottom: 1px solid #d5e0dd; vertical-align: top; }
  @media (prefers-color-scheme: dark) { :root { background: #101715; color: #e7f2ef; } .card, .spec { background: #17211f; border-color: #38534c; } .stamp { color: #a8bdb7; } @scope (body) to (.golden) { a { color: #74d4bd; } img { border-color: #38534c; } } .fields th, .fields td, .spec th, .spec td, .source { border-color: #38534c; } }
</style>
</head>
<body>
  <header><a href="${base}index.html">PortableDoc</a><nav><a href="${base}playground.html">Playground</a><a href="${base}spec.html">Spec</a><a href="${base}codes.html">Reason codes</a><a href="${base}lint-rules.html">Lint rules</a><a href="${base}writing-style.html">Writing style</a><a href="${base}cli.html">Command line</a><a href="${base}mcp.html">MCP server</a><a href="${base}formats.html">Formats</a><a href="${base}old-names.html">Old names</a><a href="${base}starters.html">Starters</a><a href="${base}examples.html">Examples</a><a href="${base}index.html#blocks">Block types</a><a href="${base}index.html#fixtures">Golden pages</a><a href="${base}index.html#hosts">Host gallery</a></nav>${searchBox(base)}</header>
  <main>${body}</main>
  <footer><a href="${base}manual.html">The whole manual on one page</a>, to read offline or print</footer>
</body>
</html>\n`;
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function safeOutput(output) {
  const resolved = resolveOutputPath(output);
  if (resolved === path.parse(resolved).root || isWithin(resolved, root)) throw new Error(`refusing output that contains the repository: ${resolved}`);
  if (isWithin(root, resolved) && resolved !== defaultOutput) throw new Error(`repository output must be ${defaultOutput}`);
  return resolved;
}

function filesIn(directory, relative = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(directory, relative), { withFileTypes: true })) {
    const name = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`refusing symlink in generated output: ${name}`);
    if (entry.isDirectory()) files.push(...filesIn(directory, name));
    else if (entry.isFile()) files.push(name.split(path.sep).join('/'));
    else throw new Error(`refusing special file in generated output: ${name}`);
  }
  return files.sort();
}

function writeMarker(directory) {
  const files = Object.fromEntries(filesIn(directory).map((file) => [file, sha256(path.join(directory, file))]));
  fs.writeFileSync(path.join(directory, markerName), `${JSON.stringify({ schema: 1, generator: 'scripts/generate-docs-site.mjs', files }, null, 2)}\n`);
}

function verifyOwnedOutput(out) {
  if (!fs.existsSync(out)) return;
  const stat = fs.lstatSync(out);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`output exists but is not a real directory: ${out}`);
  if (fs.readdirSync(out).length === 0) return;
  const markerFile = path.join(out, markerName);
  if (!fs.existsSync(markerFile) || fs.lstatSync(markerFile).isSymbolicLink()) throw new Error(`refusing nonempty output without an ownership marker: ${out}`);
  let marker;
  try {
    marker = JSON.parse(fs.readFileSync(markerFile, 'utf8'));
  } catch (error) {
    throw new Error(`invalid ownership marker in ${out}: ${error.message}`);
  }
  if (marker.schema !== 1 || marker.generator !== 'scripts/generate-docs-site.mjs' || !marker.files || Array.isArray(marker.files)) throw new Error(`invalid ownership marker in ${out}`);
  const actual = filesIn(out).filter((file) => file !== markerName);
  const expected = Object.keys(marker.files).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`generated output has unowned or missing files: ${out}`);
  for (const file of expected) {
    if (sha256(path.join(out, file)) !== marker.files[file]) throw new Error(`generated output was modified: ${file}`);
  }
}

function installGeneratedOutput(staging, out) {
  rejectSymlinkPath(out);
  verifyOwnedOutput(out);
  if (!fs.existsSync(out)) {
    fs.renameSync(staging, out);
    return;
  }
  const backup = `${out}.previous-${process.pid}`;
  if (fs.existsSync(backup)) throw new Error(`refusing existing backup path ${backup}`);
  fs.renameSync(out, backup);
  try {
    fs.renameSync(staging, out);
  } catch (error) {
    fs.renameSync(backup, out);
    throw error;
  }
  fs.rmSync(backup, { recursive: true, force: true });
}

function localReferences(html) {
  const references = new Set();
  for (const pattern of [/(?:href|src)="(\/[^"]+)"/g, /url\((?:["']?)(\/[^)"']+)/g]) {
    for (const match of html.matchAll(pattern)) references.add(match[1]);
  }
  return [...references].sort();
}

// A character reference as a browser reads it: named (the whole HTML table, through markdown-it's helper),
// decimal (&#123;) or hex (&#x1F;), the numeric ones with or without their ';'. That helper also drops a backslash
// before punctuation, which HTML does not, so each backslash is doubled first. A named reference with no ';'
// (&amp, &copy) is left as written: reading those as a browser does needs entities' decodeHTMLAttribute, which
// is only here as markdown-it's own dependency.
const markdownUtils = new MarkdownIt().utils;
export const unescapeHtml = (value) => markdownUtils.unescapeAll(value
  .replaceAll('\\', '\\\\')
  .replace(/&#(?:([xX][\da-fA-F]+)(?![\da-fA-F;])|(\d+)(?![\d;]))/g, (_, hex, dec) => `&#${hex ?? dec};`));

// Elements whose content is text, not markup, up to their own end tag. plaintext has no end tag.
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);

// Every attribute of every start tag as a browser reads it, in one pass through the page in document order:
// a comment (<!-- … -->, or <!--> and <!--->), a <!…> or <?…> declaration, an end tag and the text inside
// script, style, textarea, title and their kind are not markup, so none of their attributes are read; a start tag's
// name and attributes are read in any case, values in double, single or no quotes, with or without space around
// '=', the first of a repeated name kept, character references decoded. A tag left open at the end of the page is
// not a tag. (Script's own escape states, <!--<script> inside a script, are not followed.)
export function htmlAttributes(html) {
  const attributes = [];
  const lower = html.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const space = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
  // Reads the attributes of a tag from `at`; returns them and where the tag ends (past '>'), or null at the end.
  const readTag = (at) => {
    const found = [];
    let i = at;
    while (i < html.length) {
      const c = html[i];
      if (c === '>') return { found, end: i + 1 };
      if (space(c) || c === '/') { i += 1; continue; }
      let name = c;
      i += 1;
      while (i < html.length && !space(html[i]) && html[i] !== '/' && html[i] !== '>' && html[i] !== '=') name += html[i++];
      while (i < html.length && space(html[i])) i += 1;
      let value = '';
      if (html[i] === '=') {
        i += 1;
        while (i < html.length && space(html[i])) i += 1;
        const quote = html[i];
        if (quote === '"' || quote === "'") {
          const close = html.indexOf(quote, i + 1);
          if (close < 0) return null;
          value = html.slice(i + 1, close);
          i = close + 1;
        } else {
          const start = i;
          while (i < html.length && !space(html[i]) && html[i] !== '>') i += 1;
          value = html.slice(start, i);
        }
      }
      found.push({ name: name.toLowerCase(), value });
    }
    return null;
  };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const next = html[lt + 1] ?? '';
    if (html.startsWith('<!--', lt)) {
      if (html.startsWith('>', lt + 4)) { i = lt + 5; continue; }
      if (html.startsWith('->', lt + 4)) { i = lt + 6; continue; }
      const close = html.indexOf('-->', lt + 4);
      if (close < 0) break;
      i = close + 3;
      continue;
    }
    if (next === '!' || next === '?') {
      const close = html.indexOf('>', lt + 2);
      if (close < 0) break;
      i = close + 1;
      continue;
    }
    if (next === '/' && /[a-z]/i.test(html[lt + 2] ?? '')) {
      const tag = readTag(lt + 2);
      if (!tag) break;
      i = tag.end;
      continue;
    }
    if (!/[a-z]/i.test(next)) { i = lt + 1; continue; }
    let nameEnd = lt + 1;
    while (nameEnd < html.length && !space(html[nameEnd]) && html[nameEnd] !== '/' && html[nameEnd] !== '>') nameEnd += 1;
    const name = lower.slice(lt + 1, nameEnd);
    const tag = readTag(nameEnd);
    if (!tag) break;
    const seen = new Set();
    for (const attribute of tag.found) {
      if (seen.has(attribute.name)) continue;
      seen.add(attribute.name);
      attributes.push({ name: attribute.name, value: unescapeHtml(attribute.value) });
    }
    i = tag.end;
    if (name === 'plaintext') break;
    if (RAW_TEXT.has(name)) {
      const end = new RegExp(`</${name}[\\s/>]`, 'g');
      end.lastIndex = i;
      const match = end.exec(lower);
      if (!match) break;
      i = match.index;
    }
  }
  return attributes;
}
const valuesOf = (html, names) => htmlAttributes(html).filter((attribute) => names.includes(attribute.name)).map((attribute) => attribute.value);

const decodeLink = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

// Where a block page puts its golden; the manual keeps it when it copies the page in.
const GOLDEN_OPEN = '<div class="golden bp-paper-surface bp-paper-article">';

// The markup each page copies from the synced goldens, whose links point at Barkpark-local assets and headings the
// site does not hold (the build manifest lists them): a fixture page whole, a block page's golden as it is, and
// manual.html's copy of it as the manual rewrites it. Only that markup is let off; a link the page itself writes
// around it, even one with the same value, is checked like any other. Each region is the one place the golden was
// put: { at, markup }, the markup right after `at` (the start of the page for a fixture, GOLDEN_OPEN for a block).
export function goldenRegions(site) {
  const regions = new Map();
  for (const [id] of variants) regions.set(`fixtures/${id}.html`, [{ at: '', markup: fs.readFileSync(path.join(root, 'goldens', 'pages', `${id}.html`), 'utf8') }]);
  const blockFiles = fs.existsSync(path.join(site, 'blocks')) ? fs.readdirSync(path.join(site, 'blocks')).filter((file) => file.endsWith('.html')).map((file) => `blocks/${file}`) : [];
  const parts = new Set([...MANUAL_PAGES, ...blockFiles]);
  const manual = [];
  const folder = path.join(root, 'goldens', 'blocks');
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.golden.json')).sort()) {
    const golden = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')).expectedHtml ?? '';
    if (!golden) continue;
    const file = `blocks/${name.replace(/\.golden\.json$/, '.html')}`;
    regions.set(file, [{ at: GOLDEN_OPEN, markup: golden }]);
    manual.push({ at: GOLDEN_OPEN, markup: manualPart(file, `<main>${golden}</main>`, parts) });
  }
  regions.set('manual.html', manual);
  return regions;
}

// The page with one copied golden taken out: only its first place, so a copy the page writes itself is still read.
// A fixture's golden is the page from its first byte. A region not found leaves the page whole, every link checked.
export function withoutRegion(html, { at, markup }) {
  const start = at === '' ? (html.startsWith(markup) ? 0 : -1) : html.indexOf(at + markup);
  if (start < 0) return html;
  const from = start + at.length;
  return html.slice(0, from) + html.slice(from + markup.length);
}

// A fragment the playground reads as state (playground.html#example=…, a share link), not an anchor. Only there.
const playgroundState = (resolved, fragment) => resolved === 'playground.html' && /^[a-z][\w-]*=/i.test(fragment);

// Every local href and src on every page must reach a file in the site, and a #fragment an id or name on the
// target page. `regions` maps a page to the copied golden markup on it (goldenRegions), whose links are not checked.
export function siteLinkProblems(site, regions = new Map()) {
  const pages = fs.readdirSync(site, { recursive: true }).map(String).filter((file) => file.endsWith('.html')).map((file) => file.split(path.sep).join('/')).sort();
  const anchors = new Map();
  const anchorsOf = (file) => {
    if (!anchors.has(file)) anchors.set(file, new Set(valuesOf(fs.readFileSync(path.join(site, file), 'utf8'), ['id', 'name'])));
    return anchors.get(file);
  };
  const problems = [];
  for (const file of pages) {
    let html = fs.readFileSync(path.join(site, file), 'utf8');
    for (const region of regions.get(file) ?? []) html = withoutRegion(html, region);
    for (const link of new Set(valuesOf(html, ['href', 'src']))) {
      if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(link)) continue;
      const hashAt = link.indexOf('#');
      const target = (hashAt < 0 ? link : link.slice(0, hashAt)).replace(/[?].*$/, '');
      const fragment = hashAt < 0 ? '' : decodeLink(link.slice(hashAt + 1));
      let resolved = target === '' ? file : path.posix.normalize(target.startsWith('/') ? decodeLink(target).slice(1) : path.posix.join(path.posix.dirname(file), decodeLink(target)));
      const onDisk = path.join(site, resolved);
      if (resolved.startsWith('..') || !fs.existsSync(onDisk)) {
        problems.push(`${file} links ${link}: no such file`);
        continue;
      }
      if (fs.statSync(onDisk).isDirectory()) {
        resolved = path.posix.join(resolved, 'index.html');
        if (!fs.existsSync(path.join(site, resolved))) {
          problems.push(`${file} links ${link}: a folder with no index.html`);
          continue;
        }
      }
      if (fragment && !playgroundState(resolved, fragment) && resolved.endsWith('.html') && !anchorsOf(resolved).has(fragment)) problems.push(`${file} links ${link}: no id or name ${JSON.stringify(fragment)}`);
    }
  }
  return problems;
}

// One schema node in a few words. The schema is the source; nothing here is written by hand per type.
export function describeType(node) {
  if (node.$ref === '#') return 'block';
  if (node.$ref) return node.$ref.split('/').pop();
  if ('const' in node) return JSON.stringify(node.const);
  if (node.enum) return node.enum.map((value) => JSON.stringify(value)).join(' | ');
  if (node.anyOf) return [...new Set(node.anyOf.map(describeType))].join(' or ');
  const type = [].concat(node.type ?? 'any').join(' or ');
  if (type === 'array') return node.items ? `array of ${describeType(node.items)}` : 'array';
  if (node.properties) return `object with ${Object.keys(node.properties).sort().join(', ')}`;
  const range = ['minimum' in node ? `from ${node.minimum}` : '', 'maximum' in node ? `to ${node.maximum}` : ''].filter(Boolean).join(' ');
  return range ? `${type} ${range}` : type;
}

function reportsInOrder() {
  const directory = path.join(root, 'conformance');
  const reports = fs.readdirSync(directory).filter((file) => file.endsWith('.json')).sort().map((file) => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8')));
  const rank = (report) => (report.reference ? 0 : report.compare === 'dom' ? 1 : 2);
  return reports.sort((a, b) => rank(a) - rank(b) || a.renderer.localeCompare(b.renderer, 'en'));
}

// The playground's menu holds one example per golden, `block-<type>` (playground/examples.mjs).
export const tryItTarget = (type) => `playground.html#example=block-${encodeURIComponent(type)}`;

// A golden's input as one @portable-doc/text writer gives it; a writer that throws or gives '' says so.
function textPart(heading, write, input) {
  let text = '';
  try {
    text = write([input]);
  } catch {
    text = '';
  }
  const shown = typeof text === 'string' && text !== '' ? `<pre class="source"><code>${escapeHtml(text)}</code></pre>` : '<p>Writes nothing for this block.</p>';
  return `<h2>${heading}</h2>${shown}`;
}

// Previous and Next links to the neighbouring types in the index's order; the first and last pages have one.
function neighbourLinks(previous, next) {
  const link = (rel, label, type) => (type ? `<a rel="${rel}" href="${escapeHtml(type)}.html">${label}: <code>${escapeHtml(type)}</code></a>` : '');
  return `<nav class="neighbours" aria-label="Block types">${[link('prev', 'Previous', previous), link('next', 'Next', next)].filter(Boolean).join(' · ')}</nav>`;
}

// The field names a block page's Fields table lists, in its order; the index's finder matches them too.
const fieldNames = (definition) => Object.keys(definition.properties ?? {}).filter((name) => name !== 'type').sort((a, b) => a.localeCompare(b, 'en'));

function blockPage(type, definition, spellings, golden, reports, stamp, { previous = null, next = null } = {}) {
  const required = new Set(definition.required ?? []);
  const fields = fieldNames(definition).map((name) => [name, definition.properties[name]]);
  if (fields.length === 0) throw new Error(`${type}: the schema names no fields`);
  const fieldRows = fields.map(([name, node]) => `<tr><td><code>${escapeHtml(name)}</code></td><td>${escapeHtml(describeType(node))}</td><td>${required.has(name) ? 'yes' : 'no'}</td></tr>`).join('');
  const spellingList = spellings.length === 0 ? '' : `<h2>Other spellings</h2><ul>${spellings.map(([name, alias]) => `<li><code>${escapeHtml(name)}</code>${alias['x-set'] && Object.keys(alias['x-set']).length ? ` sets <code>${escapeHtml(JSON.stringify(alias['x-set']))}</code>` : ''}</li>`).join('')}</ul>`;
  const goldenPart = golden
    ? `<h2>Reader output</h2><p>The Elixir reader's frozen output for the input below, drawn here with the pack's CSS.</p>${GOLDEN_OPEN}${golden.expectedHtml}</div><h2>Input</h2><pre class="source"><code>${escapeHtml(JSON.stringify(golden.input, null, 2))}</code></pre><h2>HTML</h2><pre class="source"><code>${escapeHtml(golden.expectedHtml)}</code></pre>${textPart('Markdown', toMarkdown, golden.input)}${textPart('Plain text', toPlainText, golden.input)}`
    : '<h2>Reader output</h2><p>The pack holds no golden for this type.</p>';
  const resultRows = reports.map((report) => {
    const row = report.rows.find((candidate) => candidate.type === type);
    const status = golden ? (row ? `${row.status}${row.via ? ` (${row.via})` : ''}` : 'no row') : 'no golden';
    return `<tr><td>${escapeHtml(report.renderer)}${report.reference ? ' (reference)' : ''}</td><td>${escapeHtml(report.compare)}</td><td>${escapeHtml(status)}</td></tr>`;
  }).join('');
  const tryIt = golden ? `<p><a class="try-it" href="../${escapeHtml(tryItTarget(type))}">Try it in the playground</a></p>` : '';
  const neighbours = neighbourLinks(previous, next);
  const body = `<h1>${escapeHtml(type)}</h1>${neighbours}${tryIt}<p class="stamp">Tier <code>${escapeHtml(definition['x-tier'] ?? 'none')}</code> · pack stamp <code>${stamp}</code></p>${goldenPart}<h2>Fields</h2><table class="fields"><thead><tr><th>Field</th><th>Takes</th><th>Required</th></tr></thead><tbody>${fieldRows}</tbody></table>${oldNamesFor(type)}${examplePart(type)}${spellingList}<h2>Renderers</h2><p>Each renderer's result on this golden, from <code>conformance/</code>.</p><table class="fields"><thead><tr><th>Renderer</th><th>Compared by</th><th>Result</th></tr></thead><tbody>${resultRows}</tbody></table>${golden ? blockFormats(golden.input) : ''}${neighbours}`;
  return page(type, stamp, body, { base: '../', htmlAttrs: ' data-theme="light"', head: `<link rel="stylesheet" href="../css/paper-surface.css"><link rel="stylesheet" href="../css/code-tokens.css">${golden ? blockFormatsCss : ''}` });
}

// One cell per type and renderer: the report's status; a type with a golden but no row is missing, one with no golden unchecked.
const statuses = ['pass', 'fail', 'missing', 'unchecked'];
const conformanceStatus = (report, entry) => (entry.golden ? report.rows.find((row) => row.type === entry.type)?.status ?? 'missing' : 'unchecked');
const conformanceCss = `<style>
  .conf { border-collapse: collapse; font-size: .9rem; } .conf th, .conf td { padding: 4px 10px; border: 1px solid #d5e0dd; text-align: left; white-space: nowrap; }
  .conf td a { color: inherit; display: block; text-decoration: none; } .conf td a:hover { text-decoration: underline; } .conf-wrap { overflow: auto; }
  .s-pass { background: #d7f0e6; color: #0b5a45; } .s-fail { background: #fbe0dd; color: #8a1f14; font-weight: 700; }
  .s-missing { background: #fdf0cf; color: #6b4a00; font-weight: 700; } .s-unchecked { background: #e9eeed; color: #40524d; }
  @media (prefers-color-scheme: dark) { .conf th, .conf td { border-color: #38534c; } .s-pass { background: #133b30; color: #a6ecd3; } .s-fail { background: #4a1b17; color: #ffc2ba; } .s-missing { background: #43350f; color: #f7dc92; } .s-unchecked { background: #24302d; color: #c3d2ce; } }
</style>`;

function conformancePage(pages, reports, stamp) {
  const cell = (status, content) => `<td class="s-${status}" data-status="${status}">${content}</td>`;
  const counts = reports.map((report) => {
    const tally = Object.fromEntries(statuses.map((status) => [status, 0]));
    for (const entry of pages) tally[conformanceStatus(report, entry)] += 1;
    return `<tr data-renderer="${escapeHtml(report.renderer)}"><th scope="row">${escapeHtml(report.renderer)}${report.reference ? ' (reference)' : ''}</th><td>${escapeHtml(report.compare)}</td>${statuses.map((status) => cell(status, `${tally[status]} ${status}`)).join('')}</tr>`;
  }).join('');
  const head = reports.map((report) => `<th scope="col" data-renderer="${escapeHtml(report.renderer)}">${escapeHtml(report.renderer)}${report.reference ? ' (reference)' : ''}</th>`).join('');
  const rows = pages.map((entry) => {
    const href = `blocks/${escapeHtml(entry.type)}.html`;
    const cells = reports.map((report) => {
      const status = conformanceStatus(report, entry);
      return cell(status, `<a href="${href}">${status}</a>`);
    }).join('');
    return `<tr data-type="${escapeHtml(entry.type)}"><th scope="row"><a href="${href}">${escapeHtml(entry.type)}</a></th>${cells}</tr>`;
  }).join('');
  const body = `<h1>Conformance</h1><p class="lede">Every block type against every renderer, from <code>conformance/</code>. Each cell links to the type's page.</p><p class="stamp">Pack stamp <code>${stamp}</code></p><h2>Per renderer</h2><div class="conf-wrap"><table class="conf conf-counts"><thead><tr><th scope="col">Renderer</th><th scope="col">Compared by</th>${statuses.map((status) => `<th scope="col">${status}</th>`).join('')}</tr></thead><tbody>${counts}</tbody></table></div><h2>By block type</h2><div class="conf-wrap"><table class="conf conf-grid"><thead><tr><th scope="col">Type</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  return page('Conformance', stamp, body, { head: conformanceCss });
}

const spellingsOf = (aliases, type) => Object.entries(aliases).filter(([, alias]) => alias['x-alias-of'] === type).sort(([a], [b]) => a.localeCompare(b, 'en'));

// The finder's pure match: a type whose name or other spelling holds the letters comes first with no field;
// then a type with a field name holding them, with that field. Case-insensitive; an empty query keeps every type.
export function filterBlocks(items, query) {
  const letters = String(query).trim().toLowerCase();
  const byName = [];
  const byField = [];
  items.forEach((item, index) => {
    if (item.names.some((name) => name.toLowerCase().includes(letters))) byName.push({ index, field: null });
    else {
      const field = item.fields.find((name) => name.toLowerCase().includes(letters));
      if (field !== undefined) byField.push({ index, field });
    }
  });
  return [...byName, ...byField];
}

// The index's Find a block type box: it shows once this runs, so with scripts off the full list stands as before.
// A type stays when its name, other spelling or field name holds the letters typed; a field match says which field
// and sorts after the name matches in its tier; a tier left empty hides its heading.
const findScript = `<script>(() => {
  const filterBlocks = ${filterBlocks};
  const box = document.getElementById('find-block');
  const list = document.getElementById('block-list');
  const items = [...list.querySelectorAll('li[data-names]')];
  const entries = items.map((item) => ({ names: item.dataset.names.split(' '), fields: (item.dataset.fields || '').split(' ').filter(Boolean) }));
  const count = document.getElementById('find-count');
  const none = document.getElementById('find-none');
  const run = () => {
    const query = box.value.trim();
    const kept = filterBlocks(entries, query);
    const rank = new Map(kept.map((match, order) => [match.index, { order, field: match.field }]));
    items.forEach((item, index) => {
      const match = rank.get(index);
      item.hidden = !match;
      const label = item.querySelector('.field');
      label.hidden = !match || match.field === null;
      label.textContent = match && match.field !== null ? \`field: \${match.field}\` : '';
    });
    for (const names of list.querySelectorAll('ul.names')) {
      const order = (item) => rank.get(items.indexOf(item))?.order ?? items.length + items.indexOf(item);
      [...names.children].sort((a, b) => order(a) - order(b)).forEach((item) => names.appendChild(item));
      const empty = [...names.children].every((item) => item.hidden);
      names.hidden = empty;
      names.previousElementSibling.hidden = empty;
    }
    count.textContent = query ? \`\${kept.length} of \${items.length} match\` : \`\${items.length} types\`;
    none.hidden = kept.length > 0;
  };
  box.addEventListener('input', run);
  box.closest('.find').hidden = false;
  run();
})();</script>`;

function writeBlockPages(staging, stamp) {
  const { blocks, aliases } = readBlockSchema(path.join(root, 'spec')).definitions;
  const types = Object.keys(blocks).sort();
  if (types.length === 0) throw new Error('spec/blocks.schema.json: no block types');
  for (const type of types) if (!safeId.test(type)) throw new Error(`spec/blocks.schema.json: invalid block type ${JSON.stringify(type)}`);
  const reports = reportsInOrder();
  // The index lists the types by tier, then name; the pages' Previous and Next walk that same order.
  const tierOf = (type) => blocks[type]['x-tier'] ?? 'none';
  const tiers = [...new Set(types.map(tierOf))].sort();
  const indexOrder = tiers.flatMap((tier) => types.filter((type) => tierOf(type) === tier));
  fs.mkdirSync(path.join(staging, 'blocks'));
  fs.mkdirSync(path.join(staging, 'css'));
  const css = ['paper-surface.css', 'code-tokens.css'].map((name) => {
    const sourceFile = path.join(root, 'goldens', 'css', name);
    fs.copyFileSync(sourceFile, path.join(staging, 'css', name));
    return { file: `css/${name}`, sha256: sha256(sourceFile), unresolvedLocalReferences: localReferences(fs.readFileSync(sourceFile, 'utf8')) };
  });
  const pages = types.map((type) => {
    const goldenFile = path.join(root, 'goldens', 'blocks', `${type}.golden.json`);
    const golden = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, 'utf8')) : null;
    const spellings = spellingsOf(aliases, type);
    fs.writeFileSync(path.join(staging, 'blocks', `${type}.html`), blockPage(type, blocks[type], spellings, golden, reports, stamp, { previous: indexOrder[indexOrder.indexOf(type) - 1] ?? null, next: indexOrder[indexOrder.indexOf(type) + 1] ?? null }));
    return { type, tier: blocks[type]['x-tier'] ?? null, golden: golden ? sha256(goldenFile) : null, playground: golden ? tryItTarget(type) : null, unresolvedLocalReferences: golden ? localReferences(golden.expectedHtml) : [] };
  });
  const cards = tiers.map((tier) => {
    const inTier = pages.filter((entry) => (entry.tier ?? 'none') === tier);
    return `<h3>${escapeHtml(tier)} (${inTier.length})</h3><ul class="names">${inTier.map((entry) => `<li data-names="${escapeHtml([entry.type, ...spellingsOf(aliases, entry.type).map(([name]) => name)].join(' '))}" data-fields="${escapeHtml(fieldNames(blocks[entry.type]).join(' '))}"><a href="blocks/${entry.type}.html">${escapeHtml(entry.type)}</a> <span class="field" hidden></span></li>`).join('')}</ul>`;
  }).join('');
  const finder = `<div class="find" hidden><label for="find-block">Find a block type</label> <input id="find-block" type="search" autocomplete="off" spellcheck="false"> <span id="find-count" role="status"></span></div><p id="find-none" hidden>No block type or other spelling holds those letters.</p>`;
  fs.writeFileSync(path.join(staging, 'conformance.html'), conformancePage(pages, reports, stamp));
  return { pages, css, section: `<h2 id="blocks">Block types</h2><p>${pages.length} types, one page each, from <code>spec/blocks.schema.json</code>, the goldens and the conformance reports.</p><p><a href="conformance.html">Conformance of every renderer</a>: all types and renderers in one table.</p>${finder}<div id="block-list">${cards}</div>${findScript}` };
}

// Every listing is sorted and every collation names its locale ('en'), so the bytes do not hang on the disk's
// order, the time zone or the locale (scripts/docs-site-deterministic.test.mjs). `bundle: false` leaves the
// playground's esbuild bundle out (a stub playground.js), for that test's speed. The build refuses a page whose
// local link or #anchor the site does not have (siteLinkProblems); `beforeCheck(staging)` lets a test change the
// pages just before that check (scripts/docs-site-links.test.mjs).
export function generateDocsSite(output = defaultOutput, { bundle = true, beforeCheck } = {}) {
  const out = safeOutput(output);
  const stamp = sha256(path.join(root, 'goldens', 'stamp.json'));
  const source = JSON.parse(fs.readFileSync(path.join(root, 'SOURCE.json'), 'utf8'));
  const commit = siteCommit();
  const hostManifestFile = path.join(root, 'docs', 'images', 'hosts', 'manifest.json');
  const hosts = JSON.parse(fs.readFileSync(hostManifestFile, 'utf8')).hosts;
  if (!Array.isArray(hosts) || hosts.length === 0) throw new Error('docs/images/hosts/manifest.json: no hosts');
  for (const host of hosts) {
    if (typeof host?.id !== 'string' || !safeId.test(host.id)) throw new Error(`docs/images/hosts/manifest.json: invalid host ID ${JSON.stringify(host?.id)}`);
    for (const variant of ['desktop-light', 'desktop-dark']) {
      const sourceFile = path.join(root, 'docs', 'images', 'hosts', `${host.id}--${variant}.png`);
      if (!fs.existsSync(sourceFile)) throw new Error(`${host.id}: missing ${path.basename(sourceFile)}`);
    }
  }

  let blockCount = 0;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(out), '.portable-doc-docs-site-'));
  try {
    fs.mkdirSync(path.join(staging, 'fixtures'));
    fs.mkdirSync(path.join(staging, 'hosts'));

    const fixtureFiles = [];
    for (const [id] of variants) {
      const sourceFile = path.join(root, 'goldens', 'pages', `${id}.html`);
      const outputFile = path.join(staging, 'fixtures', `${id}.html`);
      const html = fs.readFileSync(sourceFile, 'utf8');
      fs.copyFileSync(sourceFile, outputFile);
      fixtureFiles.push({ file: `fixtures/${id}.html`, sha256: sha256(sourceFile), unresolvedLocalReferences: localReferences(html) });
    }
    const hostCards = hosts.map((host) => {
      const shots = ['desktop-light', 'desktop-dark'].map((variant) => {
        const name = `${host.id}--${variant}.png`;
        const sourceFile = path.join(root, 'docs', 'images', 'hosts', name);
        fs.copyFileSync(sourceFile, path.join(staging, 'hosts', name));
        return `<a href="hosts/${name}"><img src="hosts/${name}" alt="${escapeHtml(host.title)} in ${variant.replace('-', ' ')}"></a>`;
      }).join('');
      return `<article class="card"><h3>${escapeHtml(host.title)}</h3><p>Manifest state: ${escapeHtml(host.state)}</p><p class="stamp"><code>${escapeHtml(host.source)}</code></p><div class="shots">${shots}</div></article>`;
    }).join('');
    const fixtureCards = variants.map(([id, label]) => `<article class="card"><h3>${escapeHtml(label)}</h3><p>Exact synced HTML snapshot. Barkpark-local assets are inventoried in the build manifest.</p><a href="fixtures/${id}.html" download>Download HTML snapshot</a></article>`).join('\n');
    const blockPages = writeBlockPages(staging, stamp);
    const playground = writePlayground(staging, { page, stamp, bundle });
    const indexBody = `<h1>PortableDoc reference</h1><p class="lede">Browse the canonical format, exact golden HTML snapshots, and recorded synthetic host fixture captures from the existing manifest.</p><p class="lede"><a href="playground.html">Try the format in the playground</a>: edit a doc as JSON, see it render and get checked as you type.</p><p class="lede"><a href="recipes.html">Recipes</a>: start from a task, such as gating a pull request on new problems or moving a Notion export into docs, and see each command with what it prints.</p><p class="lede"><a href="manual.html">The whole manual on one page</a>: the spec, command line, MCP server, lint rules, formats and recipes in order under one contents list, to read offline or print to PDF.</p><p class="stamp">Built from commit ${commit ? `<a href="https://github.com/FRIKKern/portable-doc/commit/${commit}"><code>${commit}</code></a>` : 'unknown'}<br>Pack stamp <code>${stamp}</code><br>Synced from Barkpark <code>${escapeHtml(source.commit)}</code><br><a href="build-manifest.json">Build manifest and unresolved fixture references</a></p>${blockPages.section}<h2 id="fixtures">Golden HTML snapshots</h2><section class="grid">${fixtureCards}</section><h2 id="hosts">Recorded host fixtures</h2><section class="grid">${hostCards}</section>`;
    fs.writeFileSync(path.join(staging, 'index.html'), page('Docs', stamp, indexBody));
    const spec = renderSpec(fs.readFileSync(path.join(root, 'SPEC.md'), 'utf8'));
    fs.writeFileSync(path.join(staging, 'spec.html'), page('Specification', stamp, `<h1>PortableDoc specification</h1><p class="stamp">Pack stamp <code>${stamp}</code></p><article class="spec">${spec}</article>`));
    const readmes = [['cli', 'Command line', 'packages/cli'], ['mcp', 'MCP server', 'packages/mcp']].map(([name, title, folder]) => {
      const file = `${folder}/README.md`;
      const rendered = renderSpec(fs.readFileSync(path.join(root, file), 'utf8'), folder);
      const html = name === 'cli' ? insertRuns(rendered, cliRuns()) : rendered;
      fs.writeFileSync(path.join(staging, `${name}.html`), page(title, stamp, `<h1>${escapeHtml(title)}</h1>${name === 'cli' ? '<p class="lede"><a href="formats.html">Formats</a>: every format render writes and import reads, with a sample of each.</p><p class="lede">Under each command, its first example as it ran when this site was built, in a small sample folder, with what it printed.</p>' : ''}<article class="spec">${html}</article>${name === 'mcp' ? mcpExamples() : ''}`));
      return { page: `${name}.html`, file, sha256: sha256(path.join(root, file)) };
    });
    const codesFile = path.join(root, 'packages', 'validate', 'CODES.md');
    fs.writeFileSync(path.join(staging, 'codes.html'), page('Reason codes', stamp, codesBody(fs.readFileSync(codesFile, 'utf8'), CODES, brokenFixtures())));
    const buildManifest = {
      schema: 1,
      packStamp: stamp,
      // docs-site-due.mjs reads this back from the published site to see what changed since.
      site: { repo: 'FRIKKern/portable-doc', commit },
      source: { repo: source.repo, path: source.path, commit: source.commit },
      fixtures: fixtureFiles,
      css: blockPages.css,
      blocks: blockPages.pages,
      playground,
      spec: { file: 'SPEC.md', sha256: sha256(path.join(root, 'SPEC.md')) },
      readmes,
      codes: { file: 'packages/validate/CODES.md', sha256: sha256(codesFile), codes: [...CODES] },
      hostManifest: { file: 'docs/images/hosts/manifest.json', sha256: sha256(hostManifestFile) },
      hosts: hosts.map(({ id, title, state, source: hostSource }) => ({ id, title, state, source: hostSource })),
      llms: writeLlms(staging, blockPages.pages),
      oldNames: writeOldNames(staging, page, stamp),
      starters: writeStarters(staging, page, stamp),
      examples: writeExamples(staging, page, stamp),
      lintRules: writeLintRules(staging, page, stamp),
      writingStyle: writeWritingStyle(staging, page, stamp, renderSpec),
      formats: writeFormats(staging, page, stamp),
      recipes: writeRecipes(staging, page, stamp),
    };
    fs.writeFileSync(path.join(staging, 'build-manifest.json'), `${JSON.stringify(buildManifest, null, 2)}\n`);
    // From the pages written above, so it never drifts from them; block types in the index's order (tier, then name).
    const tiers = [...new Set(blockPages.pages.map((entry) => entry.tier ?? 'none'))].sort();
    writeManual(staging, page, stamp, tiers.flatMap((tier) => blockPages.pages.filter((entry) => (entry.tier ?? 'none') === tier).map((entry) => entry.type)));
    // Last, from one list: every page written above (sitePages), so a new page is searchable with no edit
    // here. Each page's title, headings and all its prose are indexed in full; its code listings at low weight,
    // as their distinct words only (docs-search.mjs CODE_CHARS), which keeps search.json under its budget.
    writeSearchIndex(staging, sitePages(staging));
    blockCount = blockPages.pages.length;
    // GitHub Pages serves the folder as it is, with no Jekyll pass (docs-site.yml deploys it after a green check on main).
    fs.writeFileSync(path.join(staging, '.nojekyll'), '');
    beforeCheck?.(staging);
    const broken = siteLinkProblems(staging, goldenRegions(staging));
    if (broken.length) throw new Error(`${broken.length} broken local link${broken.length === 1 ? '' : 's'}: ${broken.join('; ')}`);
    writeMarker(staging);
    installGeneratedOutput(staging, out);
  } finally {
    if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true, force: true });
  }
  console.log(`wrote ${isWithin(root, out) ? path.relative(root, out) : out}: ${blockCount} block pages, ${variants.length} golden pages, ${hosts.length} hosts, pack ${stamp.slice(0, 12)}`);
  return { out, stamp, hosts: hosts.length, fixtures: variants.length, blocks: blockCount };
}

export function main(argv = process.argv.slice(2)) {
  try {
    const { values, tokens } = parseArgs({ args: argv, options: { out: { type: 'string' }, help: { type: 'boolean', short: 'h' } }, strict: true, allowPositionals: false, tokens: true });
    if (tokens.filter((token) => token.kind === 'option' && token.name === 'out').length > 1) throw new Error('--out given more than once');
    if (values.help) {
      console.log('usage: docs:site [--out <dir>]  (default dist/docs-site)');
      return 0;
    }
    if (values.out === '') throw new Error('--out needs a directory');
    generateDocsSite(values.out);
    return 0;
  } catch (error) {
    console.error(`docs:site: ${String(error?.message ?? error).split('\n')[0]}`);
    return 1;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
