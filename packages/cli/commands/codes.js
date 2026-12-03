// SPDX-License-Identifier: Apache-2.0
// `portable-doc codes`: the validator's reason codes, each with its meaning, or one in full:
// its meaning, an example doc with the error validate gives it, and the fix. The meaning is
// the "Refused when" words explain prints, from CODES.md.

import { CODES, validate } from '@portable-doc/validate';
import { exampleText, markdownTable } from '../codes-out.js';
import { UsageError, closest, jsonText, parseArgs } from '../shared.js';
import { clip, refusedWhen, shown } from '../words.js';

export const order = 2.1;
export const synopsis = '[code]';
export const summary = 'list the reason codes validate gives, or explain one with an example and the fix';
export const usage = `Usage: portable-doc codes [code] [--find <words>] [--json | --example | --markdown]

With no code, every reason code validate and explain give, with what it means.
With a code, what it means, a small doc that gets it, the error validate gives that doc, and the fix.
  --find      list only the codes whose name or meaning holds all the words, name matches first
  --json      print the same as JSON
  --example   with a code, print only its example doc, as JSON to pipe into validate or explain
  --markdown  print the list as a Markdown table, each code linked to its section on codes.html
Exit: 0 listed, 1 no code holds the --find words, 2 usage error or unknown code (with the closest code).`;

export const flags = { '--find': 'find=', '--json': 'json', '--example': 'example', '--markdown': 'markdown' };

// A block's content: one text run, as upgrade writes it. The text field is its old shorthand.
const words = (value) => [{ type: 'text', value }];

// 101 blocks, each in the one before's blocks: one past the 100 validate walks.
function nested() {
  let block = { type: 'paragraph', content: words('Too deep.') };
  for (let i = 0; i < 100; i++) block = { type: 'section', blocks: [block] };
  return { blocks: [block] };
}

// For each code: a small doc that gets it and nothing else (text shows the doc where its JSON
// is too long to print), and the fix.
const EXAMPLES = {
  not_a_doc: { doc: { title: 'Notes' }, fix: 'Give the doc its blocks: a bare array of blocks, or { "blocks": [...] }.' },
  block_not_object: { doc: { blocks: ['A loose string where a block goes.'] }, fix: 'Make each block an object with a type, such as { "type": "paragraph", "content": [{ "type": "text", "value": "…" }] }.' },
  portable_text_block: {
    doc: { blocks: [{ _type: 'block', children: [{ _type: 'span', text: 'Pasted from Sanity.' }] }] },
    fix: 'Rewrite the Portable Text as PortableDoc blocks, such as { "type": "paragraph", "content": [{ "type": "text", "value": "…" }] }.',
  },
  missing_required_field: { doc: { blocks: [{ id: 'a', content: words('A block with no type.') }] }, fix: 'Add the field the error names; every block and inline node needs a type.' },
  unknown_block_type: { doc: { blocks: [{ type: 'paragraf', content: words('Hello.') }] }, fix: 'Use a block type from portable-doc types; explain names the closest one.' },
  wrong_field_type: { doc: { blocks: [{ type: 'paragraph', content: 5 }] }, fix: 'Give the field the JSON type it takes; portable-doc types <type> lists each field\'s type.' },
  value_not_allowed: { doc: { blocks: [{ type: 'heading', level: 7, content: words('Title') }] }, fix: 'Use a value the field allows; portable-doc types <type> lists them.' },
  duplicate_block_id: {
    doc: { blocks: [{ id: 'intro', type: 'paragraph', content: words('First.') }, { id: 'intro', type: 'paragraph', content: words('Second.') }] },
    fix: 'Give the later block its own id, or remove its id and run portable-doc ids to give it a stable one.',
  },
  too_deep: { doc: nested(), text: '101 section blocks, each in the one before\'s blocks', fix: 'Move the inner blocks up, so no block sits more than 100 blocks deep and no value more than 1000 JSON levels.' },
};

/** Every reason code with its meaning, the "Refused when" words explain prints. */
export const listCodes = () => ({ codes: CODES.map((code) => ({ code, meaning: refusedWhen(code) })) });

/** One code in full: meaning, example doc, the errors validate gives it, and the fix; null for no such code. */
export function codeDetail(code) {
  if (!CODES.includes(code) || !Object.hasOwn(EXAMPLES, code)) return null;
  const { doc, text, fix } = EXAMPLES[code];
  return { code, meaning: refusedWhen(code), example: { doc, text: text ?? JSON.stringify(doc), errors: validate(doc).errors }, fix };
}

