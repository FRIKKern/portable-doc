import assert from 'node:assert/strict';
import { test } from 'node:test';
// jsdom is the repo's HTML parser: the slides are read as a browser reads them.
import { JSDOM } from 'jsdom';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toRevealJs } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (words) => ({ type: 'paragraph', content: [t(words)] });

/** The slides read as HTML: the document of the page, or of the fragment in a body. */
const read = (html) => new JSDOM(html).window.document;
const own = (el, name) => [...el.children].filter((k) => k.localName === name);
/** Each element as its name and its attributes' names, in order. */
const shape = (doc) => [...doc.body.querySelectorAll('*')].map((el) => `${el.localName}[${[...el.attributes].map((a) => a.name).join(' ')}]`);

// Synthetic: an intro, two h2 sections (the second with two h3s), a list, code and speaker notes.
const DOC = {
  title: 'Harbour talk',
  meta: { lang: 'nb' },
  blocks: [
    p('Welcome aboard.'),
    h(2, 'Tides'),
    p('Tides turn twice a day.'),
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('High water')], children: [{ type: 'list', items: [[t('at noon')]] }] }, [t('Low water')]] },
    h(2, 'Boats'),
    h(3, 'Sail'),
    p('Rig the sail.'),
    { type: 'notes', items: [{ label: 'Say', text: 'Point at the north pier.' }] },
    h(3, 'Motor'),
    { type: 'code', lang: 'python', value: 'speed = 5\nprint(speed)\n' },
    { type: 'callout', tone: 'info', title: 'Notes', content: [t('Ask who has sailed.')] },
  ],
};

test('a doc with an intro, two h2 sections (one with two h3s) and notes writes a title section, two sections, two vertical slides and asides', () => {
  const doc = read(toRevealJs(DOC));
  const [slides] = own(doc.body, 'div');
  assert.equal(slides.className, 'slides');
  assert.equal(slides.getAttribute('lang'), 'nb');
  const sections = own(slides, 'section');
  assert.equal(sections.length, 3, 'a title section, then one per h2');
  assert.equal(sections[0].querySelector('h1').textContent, 'Harbour talk');
  assert.equal(sections[0].querySelector('p').textContent, 'Welcome aboard.');
  assert.equal(own(sections[1], 'section').length, 0, 'no h3: no vertical slides');
  // The list as the HTML writer writes one: its start, its nested list inside its item.
  assert.equal(sections[1].querySelector('ol').getAttribute('start'), '3');
  assert.equal(sections[1].querySelector('ol > li > ul > li').textContent, 'at noon');
  const stack = own(sections[2], 'section');
  assert.equal(stack.length, 2, 'the second holds two vertical slides');
  assert.deepEqual(stack.map((s) => s.querySelector('h3').textContent), ['Sail', 'Motor']);
  assert.equal(stack[0].querySelector('h2').textContent, 'Boats', 'the h2 opens its first vertical slide');
  // A notes block and a callout titled Notes are the speaker notes of their slide.
  assert.match(stack[0].querySelector('aside.notes').textContent, /Point at the north pier\./);
  assert.equal(stack[1].querySelector('aside.notes').textContent, 'Ask who has sailed.');
  assert.equal(doc.querySelectorAll('aside').length, 2);
  const code = stack[1].querySelector('pre > code');
  assert.equal(code.className, 'language-python');
  assert.ok(code.hasAttribute('data-trim'));
  assert.equal(code.textContent, 'speed = 5\nprint(speed)');
});

