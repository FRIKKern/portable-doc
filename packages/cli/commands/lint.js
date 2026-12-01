// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint`: what the schema accepts but readers suffer from: heading jumps,
// images without alt text, links without words and empty paragraphs.

import { toPlainText } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { links } from './links.js';
import { eachBlock, outline } from './outline.js';

export const order = 8.7;
export const synopsis = '[file...]';
export const summary = 'list what a valid doc does that readers suffer from';
export const usage = `Usage: portable-doc lint [file...] [--json]

Each authoring problem the schema accepts, nested blocks too: a heading level that
skips (h2 then h4), an image with no alt text, a link with no words, an empty paragraph.
One line each: file: rule at /block/path: fix.
A folder stands for every .json file under it.
  --json   print the problems as a JSON list of { rule, path, message }; more than one doc as a list of { file, problems }
Exit: 0 no problems, 1 problems listed, 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json' };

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
    if (b.type === 'paragraph' && toPlainText([b]).trim() === '' && !links([b]).length) out.push({ rule: 'empty-paragraph', path, message: 'the paragraph has no words; write some or remove it' });
  }
  return out;
}

const line = (file) => (p) => `${file}: ${p.rule} at ${shown(p.path)}: ${p.message}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
      continue;
    }
    const doc = input.doc;
    docs.push({ file: input.name, problems: lint(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []) });
  }
  const found = docs.some((d) => d.problems?.length);
  if (one && !failed) io.stdout(opts.json ? jsonText(docs[0].problems) : docs[0].problems.map(line(docs[0].file)).join(''));
  else if (!one) io.stdout(opts.json ? jsonText(docs) : docs.filter((d) => !d.error).flatMap((d) => d.problems.map(line(d.file))).join(''));
  return failed ? 2 : found ? 1 : 0;
}

export const readme = `## Lint

\`\`\`console
$ npx portable-doc lint notes.json
notes.json: heading-jump at /blocks/3: h2 is followed by h4; make it h3
notes.json: image-alt at /blocks/5: the image has no alt text; say what it shows in alt
notes.json: link-words at /blocks/6: the link to https://example.com/fuel has no words; give it text that says where it goes
notes.json: empty-paragraph at /blocks/7: the paragraph has no words; write some or remove it
\`\`\`

What a doc can do that the schema accepts but readers suffer from, nested
blocks too (in a section, a callout's body, a tab): a heading level that skips
one (h2, then h4), an image with no \`alt\`, a link with no words, and a
paragraph with no words. One line each: \`file: rule at /path: fix\`. A doc's
first heading may be any level. \`--json\` prints a list of
\`{ rule, path, message }\`; give a folder, or more than one file, and
\`--json\` prints a list of \`{ file, problems }\`. Exit 1 when any doc has a
problem, 0 when none; an unreadable file or bad JSON exits 2.`;
