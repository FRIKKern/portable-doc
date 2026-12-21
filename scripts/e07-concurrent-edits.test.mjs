// E07 "A remote edit arrives while I type; my keys win", with two windows.
// Two mounted canvases share one scripted /ops server. Each window is wired up
// with the HTTP host from packages/editor/EMBED-CONTRACT.md ("Recipe: an HTTP
// host"), run as written. Window B saves first, so window A's next batch is
// fenced on a stale revision. A must re-read before any retry, keep an
// independent remote edit, and never overwrite an overlapping one.
// The server stands in for the /ops route as the recipe's table describes it:
// /open hands out a request ID, a write { requestId, save: { ifRev, ops } } is
// decided once (committed, or retired by a 412 on a stale ifRev) and every
// decision hands out the next ID. patch-block is applied in place.
// No browser, trusted keys, live push or conflict UI.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mountAfter } from './lib/journey-canvas.mjs';

const contract = readFileSync(new URL('../packages/editor/EMBED-CONTRACT.md', import.meta.url), 'utf8');
const fenced = contract.split('<!-- http-host:begin -->')[1]?.split('<!-- http-host:end -->')[0];
assert.ok(fenced, 'EMBED-CONTRACT.md carries the http-host block');
const recipe = fenced.replace(/^\s*```js\s*/, '').replace(/```\s*$/, '');

window.Range.prototype.getClientRects ||= () => [];
window.Range.prototype.getBoundingClientRect ||= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });

const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
const textOf = (block) => (block.content || []).map((n) => n.value).join('');
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

function createServer() {
  const server = { n: 1, blocks: [para('departure', 'Meet'), para('arrival', 'Oslo')], log: [] };
  const rev = () => `r${server.n}`;
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
  // Each ID is handed to one window and decided at most once.
  const issued = new Map();
  const issue = (who) => {
    const id = randomUUID();
    issued.set(id, { who, decided: false });
    return id;
  };
  server.fetchFor = (who) => async (url, init = {}) => {
    if (init.method !== 'POST') {
      server.log.push(`${who} GET`);
      // The recipe reads drafts, for the seed as for every 412 and echo.
      if (new URL(url).searchParams.get('perspective') !== 'drafts') return json(400, {});
      return json(200, { result: { _id: 'drafts.trip-1', _rev: rev(), blocks: structuredClone(server.blocks) } });
    }
    const path = String(url);
    assert.ok(path.startsWith('/v1/data/doc/production/trip/trip-1/ops'), `${who}: writes go to opsUrl`);
    const route = path.slice('/v1/data/doc/production/trip/trip-1/ops'.length);
    const body = JSON.parse(init.body);
    if (route === '/open') {
      server.log.push(`${who} OPEN`);
      assert.deepEqual(body, {}, 'open carries no body');
      return json(200, { result: { next: issue(who) } });
    }
    if (route === '/close') {
      server.log.push(`${who} CLOSE`);
      return json(204, null);
    }
    if (route === '/settle') {
      server.log.push(`${who} SETTLE`);
      return json(404, {});
    }
    assert.equal(route, '', `${who}: no other ops route`);
    const { requestId, save } = body;
    server.log.push(`${who} POST ${save.ifRev}`);
    const slot = issued.get(requestId);
    assert.ok(slot && slot.who === who && !slot.decided, `${who}: each write rides an unused ID the server handed out`);
    slot.decided = true;
    if (save.ifRev !== rev()) {
      return json(412, { error: { code: 'precondition_failed', details: {
        requestId, outcome: 'retired', next: issue(who), expected: save.ifRev, actual: rev(),
      } } });
    }
    for (const op of save.ops) {
      assert.equal(op.op, 'patch-block', 'the canvas emits server-shaped ops');
      server.blocks = server.blocks.map((b) => (b.id === op.id ? { ...b, ...op.patch } : b));
    }
    server.n += 1;
    return json(200, { result: { requestId, outcome: 'committed', next: issue(who), rev: rev(), no_op: false } });
  };
  return server;
}

