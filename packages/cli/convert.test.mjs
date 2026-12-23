// SPDX-License-Identifier: Apache-2.0
// convert writes what import followed by render writes, picking the formats by the file endings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-convert-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (rel, text) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const at = (rel) => path.join(tmp, rel);
const text = (file) => fs.readFileSync(file, 'utf8');

const NOTE = '# Tides\n\nThe tide turns at **noon**, see [the chart](https://example.com/chart).\n\n- high water\n- low water\n\n```sh\nls -la\n```\n';
const PAGE = '<!doctype html><html><head><title>Trip</title></head><body><h2>Plan</h2><p>Pack <strong>light</strong>.</p><ol><li>train</li><li>boat</li></ol></body></html>';
const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python' } },
  cells: [
    { cell_type: 'markdown', id: 'a', metadata: {}, source: ['# Run\n', '\n', 'Count the boats.'] },
    { cell_type: 'code', id: 'b', metadata: {}, execution_count: null, outputs: [], source: ['print(3)'] },
  ],
});

test('convert a.md a.tex writes what import then render --format latex writes', async () => {
  const note = put('one/a.md', NOTE);
  const r = await call(['convert', note, at('one/a.tex')]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['import', note, '-o', at('one/b.json')])).status, 0);
  assert.equal((await call(['render', at('one/b.json'), '--format', 'latex', '-o', at('one/b.tex')])).status, 0);
  assert.equal(text(at('one/a.tex')), text(at('one/b.tex')));
  assert.match(text(at('one/a.tex')), /\\section\*?\{Tides\}/);
});

test('convert page.html page.md writes what import then render markdown writes', async () => {
  const page = put('two/page.html', PAGE);
  const r = await call(['convert', page, at('two/page.md')]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['import', page, '-o', at('two/b.json')])).status, 0);
  assert.equal((await call(['render', at('two/b.json'), '--format', 'markdown', '-o', at('two/b.md')])).status, 0);
  assert.equal(text(at('two/page.md')), text(at('two/b.md')));
  assert.match(text(at('two/page.md')), /## Plan/);
});

