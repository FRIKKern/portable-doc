// SPDX-License-Identifier: Apache-2.0
// Replay selected #3661 assertions in isolated Node processes with one fault at
// a time. Require the named assertion to fail, never just a nonzero exit. These
// synthetic controls exercise the test oracles, not arbitrary documents, parser
// dialects, performance or a full historical checkout.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const dir = new URL('../packages/text/', import.meta.url);
const loader = new URL('./lib/text-fault-loader.mjs', import.meta.url);
const marks = 'round-trip-marks.test.mjs';
const board = 'kanban-main-differential.test.mjs';
const strong = 'strong survives escaped brackets';
const seeded = 'seeded marked paragraphs';
const hidden = 'the chosen prefix from a hidden getter';
const writer = 'export const toMarkdown = (doc, options) => {';
const reader = 'export const fromMarkdown = (markdown) => ';
const read = 'readMarkdown(markdown).blocks';

function change(file, ...edits) {
  const url = new URL(file, dir);
  const original = readFileSync(url, 'utf8');
  let source = original;
  for (const [before, after] of edits) {
    assert.equal(source.split(before).length, 2, `expected one ${before} in ${file}`);
    source = source.replace(before, () => after);
  }
  assert.notEqual(source, original, file);
  return [url.href, source];
}

function archived(file, rev) {
  const url = new URL(file, dir);
  const source = execFileSync('git', ['show', `${rev}:packages/text/${file}`], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(source, readFileSync(url, 'utf8'), file);
  return [url.href, source];
}

const writeAs = body => change('index.js', [writer, writer + body]);
const readAs = expr => change('heading-attrs.js', [reader + read + ';', reader + expr + ';']);
const boardAs = expr => change('writers/kanban.js', ['write: (doc) => toKanban(doc)', 'write: (doc) => ' + expr]);

// Feed sources over stdin, not through command-line arguments. A nested runner
// must emit its own TAP rather than joining the parent runner's IPC channel.
let registered = 0;
function replay(label, file, name, reason, sources, control = '') {
  registered++;
  test('verification rejects ' + label, { timeout: 15_000 }, () => {
    assert.ok(sources.length > 0);
    assert.equal(new Map(sources).size, sources.length);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--input-type=module', '--test-reporter=tap', '--test-name-pattern=^' + name], {
      cwd: dir, env, encoding: 'utf8', timeout: 12_000,
      input: `
        import { register } from 'node:module';
        register(${JSON.stringify(loader.href)}, { data: ${JSON.stringify(sources)} });
        ${control}
        await import('./${file}');
      `,
    });
    assert.ifError(result.error);
    const report = result.stdout + result.stderr;
    assert.equal(result.status, 1, report);
    assert.match(report, new RegExp('^not ok 1 - ' + name, 'm'), report);
    assert.match(report, /code: 'ERR_ASSERTION'/, report);
    assert.match(report, reason, report);
    assert.match(report, /^# skipped 0$/m, report);
    assert.match(report, /^# tests 1$/m, report);
    assert.match(report, /^# fail 1$/m, report);
  });
}

for (const [kind, body] of [
  ['identity', 'return doc;'],
  ['empty', 'return "";'],
  ['constant', 'return "**fixed**";'],
  ['strip', 'doc = doc.map(b => ({ ...b, content: b.content.map(n => ({ ...n, marks: [] })) }));'],
]) {
  replay('writer ' + kind, marks, strong, kind === 'identity' ? /Markdown writer must return text/ : /stock markdown-it/, [writeAs(body)]);
}
for (const [kind, expr] of [
  ['identity', 'markdown'],
  ['empty', '[]'],
  ['constant', 'readMarkdown("**fixed**").blocks'],
  ['strip', read + '.map(b => ({ ...b, content: b.content.map(n => n.children?.[0] ?? n) }))'],
]) {
  replay('reader ' + kind, marks, strong, /^ +Markdown$/m, [readAs(expr)]);
}
replay('dropped strong', marks, strong, /stock markdown-it/, [
  change('inline.js', ['own.push(STRONG); break;', 'break;']),
]);
replay('missing strong samples', marks, seeded, /no generated paragraph with strong/, [
  change(marks, ['marks.map(type =>', 'marks.filter(type => type !== "strong").map(type =>']),
]);
replay('lost outer mark', marks, seeded, /round-trip Markdown/, [writeAs(`
  if (options?.mode === "round-trip") doc = doc.map(b => ({
    ...b, content: b.content.flatMap(n => n.children?.some(c => c.type !== "text") ? n.children : [n])
  }));
`)]);

// A matching reader masks the writer error. Prove both local round trips
// still pass before asking the existing independent HTML assertion to fail.
replay('paired strong/em swap', marks, strong, /stock markdown-it/, [
  change('inline.js',
    ['own.push(STRONG);', 'own.push(SAVED);'],
    ['own.push(EM);', 'own.push(STRONG);'],
    ['own.push(SAVED);', 'own.push(EM);']),
  readAs(read + '.map(b => ({ ...b, content: b.content.map(n => ({ ...n, type: ({ strong: "em", em: "strong" })[n.type] ?? n.type })) }))'),
], `
  const { toMarkdown, fromMarkdown } = await import('./index.js');
  const { default: assert } = await import('node:assert/strict');
  const { default: MarkdownIt } = await import('markdown-it');
  const stock = new MarkdownIt();
  for (const [type, html] of [['strong', '<p><em>a[b]</em></p>'], ['em', '<p><strong>a[b]</strong></p>']]) {
    const text = { type: 'text', value: 'a[b]' };
    const md = toMarkdown([{ type: 'paragraph', content: [{ ...text, marks: [{ type }] }] }]);
    assert.deepEqual(fromMarkdown(md), [{ type: 'paragraph', content: [{ type, children: [text] }] }]);
    assert.equal(stock.render(md).trim(), html);
  }
`);

const legacy = 'Kanban matches main: legacy text with empty children';
replay('empty board', board, legacy, /^ +legacy text with empty children$/m, [boardAs('""')]);
replay('constant board', board, legacy, /^ +legacy text with empty children$/m, [
  boardAs('toKanban([{ type: "list", task: true, items: ["Fixed"] }])'),
]);
// The old board blob equals the differential reference. Target a literal
// assertion on hidden data, independent of the file identity check.
replay('508a23dd5 board', board, hidden, /- \[ \] \uE000c/, [
  archived('writers/kanban.js', '508a23dd59d81b47523d3c8359ce7d3c9ffa4b0b'),
]);
replay('pre-fix inline', board, hidden, /- \[ \] \uE000c/, [
  archived('inline.js', '9273e84c6f0d8a65500dbb0b446d9a4c999354f5'),
]);

assert.equal(registered, 16, 'incomplete fault matrix');
