// render --format slides: one offline HTML deck, a slide per top-level section, its one script
// allowed by hash, a slide per printed page; --heading-level moves where slides start.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: an intro paragraph and three h2 sections, the first with an h3 inside.
const para = (text) => ({ type: 'paragraph', text });
const talk = {
  title: 'Harbour talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('Why the harbour matters.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('They turn twice a day.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Higher at full moon.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Small ones moor inside.'),
    { type: 'heading', level: 2, text: 'Questions' },
    para('Ask the harbour master.'),
  ],
};
const write = (name, doc) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};
const sections = (html) => html.split('<section class="slide">').length - 1;

test('render --format slides writes a title slide and one slide per h2, with lang and dir from meta', () => {
  const out = path.join(tmp, 'talk.html');
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(sections(html), 4);
  assert.match(html, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1><p[^>]*>Why the harbour matters\.<\/p>/);
  assert.match(html, /Spring tides<\/h3>/, 'the h3 stays on its slide');
  assert.match(html, /<title>Harbour talk<\/title>/);
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
});

test('the policy allows the one inline script by its hash; print gives a slide per page; keys and hash move', () => {
  const r = run(['render', write('talk.json', talk), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1];
  assert.ok(policy, 'a Content-Security-Policy');
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/=]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
  assert.match(html, /@media print\{\.slide\{display:flex!important;min-height:auto;break-after:page\}/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', "' '", 'Home', 'End']) assert.ok(scripts[0].includes(key), key);
  assert.match(scripts[0], /location\.hash/);
});

test('--heading-level 3 starts a slide at the h3 too; it is for slides only, 1 to 6', () => {
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(sections(r.stdout), 5);
  assert.equal(sections(run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '2']).stdout), 4);
  const wrong = run(['render', write('talk.json', talk), '--format', 'html', '--heading-level', '3']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--heading-level is for --format slides/);
  const range = run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '7']);
  assert.equal(range.status, 2);
  assert.match(range.stderr, /--heading-level takes a whole number from 1 to 6, not "7"/);
});

test('an overlong slide is kept whole and named on stderr by its word count', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('Fine.'), { type: 'heading', level: 2, text: 'Long one' }, para(long)] };
  const r = run(['render', write('long.json', doc), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const notice = /^.*long\.json: slide 2 "Long one" holds (\d+) words, more than 150 fit on a screen; it is kept whole and scrolls\n$/.exec(r.stderr);
  assert.ok(notice, r.stderr);
  assert.ok(Number(notice[1]) >= 200, 'counted by words');
  assert.ok(r.stdout.includes('word199'), 'nothing cut');
});

// Synthetic: seven slides, a contents list on the first, one heading text used twice, a heading inside a slide,
// one named only by a number, one with Norwegian letters and one whose own id holds a space.
const h2 = (text, more = {}) => ({ type: 'heading', level: 2, text, ...more });
const links = ['#priser', '#om-oss', '#om-oss-2', '#detaljer', '#blåbær-og-øl', '#3', '#mine tall', '#gjemt', '#finnes-ikke'];
const map = {
  title: 'Havnekart',
  blocks: [
    { type: 'toc', items: links.map((to) => ({ text: `Til ${to}`, anchor: to.slice(1) })) },
    h2('Om oss'),
    para('Vi passer havna.'),
    { type: 'heading', level: 3, text: 'Detaljer' },
    para('Åpent hver dag.'),
    h2('Priser'),
    para('En natt koster ti kroner.'),
    { type: 'expandable', summary: 'Vis mer', blocks: [{ type: 'heading', level: 3, text: 'Gjemt' }, para('Strøm er med.')] },
    { type: 'action', label: 'Bestill', href: 'https://havn.example/' },
    h2('Om oss'),
    para('Samme overskrift igjen.'),
    h2('Blåbær og øl'),
    para('Selges på kaia.'),
    h2('3'),
    para('Tre brygger.'),
    h2('Tall', { id: 'mine tall' }),
    para('Slutt.'),
  ],
};
const at = { title: 0, omOss: 1, priser: 2, omOss2: 3, blaber: 4, tre: 5, tall: 6 };

