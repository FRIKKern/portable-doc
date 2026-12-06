import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { BUDGET_KEYS } from './budget.js';
import { FORMAT_KEYS, KEYS, LINT_KEYS, LSP_KEYS, parseConfig } from './config.js';
import { main } from './index.js';
import { frame, framer, server } from './lsp-core.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// A config giving every key the reader takes (lint.only aside: it cannot stand beside lint.ignore).
const every = {
  lint: { ignore: ['bare-url'], maxWords: 20, maxSentenceWords: 10, maxWarnings: 5, terms: { 'e-mail': 'email' }, headingCase: 'sentence', dictionaries: [['harbour']], words: ['portable-doc'], severity: { 'heading-jump': 'error' }, tags: ['ops'], domains: ['example.com'], dateFormat: 'iso', headingMaxWords: 10, allowHosts: ['build.internal'], maxColumns: 3, maxCellWords: 10, maxKB: 50, quotes: 'curly', dash: 'em', maxShare: 0.5, idStyle: 'kebab', sectionEmpty: true, codeLong: true, maxLines: 100, calloutOveruse: true, maxCalloutsPerSection: 3, maxCalloutShare: 0.25, chartCaption: true, listSequence: true, listLeadIn: true, imageFormat: true, maxGifKB: 2048, footnoteOveruse: true, maxNotesPerHundredWords: 2, maxNoteWords: 100, headingRepeatsTitle: true, futureTense: true, latinAbbreviations: true, latinKeep: ['vs.'], videoCaptions: true, contractions: 'avoid', altRedundant: true, altRedundantAdd: ['diagram of'], altRedundantRemove: ['icon of'], linkTargetMismatch: true, equationDescription: true, timeRelative: true, timeRelativeAdd: ['as yet'], timeRelativeRemove: ['new'], bannedWords: [{ word: 'Project Falcon', reason: 'unreleased', allowIn: ['internal/**'], inCode: true }], headingForm: 'consistent' },
  exclude: ['drafts/**'],
  format: { canonical: true },
  budget: { docWords: 1, docMinutes: 1, sectionWords: 1, sectionMinutes: 1, paths: { 'reference/': { docWords: 2 } } },
  lsp: { onSave: ['format'], overdue: 'off', debounceMs: 300, maxProblems: 500 },
  baseline: 'check-baseline.json',
  templates: 'templates',
  index: 'search.json',
  references: 'references.json',
  journal: 'journal',
  translations: { layout: 'folders' },
  extends: 'strict',
  kinds: { rfc: { match: 'rfcs/**', sections: [{ heading: 'Problem', level: 2, aliases: ['Background'], optional: false, minWords: 1 }] } },
  redact: { allow: ['press@example.com'] },
  versions: { folders: ['v1', 'v2'], latest: 'latest' },
  vars: { product: 'Acme', 'support-mail': 'help@example.com' },
  root: true,
  editUrl: 'https://forge.example.com/edit/main/{path}',
  issueUrl: 'https://forge.example.com/issues/new?title={title}&body={url}',
  approvals: { required: ['policies/**'], approvers: ['Ana'] },
  preflight: { minA11y: 90 },
  site: { feedback: { email: 'docs@example.com' } },
};
const keys = (o) => Object.keys(o).sort();

