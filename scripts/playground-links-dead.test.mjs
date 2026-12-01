// The playground's Links pane tags a #link whose name is no heading anchor and no block id in the
// doc, the same dead jumps `portable-doc links --check` names for the same doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../packages/cli/index.js';
import { linksOf } from './playground/links.js';

const heading = (value) => ({ type: 'heading', level: 2, children: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', children: [{ type: 'text', value: `to ${href}`, marks: [{ type: 'link', href }] }] });

const DOC = {
  blocks: [
    heading('Setup'),
    { type: 'paragraph', id: 'intro', children: [{ type: 'text', value: 'Fuel is at the north pier.' }] },
    heading('Setup'),
    linked('#setup'),
    linked('#intro'),
    linked('#gone'),
    linked('https://x'),
    linked('#setup-2'),
  ],
};

const dead = (doc) => linksOf(doc).list.filter((l) => l.dead).map(({ href, path }) => ({ href, path }));

test('linksOf marks only the #link with no heading anchor or block id as dead', () => {
  assert.deepEqual(dead(DOC), [{ href: '#gone', path: '/blocks/5' }]);
  assert.deepEqual(
    linksOf(DOC).list.map((l) => [l.href, l.dead]),
    [['#setup', false], ['#intro', false], ['#gone', true], ['https://x', false], ['#setup-2', false]],
  );
});

test('the dead set is what links --check reports for the same doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-links-dead-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: (t) => void (out += t), readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['links', '--check', file], io);
  fs.rmSync(dir, { recursive: true });
  assert.equal(status, 1, out);
  const reported = [...out.matchAll(/: missing (\S+) at (\S+)\n/g)].map(([, href, at]) => ({ href, path: at }));
  assert.deepEqual(reported, [{ href: '#gone', path: '/blocks/5' }]);
  assert.deepEqual(dead(DOC), reported);
});
