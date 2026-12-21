import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { main } from './index.js';
import { BUILT_IN, COMMAND_FILE, MANIFEST, loadCommands } from './registry.js';
import { writeWords } from './shared.js';
import { readBlockSchema } from '../validate/spec-schema.js';
import { movedOut } from '../../scripts/lib/app-pack-types.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
// The bin itself, in a child process.
const run = (args, input) => spawnSync(process.execPath, [bin, ...args], { cwd: root, input: input ?? '', encoding: 'utf8' });
// The bin with module resolution refused for `blocked` specifiers, as when a package is not installed or not built.
function runWithout(blocked, args, input) {
  const hooks = `export async function resolve(s, c, next) { if (${JSON.stringify(blocked)}.includes(s)) { const e = new Error('not found: ' + s); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; } return next(s, c); }`;
  const register = `import { register } from 'node:module'; register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(hooks)}`)});`;
  return spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(register)}`, bin, ...args], { cwd: root, input, encoding: 'utf8' });
}
// The same entry point in-process, for the cases that need no real process.
async function call(args, input = '', entry = main) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await entry(args, io);
  return r;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cli-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (name, value) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  return file;
};
const broken = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/broken/mixed-three-codes.json'), 'utf8'));
const valid = fs.readdirSync(path.join(root, 'fixtures/valid')).filter((f) => f.endsWith('.json')).map((f) => `fixtures/valid/${f}`);

