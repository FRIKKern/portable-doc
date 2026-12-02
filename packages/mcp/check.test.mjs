// The check tool gives one ok and the validate, lint and in-doc link rows portable-doc check --json prints for the same doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const heading = (level, text, id) => ({ type: 'heading', level, text, ...(id ? { id } : {}) });
const para = (content) => ({ type: 'paragraph', content });
const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const wiki = (target) => ({ type: 'wikilink', target, children: [text(target)] });

// A heading jump (h2 then h4), a #missing link and a [[Nowhere]] wikilink; #install, [[#install]] and [[install]] are fine.
const messy = {
  title: 'Guide',
  blocks: [
    heading(2, 'Install'),
    heading(4, 'On Linux'),
    para([text('See '), text('the part', '#missing'), text(' and '), text('install', '#install'), text('.')]),
    para([text('Also '), wiki('Nowhere'), text(', '), wiki('#install'), text(', '), wiki('install'), text(' and '), wiki('Guide#on-linux'), text('.')]),
  ],
};
const clean = { blocks: [heading(2, 'Install'), para([text('Read '), text('the install steps', '#install'), text(' first.')])] };
const broken = { blocks: [{ type: 'nope' }, heading(2, 'Install')] };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-check-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

async function cliCheck(name, doc, extra = []) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['check', file, '--json', '--no-config', ...extra], io);
  return JSON.parse(out).map(({ check, rule, path: at }) => ({ check, rule, path: at }));
}

const check = async (args) => (await callTool({}, 'check', args)).structuredContent;
const keys = (rows) => rows.map(({ check: c, rule, path: at }) => ({ check: c, rule, path: at }));

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and three rows, the CLI\'s two among them', async () => {
  const reply = await check({ doc: messy });
  assert.equal(reply.ok, false);
  assert.deepEqual(keys(reply.problems), [
    { check: 'lint', rule: 'heading-jump', path: '/blocks/1' },
    { check: 'links', rule: 'missing', path: '/blocks/2' },
    { check: 'links', rule: 'missing', path: '/blocks/3' },
  ]);
  assert.deepEqual(reply.counts, { validate: 0, lint: 1, links: 2 });
  assert.equal(reply.links, 'this doc only');
  assert.match(reply.problems[2].message, /\[\[Nowhere\]\]/);
  // portable-doc check judges #anchors in the doc, not wikilinks: its rows are the first two.
  assert.deepEqual(await cliCheck('messy.json', messy), keys(reply.problems).slice(0, 2));
});

test('a clean doc gives ok true and no rows, as the CLI does', async () => {
  assert.deepEqual(await check({ doc: clean }), { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
  assert.deepEqual(await cliCheck('clean.json', clean), []);
});

test('skip lint drops the lint row, as check --skip lint', async () => {
  const reply = await check({ doc: messy, skip: ['lint'] });
  assert.deepEqual(reply.counts, { validate: 0, links: 2 });
  assert.deepEqual(reply.skipped, ['lint']);
  assert.ok(reply.problems.every((p) => p.check !== 'lint'));
  assert.deepEqual(await cliCheck('skip.json', messy, ['--skip', 'lint']), keys(reply.problems).slice(0, 1));
});

test('a broken doc gives only validate rows, those of the CLI, and says lint and links did not run', async () => {
  const reply = await check({ doc: broken });
  assert.equal(reply.ok, false);
  assert.ok(reply.problems.length > 0);
  assert.ok(reply.problems.every((p) => p.check === 'validate'));
  assert.deepEqual(reply.skipped, ['lint', 'links']);
  assert.match(reply.reason, /does not validate/);
  const cli = (await cliCheck('broken.json', broken)).filter((r) => r.check === 'validate');
  assert.deepEqual(cli, keys(reply.problems));
});

test('fix gives the fixed doc and its fixed rows first, then the checks of the fixed doc', async () => {
  const reply = await check({ doc: messy, fix: true });
  assert.deepEqual(Object.keys(reply).slice(0, 2), ['doc', 'fixed']);
  assert.deepEqual(reply.fixed.map((f) => [f.rule, f.before, f.after]), [['heading-jump', 'h4', 'h3']]);
  assert.equal(reply.doc.blocks[1].level, 3);
  assert.equal(messy.blocks[1].level, 4, 'the doc sent is not changed');
  assert.deepEqual(reply.counts, { validate: 0, lint: 0, links: 2 });
});

test('a wrong skip or a lint option with skip lint is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'check', { doc: clean, skip: ['spelling'] }), invalid(/unknown check "spelling" in skip; the checks: validate, lint, links/));
  await assert.rejects(callTool({}, 'check', { doc: clean, skip: ['lint'], ignore: ['bare-url'] }), invalid(/ignore set lint, so they cannot go with skip lint/));
  await assert.rejects(callTool({}, 'check', { doc: clean, max_words: 3 }), invalid(/max_words must be a whole number from 20/));
});
