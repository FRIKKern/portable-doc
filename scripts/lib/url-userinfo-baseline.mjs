// SPDX-License-Identifier: Apache-2.0
// node --test scripts/url-userinfo.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Static checkout imports are independent of both load() and git archive.
import { fromPostman } from '../../packages/text/postman-import.js';
import { fromSystemd } from '../../packages/text/systemd-import.js';
import { fromCrontab } from '../../packages/text/crontab-import.js';
import { fromDockerfile } from '../../packages/text/dockerfile-import.js';
import { fromDotenv } from '../../packages/text/dotenv-import.js';
import { fromMakefile } from '../../packages/text/makefile-import.js';
import { fromOpenApi } from '../../packages/text/openapi-import.js';
import { urlCredentials, hideShellSecrets, hideValueSecrets } from '../../packages/text/shell-secrets.js';
import { urlPasswords, hideUrlPassword } from '../../packages/text/url-secret.js';
import { redactDoc } from '../../packages/cli/commands/redact.js';
import { handler } from '../../packages/mcp/tools/redact.js';

const checkout = { fromPostman, fromSystemd, fromCrontab, fromDockerfile, fromDotenv, fromMakefile, fromOpenApi,
  urlCredentials, hideShellSecrets, hideValueSecrets, urlPasswords, hideUrlPassword, redactDoc, handler };

export function assertCheckout(api) {
  for (const [key, fn] of Object.entries(checkout))
    assert.ok(api[key] === fn, 'live function is not the checkout export: ' + key);
}

const base = '9273e84c6f0d8a65500dbb0b446d9a4c999354f5';
const root = fileURLToPath(new URL('../../', import.meta.url));

export async function load(dir = root) {
  const read = (file) => import(pathToFileURL(join(dir, 'packages', file + '.js')));
  const formats = ['postman', 'systemd', 'crontab', 'dockerfile', 'dotenv', 'makefile', 'openapi'];
  const files = [...formats.map((name) => 'text/' + name + '-import'), 'text/shell-secrets', 'text/url-secret', 'cli/commands/redact', 'mcp/tools/redact'];
  return Object.assign({}, ...await Promise.all(files.map(read)));
}

export function independent(a, b) {
  for (const key of Object.keys(checkout)) {
    assert.equal(typeof a[key], 'function', key);
    assert.equal(typeof b[key], 'function', key);
    assert.notEqual(a[key], b[key], 'identical reference: ' + key);
  }
}