test('a folder of .md and .ipynb converts to .html files at the same relative paths', async () => {
  put('notes/a.md', NOTE);
  put('notes/deep/run.ipynb', NOTEBOOK);
  const r = await call(['convert', at('notes'), at('site'), '--to', 'html']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(text(at('site/a.html')), /Tides/);
  assert.match(text(at('site/deep/run.html')), /Count the boats/);
  assert.match(r.stdout, /a\.md -> .*a\.html\n/);
  assert.match(r.stdout, /run\.ipynb -> .*run\.html\n/);
});

test('--width with --to latex is a usage error, and so is --whole-page with a Markdown input', async () => {
  const note = put('three/a.md', NOTE);
  const r = await call(['convert', note, at('three/a.tex'), '--width', '72']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--width is for --to text, not latex/);
  assert.equal(fs.existsSync(at('three/a.tex')), false);
  const p = await call(['convert', note, at('three/a.html'), '--whole-page']);
  assert.equal(p.status, 2);
  assert.match(p.stderr, /--whole-page is for --from html, not markdown/);
});

test('--width with --to text passes through to render', async () => {
  const note = put('four/a.md', `${'word '.repeat(40)}\n`);
  const r = await call(['convert', note, at('four/a.txt'), '--width', '30']);
  assert.equal(r.status, 0, r.stderr);
  for (const line of text(at('four/a.txt')).split('\n')) assert.ok(line.length <= 30, line);
});

test('convert a.md a.md is refused and the note is left as it was', async () => {
  const note = put('five/a.md', NOTE);
  const r = await call(['convert', note, note]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /would overwrite the input/);
  assert.equal(text(note), NOTE);
});

test('an unknown ending names the formats there are', async () => {
  const note = put('six/a.md', NOTE);
  const r = await call(['convert', note, at('six/a.pdf')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot tell the output format of ".*a\.pdf" from its ending/);
  for (const ending of ['.md (markdown)', '.tex (latex)', '.docx (docx)', '.1 (man)', '.xml (confluence)', '.json (json)']) assert.ok(r.stderr.includes(ending), ending);
  const i = await call(['convert', put('six/a.pages', 'x'), at('six/a.md')]);
  assert.equal(i.status, 2);
  assert.match(i.stderr, /a\.pages is not read: it is a settings file, or a kind that is not read here; --from names its format/);
});

test('--from reads a file under another ending, and .1 writes a man page in section 1', async () => {
  const note = put('seven/tool.txt', '# tool\n\nCounts the boats.\n');
  const r = await call(['convert', note, at('seven/tool.1'), '--from', 'markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(text(at('seven/tool.1')), /^\.TH "TOOL" "1"/m);
});

test('convert --from isolates sibling files while preserving the input filename suffix', async () => {
  const reader = put('man-src/reader.note', '.TH READER 1\n.SH NAME\nreader \\- read notes\n.SH SEE ALSO\n.BR writer (1)\n');
  put('man-src/writer.1', '.TH WRITER 1\n.SH NAME\nwriter \\- write notes\n');
  fs.mkdirSync(at('man-out'), { recursive: true });
  const outMd = at('man-out/reader.md');
  const r = await call(['convert', reader, outMd, '--from', 'man']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(text(outMd), /writer\(1\)/);
  assert.doesNotMatch(text(outMd), /\.\/writer\.1/);

  const cjs = put('lint/.eslintrc.cjs', '{ "rules": { "semi": 2 } }\n');
  fs.mkdirSync(at('lint-out'), { recursive: true });
  const outJson = at('lint-out/out.json');
  const c = await call(['convert', cjs, outJson, '--from', 'eslintrc']);
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stderr, /eslintrc_refused/);
  assert.match(text(outJson), /is code, so it was not read/);
});

test('convert dispatches exact ESLint filenames before suffix matching for single files and folders without claiming generic .json or .yaml', async () => {
  const rulesOnly = put('es-single/.eslintrc.json', '{ "rules": { "semi": 2 } }\n');
  const bareRc = put('es-single/.eslintrc', '{ "rules": { "no-console": 1 } }\n');
  const yamlCfg = put('es-single/.eslintrc.yaml', 'rules:\n  semi: error\n');
  const ymlCfg = put('es-single/.eslintrc.yml', 'rules:\n  semi: warn\n');
  const genericYaml = put('es-single/config.yaml', 'rules:\n  semi: error\n');
  const genericDoc = put('es-single/doc.json', JSON.stringify({ title: 'Doc', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Hello' }] }] }));
  fs.mkdirSync(at('es-single-out'), { recursive: true });

  const rJson = await call(['convert', rulesOnly, at('es-single-out/rules.md')]);
  assert.equal(rJson.status, 0, rJson.stderr);
  assert.match(text(at('es-single-out/rules.md')), /semi.*error/);

  const rBare = await call(['convert', bareRc, at('es-single-out/bare.md')]);
  assert.equal(rBare.status, 0, rBare.stderr);
  assert.match(text(at('es-single-out/bare.md')), /no-console.*warn/);

  for (const [file, outName] of [[yamlCfg, 'yaml.md'], [ymlCfg, 'yml.md']]) {
    const r = await call(['convert', file, at(`es-single-out/${outName}`)]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /eslintrc_refused/);
    assert.match(text(at(`es-single-out/${outName}`)), /is YAML, so it was not read/);
  }

  // Generic .json stays a Portable Doc; generic .yaml stays an unknown input ending.
  const rDoc = await call(['convert', genericDoc, at('es-single-out/doc.md')]);
  assert.equal(rDoc.status, 0, rDoc.stderr);
  assert.match(text(at('es-single-out/doc.md')), /Hello/);
  const rGenYaml = await call(['convert', genericYaml, at('es-single-out/config.md')]);
  assert.equal(rGenYaml.status, 2);

  // Automatic folder conversion (without --from) discovers exact-named ESLint configs while skipping generic .json and .yaml.
  put('es-auto/a/.eslintrc.yaml', 'rules:\n  semi: error\n');
  put('es-auto/b/.eslintrc.yml', 'rules:\n  semi: warn\n');
  put('es-auto/c/.eslintrc.json', '{ "rules": { "eqeqeq": "warn" } }\n');
  put('es-auto/d/.eslintrc', '{ "rules": { "semi": "error" } }\n');
  put('es-auto/ignored.yaml', 'rules:\n  semi: error\n');
  put('es-auto/ignored.json', '{"title":"Doc","blocks":[]}');
  const rAuto = await call(['convert', at('es-auto'), at('es-auto-out'), '--to', 'markdown']);
  assert.equal(rAuto.status, 0, rAuto.stderr);
  assert.match(text(at('es-auto-out/a/.eslintrc.md')), /is YAML, so it was not read/);
  assert.match(text(at('es-auto-out/b/.eslintrc.md')), /is YAML, so it was not read/);
  assert.match(text(at('es-auto-out/c/.eslintrc.md')), /eqeqeq.*warn/);
  assert.match(text(at('es-auto-out/d/.eslintrc.md')), /semi.*error/);
  assert.equal(fs.existsSync(at('es-auto-out/ignored.md')), false);

  // Folder conversion with --from eslintrc picks up .eslintrc.yaml/.yml and skips generic .yaml.
  put('es-dir/a/.eslintrc.yaml', 'rules:\n  semi: error\n');
  put('es-dir/b/.eslintrc.yml', 'rules:\n  semi: warn\n');
  put('es-dir/c/.eslintrc.json', '{ "rules": { "eqeqeq": "warn" } }\n');
  put('es-dir/ignored.yaml', 'rules:\n  semi: error\n');
  const rDir = await call(['convert', at('es-dir'), at('es-dir-out'), '--from', 'eslintrc', '--to', 'markdown']);
  assert.equal(rDir.status, 0, rDir.stderr);
  assert.match(text(at('es-dir-out/a/.eslintrc.md')), /is YAML, so it was not read/);
  assert.match(text(at('es-dir-out/b/.eslintrc.md')), /is YAML, so it was not read/);
  assert.match(text(at('es-dir-out/c/.eslintrc.md')), /eqeqeq.*warn/);
  assert.equal(fs.existsSync(at('es-dir-out/ignored.md')), false);
});

const ORG = '#+TITLE: Trip\n\n* Plan\n\nPack *light*.\n\n- train\n- boat\n';

test('convert a.org a.md writes what import then render markdown writes, and a folder converts its .org notes with its .md ones', async () => {
  const org = put('eight/a.org', ORG);
  const r = await call(['convert', org, at('eight/a.md')]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['import', org, '-o', at('eight/b.json')])).status, 0);
  assert.equal((await call(['render', at('eight/b.json'), '--format', 'markdown', '-o', at('eight/b.md')])).status, 0);
  assert.equal(text(at('eight/a.md')), text(at('eight/b.md')));
  assert.match(text(at('eight/a.md')), /Plan/);
  put('mixed/a.md', NOTE);
  put('mixed/b.org', ORG);
  const f = await call(['convert', at('mixed'), at('mixed-site'), '--to', 'html']);
  assert.equal(f.status, 0, f.stderr);
  assert.match(text(at('mixed-site/a.html')), /Tides/);
  assert.match(text(at('mixed-site/b.html')), /Plan/);
  assert.match(f.stdout, /b\.org -> .*b\.html\n/);
});