test('schema --config prints a schema with every key the reader accepts and no other', async () => {
  const r = await call(['schema', '--config']);
  assert.equal(r.status, 0, r.stderr);
  const schema = JSON.parse(r.stdout);
  assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
  const p = schema.properties;
  // Each level holds the reader's own key table, word for word.
  assert.deepEqual(keys(p), [...KEYS].sort());
  assert.deepEqual(keys(p.lint.properties), [...LINT_KEYS].sort());
  assert.deepEqual(keys(p.format.properties), [...FORMAT_KEYS].sort());
  assert.deepEqual(keys(p.budget.properties), [...BUDGET_KEYS, 'paths'].sort());
  assert.deepEqual(keys(p.lsp.properties), [...LSP_KEYS].sort());
  assert.deepEqual(keys(schema.definitions.limits.properties), [...BUDGET_KEYS].sort());
  // The reader takes each of those keys...
  assert.deepEqual(keys(every), keys(p));
  for (const level of ['lint', 'format', 'budget', 'lsp']) assert.deepEqual([...keys(every[level]), ...(level === 'lint' ? ['only'] : [])].sort(), keys(p[level].properties), level);
  assert.doesNotThrow(() => parseConfig(every));
  assert.doesNotThrow(() => parseConfig({ ...every, lint: { only: ['bare-url'] } }));
  // ...and refuses any other at every level the schema closes, naming that key.
  for (const level of [null, 'lint', 'format', 'budget', 'lsp']) {
    assert.equal((level ? p[level] : schema).additionalProperties, false, `${level ?? 'the root'} is closed`);
    const config = structuredClone(every);
    (level ? config[level] : config).stray = 1;
    const at = level ? [level, 'stray'] : ['stray'];
    assert.throws(() => parseConfig(config), (e) => /unknown key/.test(e.message) && JSON.stringify(e.at) === JSON.stringify(at), level ?? 'the root');
  }
});

test('schema --config with --type or --ts is a usage error', async () => {
  for (const extra of [['--ts'], ['--type', 'callout']]) assert.equal((await call(['schema', '--config', ...extra])).status, 2, extra.join(' '));
});

/** Diagnostics an in-process portable-doc lsp publishes for `text` opened as a portable-doc.json. */
function opened(text) {
  const seen = [];
  const decode = framer((m) => seen.push(m));
  const lsp = server((t) => decode(Buffer.from(t)), 'test');
  const uri = pathToFileURL(path.join(os.tmpdir(), 'portable-doc-config-schema', 'portable-doc.json')).href;
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } })));
  const published = seen.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  assert.equal(published.length, 1, 'one publish for the open');
  return published[0].params.diagnostics;
}

test('a config with "lnt" instead of "lint" opened in the LSP publishes one diagnostic at that key naming lint', () => {
  const list = opened('{\n  "exclude": [],\n  "lnt": { "ignore": [] }\n}\n');
  assert.equal(list.length, 1, JSON.stringify(list));
  const [d] = list;
  assert.deepEqual(d.range, { start: { line: 2, character: 2 }, end: { line: 2, character: 7 } });
  assert.equal(d.severity, 1);
  assert.equal(d.code, 'config');
  assert.match(d.message, /^unknown key "lnt"; .*\(did you mean lint\?\)$/);
});

test('the LSP puts a bad rule at its list item and a wrong value at its key', () => {
  const [rule] = opened('{\n  "lint": {\n    "ignore": [\n      "bare-url",\n      "bare-ur"\n    ]\n  }\n}\n');
  assert.equal(rule.range.start.line, 4);
  assert.match(rule.message, /unknown rule "bare-ur" in lint\.ignore.*\(did you mean bare-url\?\)$/);
  const [type] = opened('{\n  "format": {\n    "canonical": "yes"\n  }\n}\n');
  assert.deepEqual(type.range, { start: { line: 2, character: 4 }, end: { line: 2, character: 15 } });
  assert.match(type.message, /"format\.canonical" must be true or false/);
  const [limit] = opened('{\n  "budget": {\n    "paths": {\n      "reference/": { "docWords": 9 },\n      "guides/": { "docWrds": 9 }\n    }\n  }\n}\n');
  assert.deepEqual(limit.range, { start: { line: 4, character: 19 }, end: { line: 4, character: 28 } });
  assert.match(limit.message, /unknown key "budget\.paths\.guides\/\.docWrds".*\(did you mean docWords\?\)$/);
});

test('a valid config publishes no error, and one of 1 MiB or more is not read', () => {
  // every extends strict, so the keys it sets to strict's own values get Hints (lsp-config-hover.test.mjs).
  assert.deepEqual(opened(`${JSON.stringify(every, null, 2)}\n`).filter((d) => d.severity !== 4), []);
  assert.deepEqual(opened(JSON.stringify({ lnt: {}, exclude: ['x'.repeat(1024 * 1024)] })), []);
});