/** The deck of `doc` open in a page at `hash`, its script run; `scrolled` lists what was scrolled into view. */
async function present(doc, hash = '') {
  const [{ JSDOM }, { deck }] = await Promise.all([import('jsdom'), import('./slides.js')]);
  const scrolled = [];
  const dom = new JSDOM(deck(doc, { css: '' }).html, {
    url: `https://deck.example/talk.html${hash}`,
    runScripts: 'dangerously',
    beforeParse(window) {
      window.Element.prototype.scrollIntoView = function () { scrolled.push(this.id); };
    },
  });
  const { window } = dom;
  const { document } = window;
  const buttons = [...document.querySelectorAll('nav.slide-nav button')];
  return {
    window, document, scrolled,
    slides: [...document.querySelectorAll('.slide')],
    button: (name) => {
      const found = buttons.find((b) => b.textContent.trim() === name);
      assert.ok(found, `a ${name} button`);
      return found;
    },
    /** The number, from 0, of the one slide shown. */
    shown: () => {
      const on = [...document.querySelectorAll('.slide')].flatMap((s, i) => (s.classList.contains('on') ? [i] : []));
      assert.equal(on.length, 1, 'one slide shown');
      return on[0];
    },
    link: (to) => document.querySelector(`.slide a[href="${to}"]`),
    /** Presses `key` on `target`; true when the deck took the key, so the browser does nothing with it. */
    press: (key, target = document.body, more = {}) => !target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })),
    /** Runs `act` and waits for the address change it makes. */
    moves: async (act) => {
      const changed = new Promise((resolve) => window.addEventListener('hashchange', resolve, { once: true }));
      act();
      await changed;
    },
  };
}

test('an address naming a heading opens the slide that holds it, on opening and from a link', async () => {
  assert.equal((await present(map, '#priser')).shown(), at.priser);
  const page = await present(map);
  assert.equal(page.shown(), at.title);
  await page.moves(() => page.link('#priser').click());
  assert.equal(page.shown(), at.priser);
  assert.equal(page.window.location.hash, '#priser');
});

test('Previous and Next buttons turn the slides; at an end the button is off, not gone', async () => {
  const page = await present(map);
  const [previous, next] = [page.button('Previous'), page.button('Next')];
  const off = () => [previous, next].map((b) => b.getAttribute('aria-disabled'));
  assert.deepEqual(off(), ['true', 'false']);
  previous.click();
  assert.equal(page.shown(), 0, 'Previous does nothing on the first slide');
  assert.equal(page.window.location.hash, '', 'and leaves the address and the history alone');

  await page.moves(() => next.click());
  assert.equal(page.shown(), 1);
  assert.equal(page.window.location.hash, '#2');
  assert.deepEqual(off(), ['false', 'false']);
  assert.equal(page.document.querySelector('.slide-nav [role="status"]').textContent, 'Slide 2 of 7');
  assert.equal(page.document.activeElement, next, 'focus stays, so the next press turns again');

  for (let i = 2; i < page.slides.length; i++) next.click();
  assert.equal(page.shown(), at.tall, 'fast presses each count');
  assert.deepEqual(off(), ['false', 'true']);
  next.click();
  assert.equal(page.shown(), at.tall);
  assert.equal(page.document.activeElement, next, 'a button that is off keeps focus');
});

test('the browser\'s back and forward still turn the slides', async () => {
  const page = await present(map);
  await page.moves(() => page.button('Next').click());
  await page.moves(() => page.link('#priser').click());
  assert.equal(page.shown(), at.priser);
  await page.moves(() => page.window.history.back());
  assert.equal(page.shown(), 1);
  await page.moves(() => page.window.history.back());
  assert.equal(page.shown(), 0);
  await page.moves(() => page.window.history.forward());
  assert.equal(page.shown(), 1);
});

test('keys in a fold, link, button or field are left alone; elsewhere they turn the slides', async () => {
  const page = await present(map, '#3');
  const slide = page.slides[at.priser];
  const field = slide.appendChild(page.document.createElement('input'));
  for (const target of [slide.querySelector('summary'), slide.querySelector('a'), field]) {
    for (const key of [' ', 'ArrowDown', 'ArrowRight', 'PageDown', 'Home', 'End']) {
      assert.equal(page.press(key, target), false, `"${key}" stays with the ${target.localName}`);
      assert.equal(page.shown(), at.priser);
    }
  }
  const next = page.button('Next');
  assert.equal(page.press(' ', next), false, 'space presses the button');
  assert.equal(page.shown(), at.priser);
  assert.equal(page.press('ArrowRight', next), true, 'an arrow still turns after a click on Next');
  assert.equal(page.shown(), at.priser + 1);
  next.blur();
  assert.equal(page.press(' '), true);
  assert.equal(page.shown(), at.priser + 2);
  assert.equal(page.press(' ', page.document.activeElement, { shiftKey: true }), true, 'and from where focus landed');
  assert.equal(page.shown(), at.priser + 1);
  page.press('End');
  assert.equal(page.shown(), at.tall);
  page.press('Home');
  assert.equal(page.shown(), 0);
});