// Freeze the callers too. In particular the archived CLI must resolve the archived
// @portable-doc/text. Missing history is fatal even on a shallow checkout.
export function baseline(t, revision = base) {
  const dir = mkdtempSync(join(tmpdir(), 'url-baseline-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const files = ['package.json', 'spec', 'packages/text', 'packages/validate', 'packages/cli', 'packages/mcp'];
  const input = execFileSync('git', ['archive', revision, '--', ...files], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  execFileSync('tar', ['-xf', '-', '-C', dir], { input });
  const modules = join(dir, 'node_modules');
  mkdirSync(join(modules, '@portable-doc'), { recursive: true });
  for (const name of ['text', 'validate']) symlinkSync(join(dir, 'packages', name), join(modules, '@portable-doc', name), 'dir');
  for (const name of ['markdown-it', '@modelcontextprotocol']) symlinkSync(join(root, 'node_modules', name), join(modules, name), 'dir');
  return load(dir);
}

// Only for these short, substitution-only, marker-free fixtures. Accept exactly
// one complete source partition. Never guess the first matching substring.
// Offsets are half-open UTF-16 indices local to the original field or command.
export function trace(source, shown, marker = '(hidden)', prefix = '', suffix = '') {
  assert.ok(source && typeof shown === 'string' && shown.startsWith(prefix) && shown.endsWith(suffix));
  if (marker === '') {
    assert.equal(shown, '');
    return { source, shown, hidden: [[0, source.length]] };
  }
  assert.ok(!source.includes(marker));
  const parts = shown.slice(prefix.length, shown.length - suffix.length).split(marker);
  const answers = [];
  function visit(i, at, ranges) {
    if (!source.startsWith(parts[i], at)) return;
    const start = at + parts[i].length;
    if (i === parts.length - 1) {
      if (start === source.length) answers.push(ranges);
      return;
    }
    for (let end = start + 1; end <= source.length && answers.length < 2; end++)
      visit(i + 1, end, [...ranges, [start, end]]);
  }
  visit(0, 0, []);
  assert.equal(answers.length, 1, `expected one partition, lengths ${source.length} and ${shown.length}`);
  const [hidden] = answers;
  let text = prefix, at = 0;
  for (const [start, end] of hidden) {
    text += source.slice(at, start) + marker;
    at = end;
  }
  assert.ok(text + source.slice(at) + suffix === shown, 'partition render mismatch');
  return { source, hidden, shown };
}

// Preserve the occurrence ID alongside every trace, including duplicate values.
export function traces(rows) {
  return Object.fromEntries(Object.entries(rows).map(([key, [source, result, target, ...format]]) => {
    // A literal marker in an unchanged shared input needs no partition.
    // The independent urlPasswords comparison must confirm zero spans.
    if (key === 'shared' && source === result && source.includes('(hidden)'))
      return [key, { source, shown: result, hidden: [], target }];
    if (!['command', 'bare', 'environment', 'jwt'].includes(key)) return [key, { ...trace(source, result, ...format), target }];
    assert.ok(Number.isSafeInteger(result.hidden) && result.hidden >= 0, key);
    return [key, { ...trace(source, result.text), hiddenCount: result.hidden, target }];
  }));
}

export function postman(api, value, raw) {
  const request = raw ? { method: 'POST', url: 'h', body: { mode: 'raw', raw: value } } : { method: 'GET', url: value };
  const info = { name: 'Synthetic', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' };
  const { doc } = api.fromPostman(JSON.stringify({ info, item: [{ name: 'Read', request }] }));
  return raw ? doc.blocks.find((b) => b.type === 'code').value : doc.blocks.find((b) => b.type === 'api-endpoint').path;
}

export function matrix(api, [input, masked, shared, { shell = masked, bare = shell } = {}]) {
  const rows = { raw: [input, postman(api, input, true), masked] };
  if (shared !== undefined) Object.assign(rows, {
    postman: [input, postman(api, input, false), masked],
    shell: [input, api.urlCredentials(input), shell],
    command: ['curl --url ' + input, api.hideShellSecrets('curl --url ' + input), 'curl --url ' + shell],
    bare: ['curl ' + input, api.hideShellSecrets('curl ' + input), 'curl ' + bare],
    environment: ['DB=' + input, api.hideValueSecrets('DB=' + input), 'DB=' + shell],
    shared: [input, api.hideUrlPassword(input), shared],
  });
  return rows;
}

export function historicalOutputs(api, [, routes, input, target]) {
  if (routes === 'header' || routes === 'variable') {
    const pair = [{ key: routes === 'header' ? 'X-Up' : 'db', value: input }];
    const request = { method: 'POST', url: 'h', header: routes === 'header' ? pair : [] };
    const collection = { info: { name: 'Synthetic' }, variable: routes === 'variable' ? pair : [], item: [{ name: 'r', request }] };
    const table = api.fromPostman(JSON.stringify(collection)).doc.blocks.find(b => b.type === 'table');
    return { [routes]: [input, table.rows[0][1][0].value, target] };
  }
  const rows = matrix(api, [input, target, target]);
  return Object.fromEntries(routes.split(' ').map(key => [key, rows[key]]));
}

// Each entry names a single occurrence, even where one input feeds several
// outputs. The first 16 Postman placements reproduce the round-six probe.
export function exits(api, password = 'p', allowed = 'Syn9', path = 'Synth9') {
  const rows = {};
  const probe = `https://u:${password}@host/x?foo:bar=1&mail=a@b`;
  const safe = 'https://(hidden)@host/x?foo:bar=1&mail=a@b';
  const pairs = [{ key: 'link', value: probe }];
  const item = ['formdata', 'urlencoded', 'raw'].map((mode) => ({
    name: mode, request: { url: { raw: probe, query: pairs, variable: pairs }, header: pairs, body: { mode, [mode]: mode === 'raw' ? probe : pairs } },
  }));
  const info = { name: 'Synthetic' };
  const blocks = api.fromPostman(JSON.stringify({ info, variable: pairs, item })).doc.blocks;
  const cell = (block) => block.rows[0][1][0].value;
  const field = (name, value) => rows[name] = [probe, value, safe];
  field('collection', cell(blocks[1]));
  for (const [i, { name }] of item.entries()) {
    const at = 3 + 6 * i;
    const endpoint = blocks[at];
    field(name + '.path', endpoint.path);
    field(name + '.query', endpoint.params[0].description);
    field(name + '.variable', endpoint.params[1].description);
    field(name + '.header', cell(blocks[at + 2]));
    field(name + '.body', name === 'raw' ? blocks[at + 4].value : cell(blocks[at + 4]));
  }
  const url = `https://u:${password}@host/x`;
  const shown = 'https://(hidden)@host/x';
  const shared = 'https://u:(hidden)@host/x';
  const folder = { name: 'Folder', variable: [{ key: 'link', value: url, disabled: true }], item: [
    { request: { url: { protocol: 'https', host: `u:${password}@host`, path: ['x'] } }, response: [{ body: url }] },
  ] };
  const extra = api.fromPostman(JSON.stringify({ info, item: [folder] })).doc.blocks;
  rows.folder = [url, cell(extra[2]), shown + ' (off)', undefined, '', ' (off)'];
  rows.heading = [url, extra[3].content[0].value, 'GET ' + shown, undefined, 'GET '];
  rows.assembled = [url, extra[4].path, shown];
  rows.response = [url, extra[6].value, shown];

  const { doc: { blocks: unit }, notices } = api.fromSystemd(`[Unit]\nDocumentation=${url}\n[Service]\nExecStart=curl ${url}\nEnvironment=DB=${url}\nOptions=${url}`);
  assert.match(notices.find(n => n.code === 'systemd_values_hidden').fix, /^4 values /);
  const link = unit[1].rows[0][1][0];
  rows.documentation = [url, link.children[0].value, shown];
  rows.href = [url, link.href, shown];
  rows.options = [url, cell(unit[3]), shown];
  rows.exec = ['ExecStart=curl ' + url, unit[5].value, 'ExecStart=curl ' + shown];
  rows.env = [url, cell(unit[7]), shown];
  Object.assign(rows, sharedImports(api, url, shared));

  const cmd = `curl --url https://h/${path}?jwt=eyJSynthetic.eyJSynthetic.Synthetic`;
  rows.jwt = [cmd, api.hideShellSecrets(cmd), 'curl --url (hidden)'];
  const value = `https://u:${allowed}@one/path@two`;
  return Object.assign(rows, documentExits(api, value, [allowed + '@one/path']));
}

export function sharedImports(api, url, shared) {
  const rows = {};
  const cell = (block) => block.rows[0][1][0].value;
  const cron = api.fromCrontab(`DB=${url}\n* * * * * curl ${url}`).doc.blocks;
  rows.crontab = [url, cell(cron[1]), shared];
  rows.job = ['curl ' + url, cron[3].rows[0][2][0].value, 'curl ' + shared];
  rows.dockerfile = ['curl ' + url, api.fromDockerfile('FROM scratch\nCMD curl ' + url).doc.blocks[3].value, 'curl ' + shared];
  rows.dotenv = [url, cell(api.fromDotenv('DB=' + url, undefined, { name: '.env.example' }).doc.blocks[1]), shared];
  rows.make = [url, cell(api.fromMakefile('test: ## ' + url + '\n\techo').doc.blocks[1]), shared];
  rows.just = [url, cell(api.fromMakefile('# ' + url + '\ntest:\n  echo', undefined, { just: true }).doc.blocks[1]), shared];
  const spec = { openapi: '3.0.0', info: { title: 'T', version: '1' }, servers: [{ url }], paths: {} };
  rows.openapi = [url, api.fromOpenApi(JSON.stringify(spec)).doc.blocks[2].items[0].content[0].value, shared];

  return rows;
}

export function documentExits(api, value, allow, protectedText = 'https://u:[redacted secret]@one/path@two') {
  const rows = {};
  const marker = '[redacted secret]';
  const doc = { meta: { [value]: value }, blocks: [
    { type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href: value }] }] },
    { type: 'code', value }, { type: 'image', src: value, alt: 'pic' },
  ] };
  const cli = api.redactDoc(doc, { allow });
  const mcp = api.handler({ doc, allow }, {}).structuredContent;
  assert.deepEqual(mcp, cli);
  for (const [key, { doc: out }] of Object.entries({ cli, mcp })) {
    const text = out.blocks[0].content[0];
    rows[key + '.key'] = [value, Object.keys(out.meta)[0], protectedText, marker];
    rows[key + '.meta'] = [value, Object.values(out.meta)[0], protectedText, marker];
    rows[key + '.text'] = [value, text.value, protectedText, marker];
    rows[key + '.code'] = [value, out.blocks[1].value, protectedText, marker];
    rows[key + '.address'] = [value, out.blocks[2].src, marker, marker];
    assert.deepEqual(text.marks, []);
    rows[key + '.removed'] = [value, text.marks[0]?.href ?? '', '', ''];
  }
  return rows;
}