// One window: a real canvas and the documented host, both seeded at r1 from
// one draft read, awaited before the canvas mounts.
async function openWindow(t, server, who) {
  const connect = new Function('fetch', `${recipe}\nreturn connectCanvasOverHttp;`)(server.fetchFor(who));
  const errors = [];
  const { canvas, connected: disconnect } = await mountAfter(t, (unmounted) => connect(unmounted, {
    opsUrl: '/v1/data/doc/production/trip/trip-1/ops',
    readUrl: '/v1/data/doc/production/trip/trip-1',
    readBlocks: (doc) => doc.blocks,
    onError: (error) => errors.push(error),
  }));
  t.after(disconnect);
  assert.equal(server.log.filter((line) => line === `${who} GET`).length, 1, `${who}: seeded from one draft read`);
  assert.deepEqual(canvas.blocks.map(textOf), ['Meet', 'Oslo'], `${who}: the seed read fills the canvas`);
  assert.equal(canvas.acknowledgedSaves, true, `${who}: the host turns on acknowledged saves`);
  const type = async (index, text) => {
    const { state } = canvas._editor;
    let end = 1;
    for (let i = 0; i < index; i++) end += state.doc.child(i).nodeSize;
    end += state.doc.child(index).content.size;
    canvas._editor.view.dispatch(state.tr.insertText(text, end));
    canvas.flushPendingChanges();
    await settle();
  };
  const screen = () => canvas._editor.getJSON().content.map((n) => (n.content || []).map((c) => c.text).join(''));
  return { canvas, errors, type, screen };
}

test('E07 a remote edit arrives while I type; my keys win', { timeout: 15000 }, async (t) => {
  await t.test('an independent remote edit: a stale revision is re-read and retried, both writers survive', async () => {
    const server = createServer();
    const [a, b] = await Promise.all([openWindow(t, server, 'A'), openWindow(t, server, 'B')]);

    await b.type(1, ' Central');
    assert.deepEqual([server.blocks.map(textOf), server.n], [['Meet', 'Oslo Central'], 2], 'B saved first');
    assert.deepEqual(a.screen(), ['Meet', 'Oslo'], 'A has not seen B yet and still holds r1');

    server.log.length = 0;
    await a.type(0, ' at noon');
    assert.deepEqual(server.blocks.map(textOf), ['Meet at noon', 'Oslo Central'], 'both writers survive on the server');
    assert.equal(server.n, 3);
    assert.deepEqual(server.log, ['A OPEN', 'A POST r1', 'A GET', 'A POST r2', 'A GET'],
      'the 412 is followed by a read, never a blind resend; the retry rides the revision it read and the ID the 412 handed out');
    assert.deepEqual(a.screen(), ['Meet at noon', 'Oslo Central'], 'my keys and the remote edit are both on screen');
    assert.equal(a.canvas.hasPendingChanges(), false, 'the retried batch was acknowledged');
    assert.deepEqual([a.errors, b.errors], [[], []]);
  });

  await t.test('an overlapping remote edit: no retry, the remote edit stands, my draft stays on screen', async () => {
    const server = createServer();
    const [a, b] = await Promise.all([openWindow(t, server, 'A'), openWindow(t, server, 'B')]);

    await b.type(0, ' at dawn');
    assert.deepEqual([server.blocks.map(textOf), server.n], [['Meet at dawn', 'Oslo'], 2], 'B saved first');

    server.log.length = 0;
    await a.type(0, ' at noon');
    assert.deepEqual([textOf(server.blocks[0]), server.n], ['Meet at dawn', 2], 'the remote edit is never overwritten');
    assert.deepEqual(server.log, ['A OPEN', 'A POST r1', 'A GET'], 'the 412 is followed by a read and no resend');
    assert.equal(a.errors.length, 1);
    assert.equal(a.errors[0].code, 'conflict');
    assert.equal(a.errors[0].rev, 'r2');
    assert.equal(textOf(a.errors[0].serverBlocks[0]), 'Meet at dawn', 'the remote edit is offered for review');
    assert.deepEqual(a.screen(), ['Meet at noon', 'Oslo'], 'my keys stay on screen');
    assert.equal(a.canvas.hasPendingChanges(), true, 'my draft is still unsaved');

    await a.type(0, ' sharp');
    assert.equal(a.screen()[0], 'Meet at noon sharp', 'I can keep typing');
    assert.deepEqual(server.log, ['A OPEN', 'A POST r1', 'A GET'], 'typing does not retry the conflict');
    assert.deepEqual([textOf(server.blocks[0]), server.n], ['Meet at dawn', 2]);
    assert.deepEqual(b.errors, []);
  });
});