/** The codes of listCodes() whose name or meaning holds every word (any case), name matches first. */
export function findCodes({ codes }, words) {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  const holds = (text) => want.every((w) => text.includes(w));
  const name = (c) => holds(`${c.code} ${c.code.replace(/_/g, ' ')}`);
  const found = codes.filter((c) => name(c) || holds(`${c.code.replace(/_/g, ' ')} ${c.meaning}`.toLowerCase()));
  return { codes: [...found.filter(name), ...found.filter((c) => !name(c))] };
}

function listText({ codes }) {
  const width = codes.reduce((w, c) => Math.max(w, c.code.length), 0);
  return `Reason codes:\n${codes.map((c) => `  ${c.code.padEnd(width)}  ${c.meaning}`).join('\n')}\n\nRun "portable-doc codes <code>" for an example and the fix.\n`;
}

/** One code in full as `portable-doc codes <code>` prints it, from codeDetail. */
export function codeText(d) {
  const gives = d.example.errors.map((e) => `  Gives:    ${e.code} at ${shown(clip(e.path, 60)) || '(root)'}: ${shown(e.message)}`);
  return [d.code, `  Refused when ${d.meaning}.`, `  Example:  ${shown(d.example.text)}`, ...gives, `  Fix:      ${d.fix}`, ''].join('\n');
}

export async function run(args, io) {
  const { files: names, opts } = parseArgs(flags, args);
  if (names.length > 1) throw new UsageError('codes takes one code');
  if (opts.markdown && (names.length || opts.json || opts.example)) throw new UsageError('--markdown takes no code and no other option');
  if (opts.example && (!names.length || opts.json)) throw new UsageError(names.length ? '--example prints JSON already; drop --json' : '--example needs a code');
  if (opts.find !== undefined && (names.length || !opts.find.trim())) throw new UsageError(names.length ? '--find takes no code' : '--find needs words');
  if (!names.length) {
    const list = opts.find === undefined ? listCodes() : findCodes(listCodes(), opts.find);
    if (!list.codes.length) return io.stderr(`portable-doc codes: no reason code holds "${shown(opts.find)}"\n`), 1;
    return io.stdout(opts.markdown ? markdownTable(list) : opts.json ? jsonText(list) : listText(list)), 0;
  }
  const detail = codeDetail(names[0]);
  if (!detail) {
    const near = closest(names[0], CODES);
    io.stderr(`portable-doc codes: unknown reason code "${shown(names[0])}"\n${near === undefined ? 'Run "portable-doc codes" for the list.' : `Did you mean ${near}?`}\n`);
    return 2;
  }
  if (opts.example) return io.stdout(exampleText(detail)), 0;
  // The example doc itself stays out of the JSON: too_deep's is 101 blocks deep.
  io.stdout(opts.json ? jsonText({ ...detail, example: { text: detail.example.text, errors: detail.example.errors } }) : codeText(detail));
  return 0;
}

export const readme = `## Codes

\`\`\`console
$ npx portable-doc codes duplicate_block_id
duplicate_block_id
  Refused when two blocks in the tree share a non-empty id; a whitespace-only id such as " " counts.
  Example:  {"blocks":[{"id":"intro","type":"paragraph","content":[{"type":"text","value":"First."}]},{"id":"intro","type":"paragraph","content":[{"type":"text","value":"Second."}]}]}
  Gives:    duplicate_block_id at /blocks/1/id: id "intro" is already used at /blocks/0/id
  Fix:      Give the later block its own id, or remove its id and run portable-doc ids to give it a stable one.
\`\`\`

With no code, every reason code \`validate\` and \`explain\` give, each with
what it means: the "Refused when" words \`explain\` prints, from \`CODES.md\`.
With a code, the same meaning, a small doc that gets the code, the error
\`validate\` gives that doc, and the fix. It works offline. \`--json\` prints
the same for scripts. \`--example\` with a code prints only its example doc,
so \`portable-doc codes duplicate_block_id --example | portable-doc explain -\`
shows the error live. \`--markdown\` prints the list as a Markdown table, each
code linked to its section on \`codes.html\`, to paste into a wiki or a PR
comment. \`--find <words>\` lists only the codes whose name or meaning holds
all the words, in any case, name matches first, so \`codes --find "too deep"\`
finds a code by the words of its message; none found exits 1. An unknown
code exits 2 and names the closest one.`;
