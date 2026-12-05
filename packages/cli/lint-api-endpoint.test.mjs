// SPDX-License-Identifier: Apache-2.0
// lint's api-endpoint-params: a {placeholder} no path param documents, a param marked in path the path
// does not hold, a param with no description or type, and a method that is no HTTP one, on by default;
// lint --fix adds a path param stub and uppercases the method, and MCP lint gives the same rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { fixApiEndpoints, placeholders } from './lint-api-endpoint.js';
import { RULES, lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-api-endpoint-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ours = (blocks) => lint(blocks).filter((p) => p.rule === 'api-endpoint-params');
const param = (name, fields) => ({ name, in: 'path', type: 'string', description: `The ${name} to read`, ...fields });
const endpoint = (fields) => ({ type: 'api-endpoint', method: 'GET', path: '/orgs/{orgId}/users', params: [param('orgId')], ...fields });

async function call(args, dir) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('a documented endpoint is fine; a param with no in counts as a path param; query params need not be in the path', () => {
  assert.deepEqual(ours([endpoint()]), []);
  assert.deepEqual(ours([endpoint({ params: [{ name: 'orgId', type: 'string', description: 'The organisation' }] })]), []);
  assert.deepEqual(ours([endpoint({ method: 'DELETE', params: [param('orgId'), param('page', { in: 'query', type: 'integer' })] })]), []);
  assert.deepEqual(placeholders('/a/{x}/b/{y}/{x}'), ['x', 'y']);
});

test('a path /orgs/{orgId}/users with no orgId param is flagged, and --fix adds a stub whose missing description is then named', () => {
  const blocks = [endpoint({ params: [] })];
  assert.deepEqual(ours(blocks), [{ rule: 'api-endpoint-params', path: '/blocks/0', message: 'the path has {orgId} but no path param orgId documents it; add a param with that name, in path' }]);
  assert.match(ours([endpoint({ params: [param('orgId', { in: 'query' })] })])[0].message, /no path param orgId/);
  assert.deepEqual(fixApiEndpoints(blocks), [{ rule: 'api-endpoint-params', path: '/blocks/0', message: 'no param orgId -> path param orgId, its description to write' }]);
  assert.deepEqual(blocks[0].params, [{ name: 'orgId', in: 'path', type: 'string', description: '' }]);
  assert.deepEqual(ours(blocks).map((p) => p.message), ['the param orgId has no description; say what it is']);
  assert.deepEqual(fixApiEndpoints(blocks), [], 'a second fix changes nothing');
});

test('a path param the path does not hold, a param with no description or type, and a method like fetch are flagged', () => {
  assert.deepEqual(ours([endpoint({ params: [param('orgId'), param('teamId')] })]).map((p) => p.message), ['the param teamId is marked in path, but the path has no {teamId}; put it in the path, or remove or move the param']);
  assert.deepEqual(ours([endpoint({ params: [param('orgId', { description: ' ', type: undefined })] })]).map((p) => p.message), ['the param orgId has no description; say what it is', 'the param orgId has no type; give it one, such as string or integer']);
  assert.deepEqual(ours([endpoint({ method: 'fetch' })]).map((p) => p.message), ['the method "fetch" is not an HTTP method; use one of GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS']);
  assert.deepEqual(ours([endpoint({ method: 'get' })]).map((p) => p.message), ['the method "get" is not written as HTTP writes it; write GET']);
  const blocks = [endpoint({ method: 'fetch' })];
  assert.deepEqual(fixApiEndpoints(blocks), [], 'fetch is left to the writer');
  assert.equal(blocks[0].method, 'fetch');
});

test('it is on by default and fixable; lint --fix makes get GET and adds the stub; severity applies; MCP lint gives the same rows', async () => {
  assert.ok(RULES.includes('api-endpoint-params'));
  assert.ok(LINT_FIXABLE.has('api-endpoint-params'));
  const doc = { blocks: [{ type: 'heading', level: 1, content: [{ type: 'text', value: 'Users API' }] }, endpoint({ method: 'get', params: [] })] };
  const dir = path.join(tmp, 'fix');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(plain.status, 1, plain.stderr);
  const rows = JSON.parse(plain.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['api-endpoint-params', '/blocks/1'], ['api-endpoint-params', '/blocks/1']]);

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems.map(strip), rows.map(strip));
  const reply = (await callTool({}, 'lint', { doc, fix: true })).structuredContent;
  assert.deepEqual(reply.fixed, [
    { rule: 'api-endpoint-params', path: '/blocks/1', before: 'get', after: 'GET' },
    { rule: 'api-endpoint-params', path: '/blocks/1', before: 'no param orgId', after: 'path param orgId, its description to write' },
  ]);

  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { severity: { 'api-endpoint-params': 'error' } } }));
  assert.equal(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)[0].severity, 'error', 'lint.severity applies');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { severity: { 'api-endpoint-params': 'off' } } }));
  assert.equal((await call(['lint', 'doc.json'], dir)).status, 0);

  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({}));
  const fixed = await call(['lint', '--fix', 'doc.json'], dir);
  assert.match(fixed.stderr, /fixed api-endpoint-params at \/blocks\/1: get -> GET/);
  assert.match(fixed.stderr, /api-endpoint-params at \/blocks\/1: the param orgId has no description/, 'the stub is left for a writer');
  const written = JSON.parse(fixed.stdout);
  assert.equal(written.blocks[1].method, 'GET');
  assert.deepEqual(written.blocks[1].params, [{ name: 'orgId', in: 'path', type: 'string', description: '' }]);
  assert.deepEqual(reply.doc.blocks[1], written.blocks[1], 'MCP fix gives the same block');
});
