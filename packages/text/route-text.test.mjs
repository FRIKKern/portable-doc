// A route block in the text writers: its caption, then its stats as one line (plain text, chat) or a
// two-column table (Markdown, email), the numbers with their units in the doc's language; never the
// polyline, and no stat that has no value.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';
import { routeStats } from './route-stats.js';

const POLYLINE = '}ujlJgxgcAyPqOgO~JsLc[wF{aAdJ{[hSeE~MzTbInh@aB~e@';
const RUN = { type: 'route', sport: 'Run', distance: 10200, duration: 3120, elevation: 120, polyline: POLYLINE, caption: 'Morning loop' };
const doc = (b, lang) => ({ ...(lang ? { meta: { lang } } : {}), blocks: [b] });
const chat = (d, flavor) => toChatMessages(d, { flavor }).join('\n');
const LINE = 'Run · 10.2 km · 52 min · 120 m climb';

const ALL = {
  text: (d) => toPlainText(d),
  slack: (d) => chat(d, 'slack'),
  discord: (d) => chat(d, 'discord'),
  markdown: (d) => toMarkdown(d),
  email: (d) => toEmailHtml(d),
};

test('plain text and chat write the caption, then the stats as one line', () => {
  assert.equal(toPlainText(doc(RUN)), `Morning loop\n${LINE}\n`);
  for (const flavor of ['slack', 'discord']) assert.equal(chat(doc(RUN), flavor), `Morning loop\n${LINE}`, flavor);
});

test('Markdown and email write the stats as a two-column table', () => {
  assert.equal(toMarkdown(doc(RUN)), '**Morning loop**\n\n| Sport | Run |\n| --- | --- |\n| Distance | 10.2 km |\n| Duration | 52 min |\n| Elevation | 120 m climb |\n');
  const html = toEmailHtml(doc(RUN));
  assert.match(html, />Morning loop<\/p>/);
  const cells = [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(cells, ['Sport', 'Run', 'Distance', '10.2 km', 'Duration', '52 min', 'Elevation', '120 m climb']);
});

test("the numbers take the separators of the doc's meta.lang", () => {
  assert.match(toPlainText(doc(RUN, 'nb')), /Run · 10,2 km · 52 min · 120 m climb/);
  assert.match(toMarkdown(doc(RUN, 'nb')), /\| Distance \| 10,2 km \|/);
  assert.match(chat(doc(RUN, 'nb'), 'slack'), /10,2 km/);
  assert.match(toEmailHtml(doc(RUN, 'nb')), />10,2 km</);
  // No lang, or one Intl cannot read, is English: never the host's own.
  assert.match(toPlainText(doc(RUN, 'not a tag!')), /10\.2 km/);
});

test('a stat with no value is left out, never shown as zero', () => {
  const noClimb = { ...RUN, elevation: undefined, sport: '  ' };
  for (const [name, write] of Object.entries(ALL)) {
    const out = write(doc(noClimb));
    assert.doesNotMatch(out, /climb|Elevation|Sport|\b0 m\b/, name);
    assert.match(out, /10\.2 km/, name);
  }
  assert.equal(toPlainText(doc(noClimb)), 'Morning loop\n10.2 km · 52 min\n');
});

test('a string stat is written as given, as the renderer shows it', () => {
  const written = { type: 'route', sport: 'sykling', distance: '4.2 km', duration: '12m', elevation: '61 m', polyline: POLYLINE };
  assert.deepEqual(routeStats(written).map(([, v]) => v), ['sykling', '4.2 km', '12m', '61 m']);
  assert.equal(toPlainText(doc(written)), 'sykling · 4.2 km · 12m · 61 m\n');
});

test('units: metres under a kilometre, seconds under a minute, hours past an hour', () => {
  const values = (b) => routeStats({ type: 'route', ...b }).map(([, v]) => v);
  assert.deepEqual(values({ distance: 850, duration: 45 }), ['850 m', '45 s']);
  assert.deepEqual(values({ duration: 3900 }), ['1 h 5 min']);
  assert.deepEqual(values({ duration: 7200, distance: 42195 }), ['42.2 km', '2 h']);
  assert.deepEqual(values({ distance: Number.NaN, duration: Infinity }), []);
});

test('the polyline is never written, nor made a link', () => {
  for (const [name, write] of Object.entries(ALL)) {
    for (const b of [RUN, { type: 'route', polyline: POLYLINE }]) {
      const out = write(doc(b));
      assert.ok(!out.includes(POLYLINE) && !out.includes('gxgcA'), `${name} writes the polyline`);
      assert.doesNotMatch(out, /https?:|<a /, `${name} makes a link`);
    }
  }
});

test("each writer keeps every word of the route's caption and sport", () => {
  const b = { ...RUN, caption: 'Loop round the lake', sport: 'Trail run' };
  for (const [name, write] of Object.entries(ALL)) {
    const out = write(doc(b));
    for (const w of ['Loop', 'round', 'the', 'lake', 'Trail', 'run']) assert.ok(out.includes(w), `${name} drops ${w}`);
  }
});
