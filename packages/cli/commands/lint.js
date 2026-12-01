// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint`: what the schema accepts but readers suffer from: heading jumps,
// images without alt text, links without words, empty paragraphs, headings sharing an anchor
// and links whose words are their address.

import { anchors } from '../anchors.js';
import { isFolder, jsonFiles } from '../check.js';
import { fixTarget, isEmptyParagraph, loadFixed } from '../lint-fix.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { links } from './links.js';
import { eachBlock, outline } from './outline.js';

export const order = 8.7;
export const synopsis = '[file...]';
export const summary = 'list what a valid doc does that readers suffer from';
export const usage = `Usage: portable-doc lint [file...] [--json] [--ignore rule[,rule]] [--fix [-o file | --write]]

Each authoring problem the schema accepts, nested blocks too: a heading level that
skips (h2 then h4), an image with no alt text, a link with no words, an empty paragraph,
two headings with the same anchor, a link whose words are its address.
One line each: file: rule at /block/path: fix.
A folder stands for every .json file under it.
  --json     print the problems as a JSON list of { rule, path, message }; more than one doc as a list of { file, problems }
  --ignore   leave these rules out, comma-separated: heading-jump, image-alt, link-words,
             empty-paragraph, duplicate-anchor, bare-url
  --fix      first fix heading jumps (the heading and those under it move up) and remove empty
             paragraphs, naming each fix on stderr; print the fixed doc (problems go to stderr)
  -o, --output <file>   with --fix, write the fixed doc to this file; never the input
  --write    with --fix, rewrite each file that had a fix; files only, not stdin
Then the fixed doc is linted, so the exit says what is left.
Exit: 0 no problems, 1 problems listed, 2 usage error, unreadable file or bad JSON; with --fix
also a file that is not a doc, a doc whose repeated key or inexact number a rewrite would
change (left as it is), or an output that cannot be written.`;

const flags = { '--json': 'json', '--ignore': 'ignore=', '--fix': 'fix', '--write': 'write', '--output': 'output=', '-o': 'output=' };
/** Every rule lint checks, in the order it lists them. */
export const RULES = ['heading-jump', 'image-alt', 'link-words', 'empty-paragraph', 'duplicate-anchor', 'bare-url'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const ADDRESS = ['href', 'src', 'poster', 'url'];
const blank = (v) => typeof v !== 'string' || v.trim() === '';

/** A doc's problems, in rule order, each in document order: { rule, path, message }. */
export function lint(blocks) {
  const out = [];
  let previous = null;
  for (const h of outline(blocks)) {
    if (previous !== null && h.level > previous + 1) out.push({ rule: 'heading-jump', path: h.path, message: `h${previous} is followed by h${h.level}; make it h${previous + 1}` });
    previous = h.level;
  }
  const byPath = new Map();
  eachBlock(blocks, (b, path) => {
    byPath.set(path, b);
    if (b.type === 'image' && blank(b.alt)) out.push({ rule: 'image-alt', path, message: 'the image has no alt text; say what it shows in alt' });
  });
  for (const l of links(blocks)) {
    if (l.text !== '') continue;
    // A block's own address (an image's src, a video's poster) is not a link a reader clicks.
    const b = byPath.get(l.path);
    if (b && ADDRESS.some((k) => b[k] === l.href)) continue;
    out.push({ rule: 'link-words', path: l.path, message: `the link to ${l.href === '' ? '(no address)' : shown(l.href)} has no words; give it text that says where it goes` });
  }
  for (const [path, b] of byPath) {
    if (isEmptyParagraph(b)) out.push({ rule: 'empty-paragraph', path, message: 'the paragraph has no words; write some or remove it' });
  }
  // Each heading's anchor before anchors() adds -2, -3: a repeat means #anchor reaches the first only.
  const first = new Map();
  for (const h of outline(blocks)) {
    const id = anchors([h])[0];
    if (!first.has(id)) first.set(id, h.path);
    else out.push({ rule: 'duplicate-anchor', path: h.path, message: `the anchor #${shown(id)} is also the heading's at ${shown(first.get(id))}, so links reach that one only; give one other words or its own id` });
  }
  for (const l of links(blocks)) {
    if (l.href !== '' && l.text === l.href) out.push({ rule: 'bare-url', path: l.path, message: `the link to ${shown(l.href)} shows the address as its words; give it words that say where it goes` });
  }
  return out;
}

/** The rule names in --ignore's value; an unknown one is a usage error that lists the rules. */
function ignored(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!RULES.includes(n)) throw new UsageError(`unknown rule ${shown(n)} in --ignore; the rules: ${RULES.join(', ')}`);
  return new Set(names);
}