test('fragments makes each list item a fragment, and standalone a whole page loading a pinned reveal.js', () => {
  const doc = read(toRevealJs(DOC, { fragments: true }));
  const items = [...doc.querySelectorAll('li')];
  assert.equal(items.length, 3);
  assert.ok(items.every((li) => li.className === 'fragment'));
  assert.equal(read(toRevealJs(DOC)).querySelectorAll('.fragment').length, 0);
  const page = toRevealJs(DOC, { standalone: true });
  assert.ok(page.startsWith('<!doctype html>\n<html lang="nb">'), page.slice(0, 80));
  const whole = read(page);
  assert.equal(whole.title, 'Harbour talk');
  assert.equal(whole.querySelectorAll('.reveal > .slides > section').length, 3);
  const scripts = [...whole.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
  assert.ok(scripts.length >= 2 && scripts.every((src) => src.startsWith('https://cdn.jsdelivr.net/npm/reveal.js@5.1.0/')), scripts.join(' '));
  assert.match(page, /Reveal\.initialize\(/);
});

const HOSTILE = '<script>alert(1)</script> <img src=x onerror=y> & "q" \'a\' </section>';
/** A doc with `w` in every place a word can be: title, headings, paragraph, item, cell, alt, callout, code, notes and footnote. */
const placed = (w, lang = 'en') => ({
  title: `${w} title`,
  meta: { lang },
  blocks: [
    h(2, `${w} heading`),
    { type: 'paragraph', content: [t(`${w} paragraph`), t(`${w} link`, [{ type: 'link', href: 'javascript:alert(2)' }]), t(`${w} safe`, [{ type: 'link', href: 'https://example.com/' }])] },
    h(3, `${w} sub`),
    { type: 'list', items: [[t(`${w} item`)]] },
    { type: 'table', head: [[t(`${w} head`)]], rows: [[[t(`${w} cell`)]]] },
    { type: 'image', src: 'https://example.com/a.png', alt: `${w} alt` },
    { type: 'image', src: 'javascript:alert(3)', alt: `${w} unsafe` },
    { type: 'callout', tone: 'warning', title: `${w} callout`, content: [t(`${w} content`)] },
    { type: 'code', lang: `${w} lang`, value: `${w} code` },
    { type: 'callout', title: 'Notes', content: [t(`${w} notes`)] },
    { type: 'footnote', notes: [{ text: `${w} note` }] },
  ],
});

test('text holding <script>, </section>, & and quotes is escaped: shown as written, it makes no element or attribute', () => {
  const out = toRevealJs(placed(HOSTILE, 'en" onload="x'));
  const doc = read(out);
  assert.deepEqual(shape(doc), shape(read(toRevealJs(placed('plain words', 'no tag')))), 'the same elements and attributes as the doc with plain words');
  assert.equal(doc.querySelectorAll('script').length, 0);
  assert.deepEqual([...doc.querySelectorAll('img')].map((i) => i.getAttribute('src')), ['https://example.com/a.png'], 'only the safe image');
  assert.deepEqual([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href')), ['https://example.com/'], 'only the safe link');
  assert.doesNotMatch(out, /javascript:|onload|onerror=y>/);
  const text = doc.body.textContent;
  for (const place of ['title', 'heading', 'paragraph', 'link', 'safe', 'sub', 'item', 'head', 'cell', 'unsafe', 'callout', 'content', 'code', 'notes', 'note']) assert.ok(text.includes(`${HOSTILE} ${place}`), place);
  assert.equal(doc.querySelector('img').getAttribute('alt'), `${HOSTILE} alt`);
  // A language that is no language tag, and a code language that is no name, are not written.
  assert.equal(doc.querySelector('.slides').hasAttribute('lang'), false);
  assert.equal(doc.querySelector('pre > code').hasAttribute('class'), false);
});

test('a 2 MB doc of markup in headings, items and paragraphs is written in under 1 s of CPU, and parses', () => {
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 500) {
    blocks.push(h((i % 3) + 1, `${HOSTILE}${i}`), { type: 'list', ordered: true, items: [[t(HOSTILE)]] }, p(`${HOSTILE.repeat(3)} w${i}`));
  }
  const out = underBudget(1000, () => toRevealJs({ title: HOSTILE, blocks }));
  const doc = read(out);
  assert.equal(doc.querySelectorAll('h1, h2, h3').length, blocks.length / 3 + 1);
  assert.equal(doc.querySelectorAll('script, img').length, 0);
});