test('validate on a broken doc exits 1 and prints each error as file: code at /path: message', () => {
  const file = write('broken.json', broken.doc);
  const r = run(['validate', file]);
  assert.equal(r.status, 1, r.stderr);
  for (const { code, path: at } of broken.expect) assert.match(r.stdout, new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: ${code} at ${at}: \\S`, 'm'));
});

test('every valid fixture passes with exit 0', () => {
  const r = run(['validate', ...valid]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim().split('\n').length, valid.length);
});

test('stdin is read when the file is - or none is given', () => {
  assert.equal(run(['validate'], JSON.stringify(broken.doc)).status, 1);
  const r = run(['validate', '-'], '[{"type":"paragraph","text":"Hi"}]');
  assert.deepEqual([r.status, r.stdout], [0, '<stdin>: ok\n']);
});

test('bad JSON, a missing file, an unknown command or flag all exit 2', async () => {
  const bad = run(['validate', write('bad.json', '{\n  "blocks": [\n    {"type": nope}\n  ]\n}')]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /bad JSON at line 3, column 14: unexpected "n"/);
  for (const [name, text] of [['cr.json', '{\r  "blocks": nope\r}'], ['crlf.json', '{\r\n  "blocks": nope\r\n}']]) {
    assert.match(run(['validate', write(name, text)]).stderr, /bad JSON at line 2, column 13: unexpected "n"/);
  }
  assert.match(run(['validate', write('emoji.json', '["😀", nope]')]).stderr, /bad JSON at line 1, column 7: unexpected "n"/);
  const stray = run(['validate', write('stray.json', '[😀]')]);
  assert.equal(stray.status, 2);
  assert.match(stray.stderr, /bad JSON at line 1, column 2: unexpected "😀"/);
  assert.doesNotMatch(stray.stderr, /\\ud83d/);
  const nbsp = run(['validate', write('nbsp.json', '[1,\u00a02]')]);
  assert.equal(nbsp.status, 2);
  assert.match(nbsp.stderr, /bad JSON at line 1, column 4: unexpected U\+00A0$/m);
  assert.match(run(['validate', write('zwsp.json', '[1,\u200b2]')]).stderr, /column 4: unexpected U\+200B$/m);
  for (const blank of ['', '  \n']) {
    const empty = await call(['validate'], blank);
    assert.equal(empty.status, 2);
    assert.match(empty.stderr, /^<stdin>: the input is empty$/m);
  }
  assert.equal((await call(['validate', path.join(tmp, 'missing.json')])).status, 2);
  // A folder is expanded into its .json files; one with none is a usage error.
  const folder = await call(['validate', fs.mkdtempSync(path.join(tmp, 'empty-'))]);
  assert.equal(folder.status, 2);
  assert.match(folder.stderr, /: no \.json file in /);
  const through = await call(['validate', path.join(write('plain.json', '[]'), 'x.json')]);
  assert.equal(through.status, 2);
  assert.match(through.stderr, /: a folder on its path is a file$/m);
  assert.doesNotMatch(through.stderr, /ENOTDIR/);
  // A symlink loop (a -> b, b -> a) gets plain words, not the engine's ELOOP text.
  fs.symlinkSync(path.join(tmp, 'loop-b.json'), path.join(tmp, 'loop-a.json'));
  fs.symlinkSync(path.join(tmp, 'loop-a.json'), path.join(tmp, 'loop-b.json'));
  const loop = await call(['validate', path.join(tmp, 'loop-a.json')]);
  assert.equal(loop.status, 2);
  assert.match(loop.stderr, /: too many symlinks$/m);
  assert.doesNotMatch(loop.stderr, /ELOOP/);
  const utf16 = path.join(tmp, 'utf16.json');
  fs.writeFileSync(utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('[]', 'utf16le')]));
  const wide = await call(['validate', utf16]);
  assert.equal(wide.status, 2);
  assert.match(wide.stderr, /: is UTF-16; save it as UTF-8$/m);
  // Stdin holding UTF-16 bytes, either byte order, gets the same refusal from validate and diff; so does a UTF-16 file given to diff.
  for (const bytes of [fs.readFileSync(utf16), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('[]', 'utf16le').swap16()])]) {
    for (const args of [['validate', '-'], ['diff', '-', utf16]]) {
      const piped = run(args, bytes);
      assert.equal(piped.status, 2, args.join(' '));
      assert.match(piped.stderr, /^<stdin>: is UTF-16; save it as UTF-8$/m, args.join(' '));
    }
  }
  const wideDiff = run(['diff', write('plain.json', '[]'), utf16]);
  assert.equal(wideDiff.status, 2);
  assert.match(wideDiff.stderr, /is UTF-16; save it as UTF-8$/m);
  for (const args of [['frobnicate'], ['validate', '--strict', '-'], ['render', '--format', 'pdf', '-']]) {
    const r = await call(args, '[]');
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /Usage: portable-doc/);
  }
});

test('an unknown command names the closest command, or none when nothing is close', async () => {
  const typo = await call(['valdiate'], '[]');
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /^portable-doc: unknown command "valdiate"\nDid you mean validate\?\n\nUsage: portable-doc/);
  const far = await call(['zzzz'], '[]');
  assert.equal(far.status, 2);
  assert.doesNotMatch(far.stderr, /Did you mean/);
  assert.match(far.stderr, /^portable-doc: unknown command "zzzz"\n\nUsage: portable-doc/);
});

test('a mistyped long flag names the closest flag, or none when nothing is close', async () => {
  const typo = await call(['render', '--fromat', 'text'], '[]');
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /^portable-doc render: unknown option --fromat\nDid you mean --format\?\n\n/);
  const far = await call(['render', '--zzzz'], '[]');
  assert.equal(far.status, 2);
  assert.match(far.stderr, /^portable-doc render: unknown option --zzzz\n\n/);
  assert.doesNotMatch(far.stderr, /Did you mean/);
  const oneDash = await call(['validate', '-json', '-'], '[]');
  assert.equal(oneDash.status, 2);
  assert.match(oneDash.stderr, /^portable-doc validate: unknown option -json\nDid you mean --json\?\n\n/);
  const short = await call(['render', '-x'], '[]');
  assert.equal(short.status, 2);
  assert.doesNotMatch(short.stderr, /Did you mean/);
});

test('an option before the command says options go after it', async () => {
  const early = await call(['--json', 'validate', '-'], '[]');
  assert.equal(early.status, 2);
  assert.equal(early.stderr, 'portable-doc: put options after the command: portable-doc validate --json -\n');
  assert.match((await call(['--json', 'zzzz'], '[]')).stderr, /^portable-doc: unknown command "--json"\n/);
});

test('a mistyped top-level option names the closest of --help and --version', async () => {
  const typo = await call(['--verison'], '[]');
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /^portable-doc: unknown command "--verison"\nDid you mean --version\?\n\nUsage: portable-doc/);
  assert.match((await call(['--hlep'], '[]')).stderr, /\nDid you mean --help\?\n/);
  assert.match((await call(['-version'], '[]')).stderr, /\nDid you mean --version\?\n/);
  assert.doesNotMatch((await call(['--zzzz'], '[]')).stderr, /Did you mean/);
  assert.doesNotMatch((await call(['-x'], '[]')).stderr, /Did you mean/);
});

test('render markdown and text match @portable-doc/text, and an invalid doc is refused unless --force', async () => {
  const doc = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/valid/nested-containers.json'), 'utf8'));
  const file = write('doc.json', doc);
  assert.equal(run(['render', file, '--format', 'markdown']).stdout, toMarkdown(doc));
  assert.equal(run(['render', file, '--format=text']).stdout, toPlainText(doc));
  const out = path.join(tmp, 'out.md');
  assert.equal((await call(['render', file, '-o', out])).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), toMarkdown(doc));
  const refused = await call(['render', '--format', 'text'], JSON.stringify(broken.doc));
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /unknown_block_type at \/blocks\/1\/type/);
  assert.equal((await call(['render', '--format', 'text', '--force'], JSON.stringify(broken.doc))).stdout, toPlainText(broken.doc));
});

test('render --round-trip writes what import reads back; a block it cannot keep is listed on stderr, with the count kept, and exits 3', async () => {
  const kept = [{ type: 'heading', level: 1, text: 'Hi', id: 'h' }];
  const ok = await call(['render', '--round-trip'], JSON.stringify(kept));
  assert.deepEqual([ok.status, ok.stdout, ok.stderr], [0, toMarkdown(kept, { mode: 'round-trip' }).markdown, '<stdin>: kept every block, 1 of 1 block\n']);
  const doc = [...kept, { type: 'image', src: 'https://example.com/a.png', alt: 'A', id: 'cover' }];
  const lossy = await call(['render', '--round-trip', '-o', path.join(tmp, 'round-trip.md')], JSON.stringify(doc));
  assert.equal(lossy.status, 3);
  assert.equal(fs.readFileSync(path.join(tmp, 'round-trip.md'), 'utf8'), toMarkdown(doc, { mode: 'round-trip' }).markdown);
  assert.equal(lossy.stderr, '<stdin>: /blocks/1 image id cover: not kept, written readably: a portabledoc fence may not hold its type, or a block in it\n<stdin>: kept 1 of 2 blocks\n');
  assert.equal((await call(['render', '--round-trip', '--format', 'text'], JSON.stringify(doc))).status, 2);
});

test('render --round-trip counts a callout as kept when only blocks in its body are lost, and says how many', async () => {
  const video = { type: 'video', src: 'https://example.com/a.mp4' };
  const body = [{ type: 'paragraph', content: [{ type: 'text', value: 'kept' }] }, video, video];
  const doc = [{ type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body } }];
  const r = await call(['render', '--round-trip'], JSON.stringify(doc));
  assert.equal(r.status, 3);
  assert.match(r.stderr, /\/blocks\/0\/slots\/body\/1 video: not kept/);
  assert.match(r.stderr, /\n<stdin>: kept 1 of 1 block, 2 blocks inside them not kept\n$/);
});

test('render --round-trip words a block holding an old field name and its current name, with different values, and ends with the fix', async () => {
  const r = await call(['render', '--round-trip'], JSON.stringify([{ type: 'code', code: 'a', value: 'b' }]));
  assert.equal(r.status, 3);
  assert.equal(r.stderr, '<stdin>: /blocks/0 code: not kept, written readably: it holds a field under its old name and its current name, with different values: write value\n<stdin>: kept 0 of 1 block\n');
});

test('render html is the React renderer\'s markup, field and embed blocks included', () => {
  // field-color and embed while the spec has them; Barkpark's split moves both to an app pack
  // (scripts/lib/app-pack-types.mjs), and a doc holding a type the spec does not have is not rendered.
  const spec = readBlockSchema();
  const has = (type) => Object.hasOwn(spec.definitions.blocks, type);
  for (const type of ['field-color', 'embed']) assert.ok(has(type) || movedOut(type, spec), `${type} is in the spec or moved to an app pack`);
  const doc = [
    { type: 'heading', level: 2, text: 'Hello' },
    ...(has('field-color') ? [{ type: 'field-color', label: 'Accent', value: '#1e5347' }] : []),
    ...(has('embed') ? [{ type: 'embed', target: 'Notes' }] : []),
  ];
  const r = run(['render', '--format', 'html'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const want = [
    '<h2>Hello<\\/h2>',
    has('field-color') && '<div class="bp-field"><span class="bp-field__l">Accent<\\/span>.*background:#1e5347',
    has('embed') && '.*data-embed="Notes">↪ Notes<\\/section>',
  ].filter(Boolean).join('');
  assert.match(r.stdout, new RegExp(`^<div class="bp-paper-surface">${want}<\\/div>\\n$`, 's'));
  assert.doesNotMatch(r.stdout, /Unsupported block|invalid block/);
});

test('html says what to install or build when the React renderer cannot load', () => {
  const doc = '[{"type":"heading","level":2,"text":"Hello"}]';
  const noReact = runWithout(['react/jsx-runtime'], ['render', '--format', 'html'], doc);
  assert.deepEqual([noReact.status, /^portable-doc render: html needs .*run "npm ci"/m.test(noReact.stderr)], [2, true], noReact.stderr);
  const unbuilt = runWithout(['@portable-doc/react'], ['render', '--format', 'html'], doc);
  assert.deepEqual([unbuilt.status, /^portable-doc render: html needs .*run "npm run react:build"/m.test(unbuilt.stderr)], [2, true], unbuilt.stderr);
});

test('explain and validate print doc text, file names and arguments with control characters escaped', async () => {
  const controls = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;
  const file = write('esc\u001b]0;t\u0007.json', [{ type: '\u001b[31mred\u009b' }, { type: 'rtl\u202egnp\u2028x' }, { type: 'heading', level: 9, text: 'x' }]);
  const outs = [
    await call(['explain', file]),
    await call(['validate', file]),
    await call(['explain', '--json', file]),
    await call(['validate', path.join(tmp, 'gone\u001b[2J.json')]),
    await call(['render', '--format', '\u001b[2J'], '[]'),
  ];
  for (const r of outs) assert.doesNotMatch(r.stdout + r.stderr, controls);
  assert.match(outs[0].stdout, /in the \\u001b\[31mred\\u009b block at \/0/);
  for (const r of [outs[0], outs[1]]) assert.doesNotMatch(r.stdout + r.stderr, /[\u2028-\u202e\u2066-\u2069]/);
  assert.match(outs[1].stdout, /rtl\\u202egnp\\u2028x/);
  assert.equal(JSON.parse(outs[2].stdout).files[0].errors[0].code, 'unknown_block_type');
});

test('validate --json escapes bidi overrides and line separators, and parses back to the same text', async () => {
  const file = write('bidi.json', [{ type: 'rtl\u202egnp\u2028x' }]);
  const r = await call(['validate', '--json', file]);
  assert.doesNotMatch(r.stdout, /[\u2028-\u202e\u2066-\u2069]/);
  assert.match(r.stdout, /rtl\\u202egnp\\u2028x/);
  assert.match(JSON.parse(r.stdout).files[0].errors[0].message, /rtl\u202egnp\u2028x/);
});

test('validate escapes the bidi marks LRM, RLM and ALM in text and in --json', async () => {
  const file = write('marks.json', [{ type: 'a\u200eb\u200fc\u061cd' }]);
  const text = await call(['validate', file]);
  const json = await call(['validate', '--json', file]);
  for (const r of [text, json]) {
    assert.doesNotMatch(r.stdout + r.stderr, /[\u061c\u200e\u200f]/);
    assert.match(r.stdout, /a\\u200eb\\u200fc\\u061cd/);
  }
  assert.match(JSON.parse(json.stdout).files[0].errors[0].message, /a\u200eb\u200fc\u061cd/);
});

test('explain --json carries the doc text once escaped: parsed, it is what explain prints before display escaping', async () => {
  const type = 'q"b\\s\u001bc\u007fd\u009be';
  const file = write('quoted.json', [{ type }]);
  const plain = (await call(['explain', file])).stdout.split('\n').filter((l) => /^(\d+\.| ) /.test(l)).map((l) => l.replace(/^(\d+\.| ) +/, ''));
  const [error] = JSON.parse((await call(['explain', '--json', file])).stdout).files[0].errors;
  const shown = (s) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  assert.equal(shown(error.explanation), plain.join(' '));
  assert.ok(error.explanation.includes(`in the ${type} block at /0 `), error.explanation);
  assert.ok(error.explanation.includes(`${error.message}.`), error.explanation);
});

test('a value flag given twice exits 2 and names the flag; a repeated boolean flag is harmless', async () => {
  const file = write('twice.json', [{ type: 'paragraph', text: 'Once' }]);
  for (const [args, flag] of [[['render', file, '--format', 'html', '--format', 'text'], '--format'], [['render', file, '--format=text', '--format=markdown'], '--format'], [['render', file, '-o', path.join(tmp, 'a.txt'), '--output', path.join(tmp, 'b.txt')], '--output']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, new RegExp(`${flag} given twice`));
    assert.match(r.stderr, /Usage: portable-doc render/);
  }
  assert.equal(fs.existsSync(path.join(tmp, 'b.txt')), false);
  assert.equal((await call(['render', file, '--format', 'text', '--force', '--force'])).stdout, 'Once\n');
});

test('render -o - writes to stdout, and -o never takes a flag or the input file', async () => {
  const file = write('self.json', [{ type: 'paragraph', text: 'Keep me' }]);
  const before = fs.readFileSync(file, 'utf8');
  assert.equal((await call(['render', file, '-o', '-'])).stdout, 'Keep me\n');
  for (const args of [['render', file, '-o', file], ['render', file, '-o', path.join(tmp, '.', 'self.json')], ['render', file, '-o', '--force']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /Usage: portable-doc render/);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('render -o refuses a hard link to the input and leaves the input as it was', () => {
  const file = write('linked.json', [{ type: 'paragraph', text: 'Keep me' }]);
  const before = fs.readFileSync(file);
  const link = path.join(tmp, 'linked-too.json');
  fs.linkSync(file, link);
  const r = run(['render', file, '-o', link]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /Usage: portable-doc render/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('render and import exit 2 and say "cannot write" when -o is a folder or its folder is missing; import --json gives error kind write', async () => {
  const doc = write('unwritable.json', [{ type: 'paragraph', text: 'Hi' }]);
  const md = write('unwritable.md', 'Hi\n');
  const folder = fs.mkdtempSync(path.join(tmp, 'out-'));
  for (const args of [['render', doc, '-o', folder], ['import', md, '-o', folder]]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
    assert.match(r.stderr, /: cannot write: is a folder, not a file\n$/, args.join(' '));
    assert.doesNotMatch(r.stderr, /EISDIR/, args.join(' '));
  }
  const json = await call(['import', md, '-o', folder, '--json']);
  assert.equal(json.status, 2);
  const result = JSON.parse(json.stdout);
  assert.deepEqual([result.ok, result.error.kind], [false, 'write']);
  assert.equal(result.error.message, 'cannot write: is a folder, not a file');
  assert.match(result.file, /unwritable\.md$/);
  assert.equal(path.basename(result.output), path.basename(folder));
  const missing = path.join(tmp, 'missing', 'out.md');
  for (const args of [['render', doc, '-o', missing], ['import', md, '-o', missing]]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
    assert.match(r.stderr, /: cannot write: its folder does not exist\n$/, args.join(' '));
    assert.doesNotMatch(r.stderr, /ENOENT/, args.join(' '));
  }
  assert.equal(fs.existsSync(path.dirname(missing)), false);
  const gone = await call(['import', md, '-o', missing, '--json']);
  assert.equal(gone.status, 2);
  const failed = JSON.parse(gone.stdout);
  assert.deepEqual([failed.ok, failed.error.kind, failed.error.message], [false, 'write', 'cannot write: its folder does not exist']);
});

test('a read-only disk, a full disk or a used-up quota reads in plain words, without the engine code', () => {
  for (const [code, words] of [['EROFS', 'the disk is read-only'], ['ENOSPC', 'the disk is full'], ['EDQUOT', 'the disk quota is used up']]) {
    const said = writeWords(Object.assign(new Error(`${code}: engine text, write`), { code }));
    assert.equal(said, words);
    assert.doesNotMatch(said, new RegExp(code));
  }
});

test('--json results parse, and explain adds the rule each error breaks', async () => {
  const file = write('broken.json', broken.doc);
  const v = JSON.parse(run(['validate', '--json', file, valid[0]]).stdout);
  assert.equal(v.ok, false);
  assert.deepEqual(v.files[0].errors.map((e) => e.code), broken.expect.map((e) => e.code));
  assert.equal(v.files[1].ok, true);
  const e = await call(['explain', file]);
  assert.equal(e.status, 1);
  assert.match(e.stdout, /3 errors[\s\S]*unknown_block_type at \/blocks\/1\/type, in the nope block at \/blocks\/1[\s\S]*Refused when a block's type is not in the schema's type enum\./);
  assert.equal(JSON.parse((await call(['explain', '--json', file])).stdout).files[0].errors[2].refusedWhen, 'a value is outside enum, const, minimum, maximum, or matches a not');
});

test('--help and --version print and exit 0', async () => {
  assert.equal(run(['--version']).stdout, '0.0.0\n');
  assert.match((await call(['--help'])).stdout, /Commands:/);
  assert.match((await call(['--help'])).stdout, /--help \(-h\), --version \(-v\)\. Run "portable-doc help <command>"/);
  assert.deepEqual(await call(['-h']), await call(['--help']));
  assert.equal(run(['-v']).stdout, '0.0.0\n');
  assert.match((await call(['render', '--help'])).stdout, /--format/);
});

test('surface checkpoints are discoverable and report success from files and stdin', async () => {
  const doc = {
    preheader: 'A week at the harbour',
    blocks: [{ type: 'section', blocks: [{ type: 'h1', text: 'Harbour notes' }, { type: 'divider' }] }],
  };
  const file = write('surface-checkpoints.json', doc);
  for (const command of ['email-audit', 'tui-surface', 'web-audit']) {
    assert.match((await call(['--help'])).stdout, new RegExp(`^  ${command} \\[file\\] \\[--json\\]`, 'm'));
    const help = await call(['help', command]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, new RegExp(`^Usage: portable-doc ${command}`));

    const args = [command, '--json'];
    const onDisk = run([...args, file]);
    assert.equal(onDisk.status, 0, onDisk.stderr);
    const expected = { status: onDisk.status, stdout: onDisk.stdout, stderr: onDisk.stderr };
    const { status, stdout, stderr } = run([...args, '-'], JSON.stringify(doc));
    assert.deepEqual({ status, stdout, stderr }, expected);
    assert.deepEqual(await call(args, JSON.stringify(doc)), expected);
    const report = JSON.parse(onDisk.stdout);
    if (command === 'email-audit') assert.deepEqual(report, { ok: true, surface: 'email', stage: 'safe-checkpoint', issues: [] });
    else {
      assert.equal(report.stage1.ok, true);
      assert.deepEqual(report.stage1.viewports.map(({ columns, width }) => columns ?? width),
        command === 'tui-surface' ? [80, 100, 160] : [1280, 768, 375]);
      assert.deepEqual(report.stage2.hints.map(({ path }) => path), ['/blocks/0/blocks/1']);
    }
  }
});

test('surface checkpoint findings and input failures have distinct exit codes', async () => {
  const email = await call(['email-audit'], JSON.stringify({ title: 'Harbour notes', preheader: 'A preview', blocks: [] }));
  assert.deepEqual(email, { status: 1, stderr: '', stdout: '<stdin>: empty_body at /blocks: Add content to the email body.\n' });
  const tui = await call(['tui-surface'], JSON.stringify([{ type: 'code', value: 'x'.repeat(77) }]));
  assert.equal(tui.status, 1);
  assert.match(tui.stdout, /80×24: overflows\n    code-overflow at \/blocks\/0 \(needs 77 cells, has 76\)\n  100×32: fits/);
  assert.equal(tui.stderr, '');

  const web = await call(['web-audit'], JSON.stringify([{ type: 'code', value: 'x'.repeat(39) }]));
  assert.equal(web.status, 1);
  assert.match(web.stdout, /768px: fits\n  375px: overflow risk\n    code-overflow at \/0 \(needs 348px, has 343px\)/);
  assert.equal(web.stderr, '');

  for (const command of ['email-audit', 'tui-surface', 'web-audit']) {
    for (const [args, input, diagnostic] of [
      [['--json'], '{}', /not a doc/],
      [[], '{', /bad JSON/],
      [['a.json', 'b.json'], '', /takes one file/],
      [['--wrong'], '[]', /unknown option --wrong/],
    ]) {
      const result = await call([command, ...args], input);
      assert.equal(result.status, 2);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, diagnostic);
    }
  }
});

test('a file named --help after -- is read as a file, not taken as a help request', async () => {
  const r = await call(['validate', '--', '--help']);
  assert.equal(r.status, 2);
  assert.match(r.stdout + r.stderr, /--help: no such file/);
  assert.doesNotMatch(r.stdout, /^Usage:/);
});

test('help <command> prints that command\'s --help, and an unknown name after help exits 2', async () => {
  assert.deepEqual(await call(['help', 'render']), await call(['render', '--help']));
  assert.equal((await call(['help', 'render'])).status, 0);
  assert.deepEqual(await call(['--help', 'render']), await call(['render', '--help']));
  assert.deepEqual(await call(['-h', 'render']), await call(['render', '--help']));
  const nope = await call(['help', 'nope']);
  assert.equal(nope.status, 2);
  assert.match(nope.stderr, /^portable-doc: unknown command "nope"\n/);
  assert.equal(nope.stdout, '');
});

test('README.md\'s command sections are what node packages/cli/readme.mjs writes today', async () => {
  const { readme } = await import('./readme.mjs');
  const { FORMATS } = await import('./formats.js');
  const written = fs.readFileSync(path.join(here, 'README.md'), 'utf8');
  // A writer file's README paragraph (its format's `readme`) reaches README.md when the housekeeping job
  // runs readme.mjs on main, so README.md may lag by whole paragraphs of writers added since, never by others.
  let want = await readme();
  for (const row of FORMATS.filter((r) => r.readme && !written.includes(r.readme.trim()))) want = want.replace(`${row.readme.trim()}\n`, '');
  assert.equal(written, want, 'stale: run node packages/cli/readme.mjs');
});

// A copy of the package, so the real commands/ holds only real commands. Its
// node_modules link resolves the workspace packages as the real one does.
function packageCopy(name) {
  const copy = path.join(tmp, name, 'cli');
  fs.cpSync(here, copy, { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(tmp, name, 'node_modules'), 'dir');
  return copy;
}

test('stray files in commands/ (an editor lock or backup, a swap file, .DS_Store) are skipped, and every command still runs', async () => {
  const copy = packageCopy('stray');
  const commands = path.join(copy, 'commands');
  fs.symlinkSync('ada@host.4242:1700000000', path.join(commands, '.#x.js')); // an Emacs lock: a link to nowhere
  fs.writeFileSync(path.join(commands, 'x.js~'), 'an editor backup, not a command');
  fs.writeFileSync(path.join(commands, 'x.js.swp'), Buffer.from([0x62, 0x30, 0x56, 0x49, 0x4d, 0]));
  fs.writeFileSync(path.join(commands, '.DS_Store'), Buffer.from([0, 0, 0, 1, 0x42, 0x75, 0x64, 0x31]));
  const { main: copyMain } = await import(pathToFileURL(path.join(copy, 'index.js')).href);
  const names = [...(await loadCommands()).keys()];
  assert.ok(names.length >= 6, names.join(' '));
  for (const args of [['--version'], ['--help'], ...names.map((name) => [name, '--help'])]) {
    const [got, want] = [await call(args, '', copyMain), await call(args)];
    assert.deepEqual(got, want, args.join(' '));
    assert.equal(got.status, 0, `${args.join(' ')}: ${got.stderr}`);
  }
});

test('a file named like a command fails loudly and names itself when it has the wrong shape or does not load', async () => {
  const folder = (file, source) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'commands-'));
    fs.writeFileSync(path.join(dir, file), source);
    return pathToFileURL(`${dir}${path.sep}`);
  };
  await assert.rejects(loadCommands(folder('half.js', 'export const order = 1;\n')), /^Error: commands\/half\.js exports no synopsis \(string\)$/);
  await assert.rejects(loadCommands(folder('broken.js', 'export const = ;\n')), /^Error: commands\/broken\.js does not load: /);
  // A module may throw anything, not only an Error.
  await assert.rejects(loadCommands(folder('text.js', "throw 'no config';\n")), /^Error: commands\/text\.js does not load: no config$/);
  await assert.rejects(loadCommands(folder('nothing.js', 'throw null;\n')), /^Error: commands\/nothing\.js does not load: null$/);
  // An order that is not a finite number would break the sort; typeof NaN is 'number'.
  const shaped = (order) => `export const order = ${order};
export const synopsis = '';
export const summary = 's';
export const usage = 'u';
export const readme = '## T';
export const run = () => 0;
`;
  await assert.rejects(loadCommands(folder('odd.js', shaped('NaN'))), /^Error: commands\/odd\.js exports order NaN, not a finite number$/);
  await assert.rejects(loadCommands(folder('odd.js', shaped('Infinity'))), /^Error: commands\/odd\.js exports order Infinity, not a finite number$/);
  assert.deepEqual([...(await loadCommands(folder('fine.js', shaped(-2.5)))).keys()], ['fine']);
  // A word the bin answers before any lookup can never be a command: refused, or not a command file at all.
  await assert.rejects(loadCommands(folder('help.js', shaped(1))), /^Error: commands\/help\.js: help is the built-in usage, not a command name$/);
  for (const word of [...BUILT_IN.usage, ...BUILT_IN.version]) {
    const loading = loadCommands(folder(`${word}.js`, shaped(1)));
    const commands = await loading.catch((error) => assert.match(error.message, new RegExp(`^commands/${word}\\.js: ${word} is the built-in `)));
    assert.ok(!commands?.has(word), `${word}.js never becomes a command`);
  }
});

test('every tracked file in commands/ is named as a command, so none is skipped from the usage by its name', () => {
  // The loader skips a file not named like a command, as it must for an editor's lock or backup
  // file. So a command checked in as hello.mjs would be missing with no error; this catches it.
  // Only tracked files: stray untracked ones in a working copy are the loader's to skip.
  const listed = spawnSync('git', ['ls-files', '-z', '--', 'commands'], { cwd: here, encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  // The path below commands/, so a file in a subfolder, which the loader never reads, fails too.
  const files = listed.stdout.split('\0').filter(Boolean).map((file) => file.slice('commands/'.length));
  assert.ok(files.length > 0, 'git lists the command files');
  // The manifest is the one other file there: the usage's copy of each command's name and summary.
  assert.deepEqual(files.filter((file) => file !== MANIFEST && !COMMAND_FILE.test(file)), [], 'tracked files in commands/ the loader would skip');
});

test('a command file dropped into commands/ is in the usage, the dispatch and the README, with no other file changed', async () => {
  const copy = packageCopy('pkg');
  fs.writeFileSync(path.join(copy, 'commands', 'hello.js'), `export const order = 99;
export const synopsis = '[name]';
export const summary = 'say hello (a test fixture)';
export const usage = 'Usage: portable-doc hello [name]';
export const readme = '## Hello\\n\\nSays hello.';
export async function run(args, io) {
  io.stdout(\`hello \${args[0] ?? 'world'}\\n\`);
  return 0;
}
`);
  const copyBin = (args) => spawnSync(process.execPath, [path.join(copy, 'bin', 'portable-doc.mjs'), ...args], { input: '', encoding: 'utf8' });
  // Its order of 99 puts it last in the command list, after whichever real command is last.
  assert.match(copyBin(['--help']).stdout, /\nCommands:\n(?: {2}\S.*\n)+ {2}hello \[name\] +say hello \(a test fixture\)\n\n/);
  assert.deepEqual([copyBin(['hello', 'Ada']).stdout, copyBin(['hello', 'Ada']).status], ['hello Ada\n', 0]);
  assert.equal(copyBin(['hello', '--help']).stdout, 'Usage: portable-doc hello [name]\n');
  const { readme } = await import(pathToFileURL(path.join(copy, 'readme.mjs')).href);
  const fresh = await readme();
  assert.notEqual(fs.readFileSync(path.join(copy, 'README.md'), 'utf8'), fresh, 'the README check misses the new command');
  assert.match(fresh, /\| \[`hello \[name\]`\]\(#hello\) \| say hello \(a test fixture\) \|\n\n## Validate[\s\S]*## Import[\s\S]*\n\n## Hello\n\nSays hello\.\n<!-- commands:end -->/);
});

test('import turns Markdown from a file or stdin into a doc that validate accepts', async () => {
  const md = '## Notes\n\nSome **bold** text and [a link](https://example.com).\n\n- [x] done\n- [ ] next\n\n| a | b |\n| - | - |\n| 1 | 2 |\n';
  const file = write('notes.md', md);
  const fromFile = run(['import', file]);
  assert.equal(fromFile.status, 0, fromFile.stderr);
  assert.equal(run(['import'], md).stdout, fromFile.stdout);
  const doc = JSON.parse(fromFile.stdout);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table']);
  const out = path.join(tmp, 'notes.json');
  assert.equal((await call(['import', file, '-o', out])).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), fromFile.stdout);
  assert.deepEqual([run(['validate', out]).status, run(['validate'], fromFile.stdout).status], [0, 0]);
  assert.equal((await call(['import', path.join(tmp, 'missing.md')])).status, 2);
  assert.equal((await call(['import', file, '-o', file])).status, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), md);
});

test('import lists on stderr what it kept as code, a portabledoc fence that is not JSON among them, and still exits 0', async () => {
  const file = write('fence.md', 'Intro\n\n```portabledoc\n[{"type": "divider"\n```\n');
  const r = await call(['import', file]);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).blocks[1].type, 'code');
  assert.match(r.stderr, /^.*fence\.md:3: fence_not_json at \/blocks\/1: write the fence as a JSON array of blocks\n$/);
  const json = await call(['import', file, '--json']);
  assert.deepEqual([json.status, json.stderr, JSON.parse(json.stdout).notices.map((n) => n.code)], [0, '', ['fence_not_json']]);
  assert.equal((await call(['import'], 'plain text\n')).stderr, '');
});