const line = (file) => (p) => `${file}: ${p.rule} at ${shown(p.path)}: ${p.message}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const ignore = ignored(opts.ignore);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const target = fixTarget(opts, files, one);
  // With the fixed doc on stdout, the problems left go to stderr.
  const say = target && !target.write && target.output === null ? io.stderr : io.stdout;
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = target ? await loadFixed(file, io, target, ignore) : await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
      continue;
    }
    const doc = input.doc;
    docs.push({ file: input.name, problems: lint(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []).filter((p) => !ignore.has(p.rule)) });
  }
  const found = docs.some((d) => d.problems?.length);
  if (one && !failed) say(opts.json ? jsonText(docs[0].problems) : docs[0].problems.map(line(docs[0].file)).join(''));
  else if (!one) say(opts.json ? jsonText(docs) : docs.filter((d) => !d.error).flatMap((d) => d.problems.map(line(d.file))).join(''));
  return failed ? 2 : found ? 1 : 0;
}

export const readme = `## Lint

\`\`\`console
$ npx portable-doc lint notes.json
notes.json: heading-jump at /blocks/3: h2 is followed by h4; make it h3
notes.json: image-alt at /blocks/5: the image has no alt text; say what it shows in alt
notes.json: link-words at /blocks/6: the link to https://example.com/fuel has no words; give it text that says where it goes
notes.json: empty-paragraph at /blocks/7: the paragraph has no words; write some or remove it
notes.json: duplicate-anchor at /blocks/9: the anchor #install is also the heading's at /blocks/2, so links reach that one only; give one other words or its own id
notes.json: bare-url at /blocks/10: the link to https://example.com shows the address as its words; give it words that say where it goes
\`\`\`

What a doc can do that the schema accepts but readers suffer from, nested
blocks too (in a section, a callout's body, a tab): a heading level that skips
one (h2, then h4), an image with no \`alt\`, a link with no words, a
paragraph with no words, two headings with the same anchor (so \`#install\`
reaches the first only, in the HTML render with \`--heading-ids\` and in
\`outline --markdown\`), and a link whose words are its own address. One line
each: \`file: rule at /path: fix\`. A doc's first heading may be any level.
\`--ignore bare-url,duplicate-anchor\` leaves those rules out; an unknown rule
name is a usage error that lists the rules. \`--json\` prints a list of
\`{ rule, path, message }\`; give a folder, or more than one file, and
\`--json\` prints a list of \`{ file, problems }\`. Exit 1 when any doc has a
problem, 0 when none; an unreadable file or bad JSON exits 2.

\`--fix\` first repairs what needs no words from a person: a heading that
jumps becomes the level after the one before it (h2 then h4 gives h3), and
the headings under it move up as much, until one at or above its old level;
an empty paragraph is removed, nested ones too. Each fix is named on stderr,
\`notes.json: fixed heading-jump at /blocks/3: h4 -> h3\`. The fixed doc is
printed (the problems left then go to stderr), written with \`-o file\`, or
with \`--write\` each file that had a fix is rewritten. Then the fixed doc is
linted, so the exit says what is left: alt text and link words need a
person. \`--ignore\` leaves a rule unfixed too. A doc whose repeated key or
inexact number a rewrite would change is left as it is and exits 2.`;
