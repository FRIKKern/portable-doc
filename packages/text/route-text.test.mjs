// A route block in the text writers: its caption and stats are written, its polyline (the map) never is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText, toSlackBlocks } from './index.js';

const POLYLINE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
const run = { type: 'route', sport: 'Run', distance: '10.2 km', elevation: '120 m', duration: '52 min', caption: 'Morning loop', polyline: POLYLINE };
const doc = (b) => ({ type: 'doc', blocks: [b] });

test('Markdown, plain text and chat write the caption and the stats on one line', () => {
  const line = 'Run · 10.2 km · 120 m · 52 min';
  assert.match(toMarkdown(doc(run)), /\*\*Morning loop\*\* — Run · 10\.2 km · 120 m · 52 min/);
  assert.ok(toPlainText(doc(run)).includes(`Morning loop — ${line}`));
  assert.ok(JSON.stringify(toChatMessages(doc(run), { flavor: 'slack' })).includes(line));
  assert.ok(JSON.stringify(toSlackBlocks(doc(run))).includes(line));
});

test('email writes the caption, then the stats as a two-column table', () => {
  const out = toEmailHtml(doc(run));
  assert.match(out, /<p [^>]*>Morning loop<\/p><table role="presentation"/);
  const rows = [...out.matchAll(/<tr><th [^>]*>([^<]*)<\/th><td [^>]*>([^<]*)<\/td><\/tr>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [['Sport', 'Run'], ['Distance', '10.2 km'], ['Elevation', '120 m'], ['Duration', '52 min']]);
});

test('a missing value is left out, not written empty or as zero', () => {
  const noClimb = { ...run, elevation: undefined };
  assert.ok(!toMarkdown(doc(noClimb)).includes('120 m'));
  assert.match(toMarkdown(doc(noClimb)), /Run · 10\.2 km · 52 min\n/);
  const out = toEmailHtml(doc(noClimb));
  assert.ok(!out.includes('Elevation'));
  assert.ok(!/>0</.test(out));
  assert.equal(toEmailHtml(doc({ type: 'route', polyline: POLYLINE })), toEmailHtml(doc({ type: 'paragraph', text: '' })));
});

test('the polyline is never written, nor any map address', () => {
  for (const out of [toMarkdown(doc(run)), toPlainText(doc(run)), toEmailHtml(doc(run)), JSON.stringify(toChatMessages(doc(run), { flavor: 'discord' })), JSON.stringify(toSlackBlocks(doc(run)))]) {
    assert.ok(!out.includes(POLYLINE), out);
    assert.ok(!/https?:|<svg|<img/.test(out), out);
  }
});