test('a reader that stops early (| head -1) ends the command quietly with its own exit code: render 0, validate of a bad doc 1, diff of different docs 1', () => {
  const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
  const headOne = (args) => {
    const code = path.join(tmp, `exit-code-${args[0]}`);
    const r = spawnSync('sh', ['-c', `{ ${[process.execPath, bin, ...args].map(quote).join(' ')}; echo $? > ${quote(code)}; } | head -1`], { encoding: 'utf8' });
    return { ...r, code: fs.readFileSync(code, 'utf8').trim() };
  };
  // Each prints far more than a pipe holds, so the write is still going when head closes it.
  const long = write('long.json', { blocks: Array.from({ length: 20_000 }, (_, i) => ({ type: 'paragraph', text: `Paragraph ${i} of a long doc, long enough to fill a pipe.` })) });
  const rendered = headOne(['render', '--format', 'text', long]);
  assert.deepEqual([rendered.stdout, rendered.stderr, rendered.code], ['Paragraph 0 of a long doc, long enough to fill a pipe.\n', '', '0']);
  const bad = write('bad-many.json', { blocks: Array(1003).fill(5) });
  const checked = headOne(['validate', bad]);
  assert.deepEqual([checked.stdout.split('\n').length, checked.stderr, checked.code], [2, '', '1']);
  const doc = (word) => ({ blocks: Array.from({ length: 20_000 }, (_, i) => ({ id: `p${i}`, type: 'paragraph', text: `Paragraph ${i} says ${word}.` })) });
  const diffed = headOne(['diff', write('diff-a.json', doc('one')), write('diff-b.json', doc('two'))]);
  assert.deepEqual([diffed.stdout.split('\n').length, diffed.stderr, diffed.code], [2, '', '1']);
});

test('validate, explain and render list the first MAX_ERRORS errors and say how many more there were', async () => {
  const file = write('many.json', { blocks: Array(1003).fill(5) });
  const checked = await call(['validate', file]);
  assert.equal(checked.status, 1);
  const lines = checked.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 1001);
  assert.equal(lines.at(-1), `${file}: 3 more errors, not listed`);
  const json = JSON.parse((await call(['validate', '--json', file])).stdout);
  assert.deepEqual([json.files[0].errors.length, json.files[0].more], [1000, 3]);
  const explained = await call(['explain', file]);
  assert.match(explained.stdout, new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: 1003 errors\n`));
  assert.match(explained.stdout, /\n1000\. /);
  assert.ok(explained.stdout.endsWith(`${file}: 3 more errors, not listed\n`));
  const rendered = await call(['render', file]);
  assert.equal(rendered.status, 1);
  assert.match(rendered.stderr, /: 3 more errors, not listed\n/);
  const one = JSON.parse((await call(['validate', '--json', write('few.json', { blocks: [5] })])).stdout);
  assert.equal(Object.hasOwn(one.files[0], 'more'), false);
});
