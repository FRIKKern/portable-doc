// The docs site's Examples page: one card per examples/<name> folder, with the first paragraph of
// its README (or its package.json description when it has no README), the command that runs it from a
// clone of the repo (the examples use the repo's own packages, so a copied-out folder cannot install) and
// a link to the folder on GitHub, so a reader finds the setup closest to theirs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const examplesDir = fileURLToPath(new URL('../../examples/', import.meta.url));
const folderUrl = 'https://github.com/FRIKKern/portable-doc/tree/main/examples/';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

/** The README's first paragraph as one line: past headings and comments, up to a blank line or fence. */
export function firstParagraph(markdown) {
  const lines = [];
  for (const line of markdown.split(/\r?\n/)) {
    const text = line.trim();
    if (!lines.length && (!text || text.startsWith('#') || text.startsWith('<!--'))) continue;
    if (!text || text.startsWith('```')) break;
    lines.push(text);
  }
  return lines.join(' ').replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\([^)]*\)/g, '$1');
}

/** The command that runs it: npm start, else npm test, else its first script; '' without one. */
export function runCommand(scripts = {}) {
  if (scripts.start) return 'npm start';
  if (scripts.test) return 'npm test';
  const [first] = Object.keys(scripts);
  return first ? `npm run ${first}` : '';
}

/** Each examples/<name> folder, by name: { name, about, command }. */
export function readExamples(dir = examplesDir) {
  return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().map((name) => {
    const read = (file) => (fs.existsSync(path.join(dir, name, file)) ? fs.readFileSync(path.join(dir, name, file), 'utf8') : null);
    const readme = read('README.md');
    const pkg = read('package.json');
    const meta = pkg ? JSON.parse(pkg) : {};
    return { name, about: (readme && firstParagraph(readme)) || meta.description || '', command: runCommand(meta.scripts) };
  });
}

/** The page body: one card per entry, every value escaped; `code` spans in the about line stay code. */
export function examplesBody(entries) {
  const cards = entries.map(({ name, about, command }) => {
    const text = about ? `<p>${escapeHtml(about).replace(/`([^`]+)`/g, '<code>$1</code>')}</p>` : '';
    const run = command
      ? `<p>From a clone of the repo, after <code>npm ci</code> at its root:</p><pre class="source"><code>cd examples/${escapeHtml(name)} &amp;&amp; ${escapeHtml(command)}</code></pre>`
      : '<p>From a clone of the repo, after <code>npm ci</code> at its root, as its README says.</p>';
    return `<article class="card example" id="${escapeHtml(name)}"><h2><a href="#${escapeHtml(name)}">${escapeHtml(name)}</a></h2>${text}${run}<p><a href="${folderUrl}${encodeURIComponent(name)}">examples/${escapeHtml(name)} on GitHub</a></p></article>`;
  }).join('');
  return `<h1>Examples</h1><p class="lede">${entries.length} examples, each a small working setup in <code>examples/</code>. They use this repo's own packages, so each runs from a clone of it: <code>git clone https://github.com/FRIKKern/portable-doc &amp;&amp; cd portable-doc &amp;&amp; npm ci</code>, then the command on the card closest to yours.</p><section class="grid">${cards}</section>`;
}

/** Writes examples.html into `staging` with the site's `page` layout and returns its manifest entry. */
export function writeExamples(staging, page, stamp, dir = examplesDir) {
  const entries = readExamples(dir);
  fs.writeFileSync(path.join(staging, 'examples.html'), page('Examples', stamp, examplesBody(entries)));
  return { page: 'examples.html', examples: entries.map(({ name }) => name) };
}