test('a heading used twice, one inside a slide or a closed fold, æøå and spaces each open the right slide', async () => {
  const page = await present(map);
  for (const [to, slide] of [['#om-oss', at.omOss], ['#om-oss-2', at.omOss2], ['#detaljer', at.omOss], ['#blåbær-og-øl', at.blaber], ['#mine tall', at.tall], ['#gjemt', at.priser]]) {
    await page.moves(() => page.link(to).click());
    assert.equal(page.shown(), slide, to);
    assert.equal((await present(map, encodeURI(to))).shown(), slide, `${to} as the address`);
  }
  assert.ok(page.slides[at.priser].querySelector('details').open, 'the fold holding the heading is opened');
  assert.deepEqual(page.scrolled, ['detaljer', 'gjemt'], 'only a heading further down its slide is scrolled to');
});

test('#3 is slide 3; a link in the deck to a heading named 3 opens that heading\'s slide', async () => {
  const page = await present(map, '#3');
  assert.equal(page.shown(), 2);
  await page.moves(() => page.link('#3').click());
  assert.equal(page.shown(), at.tre);
  assert.equal(page.window.location.hash, `#${at.tre + 1}`, 'the address is that slide\'s number, so a reload stays');
});

test('an address that names nothing keeps the slide shown; one past the end is the last slide', async () => {
  const page = await present(map, '#2');
  await page.moves(() => page.link('#finnes-ikke').click());
  assert.equal(page.shown(), 1);
  assert.equal((await present(map, '#finnes-ikke')).shown(), 0);
  assert.equal((await present(map, '#100%')).shown(), 0, 'a stray % is no error');
  assert.equal((await present(map, '#99')).shown(), at.tall);
});

test('a turn starts the slide at its top and moves focus out of the slide that went away', async () => {
  const page = await present(map);
  assert.equal(page.document.activeElement, page.document.body, 'opening the deck takes no focus');
  page.slides[1].scrollTop = 400;
  // Checked at once, then the turn's own hashchange is waited out, or the wait for the link below would end on it.
  await page.moves(() => {
    page.press('ArrowRight');
    assert.equal(page.slides[1].scrollTop, 0);
    assert.equal(page.document.activeElement, page.slides[1].querySelector('h2'), 'the new slide\'s heading');
  });
  page.link('#detaljer').focus();
  await page.moves(() => page.link('#detaljer').click());
  assert.equal(page.document.activeElement.id, 'detaljer', 'the heading linked to');
});

test('the ids in the page are the ones a whole render gives', async () => {
  const [{ headingAnchors }, page] = [await import('@portable-doc/react'), await present(map)];
  const ids = [...page.document.querySelectorAll('.slide [id]')].filter((e) => /^H[1-6]$/.test(e.tagName)).map((h) => h.id);
  assert.deepEqual(ids, headingAnchors(map).map((a) => a.id));
});

test('one slide has no buttons, and none are left in print or with scripts off', async () => {
  const { deck } = await import('./slides.js');
  assert.doesNotMatch(deck({ blocks: [h2('Alene'), para('Bare ett ark.')] }, { css: '' }).html, /<nav class="slide-nav/);
  assert.equal((await present({ blocks: [h2('Alene'), para('Bare ett ark.')] })).shown(), 0);
  const { html } = deck(map, { css: '' });
  assert.equal(html.split('<nav class="slide-nav').length, 2, 'one bar');
  assert.match(html, /\n\.slide-nav\{display:none\}\n/, 'hidden until the script runs');
  assert.doesNotMatch(html, /<html[^>]*class=/, 'every slide shows with scripts off');
  const screen = /\n@media screen\{([\s\S]*?)\}\n@media print/.exec(html)?.[1];
  assert.ok(screen, 'the bar and its layout are for the screen only');
  assert.match(screen, /html\.js \.slide-nav\{display:flex;/);
  assert.match(screen, /min-width:44px;min-height:44px/);
  assert.match(screen, /html\.js \.slide\{flex:1;min-height:0;overflow:auto;/, 'a long slide scrolls above the bar');
  assert.doesNotMatch(screen, /position:(?:fixed|sticky|absolute)|animation|transition/, 'the bar never lies over the slide');
});
