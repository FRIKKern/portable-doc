// The page and the email show the same outline. A doc reaches HTML two ways: the React renderer
// (@portable-doc/react, with the field and embed blocks and heading anchors, as render --format
// html writes it) and the email writer (toEmailHtml, email-html.js). Each is tested alone, so they
// can drift: a heading the page shows that the email leaves out, a link the email keeps as words,
// an image whose alt differs. Here every golden and shared case (fixtures/), and this test's own
// cases, is written both ways, each read with parse5 (jsdom's HTML parser, the repo's HTML reader),
// and three lists compared in order: headings (level and words), links (address and words, an
// in-page #link as the heading it reaches) and images (src and alt). A difference meant to be is
// in INTENDED, one the email writer owes still in GAPS, each with why; each row must hold for a
// case in this run. Anything else fails, naming the case and the first item that differs. Styles,
// web fonts and the block shapes around these items (tabs, embeds) are not compared here. The
// React renderer is @portable-doc/react's built dist: the root test run builds it first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parseFragment } from 'parse5';
import { renderPortableDocument } from '@portable-doc/react';
import { embedBlocks } from '@portable-doc/react/embed';
import { fieldBlocks } from '@portable-doc/react/field-blocks';
import { validate } from '@portable-doc/validate';
import { movedOut } from '../../scripts/lib/app-pack-types.mjs';
import { readBlockSchema } from '../validate/spec-schema.js';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toEmailHtml } from './index.js';
import { isMap } from './util.js';

const WEB = /^https?:/i;
const SENT = /^(?:https?|mailto):/i;

// What the email leaves out of the page on purpose, each with why. `page` picks the page's items it
// covers; `within`, the page's block (its class) whose items it covers. The email holds none of them,
// but a `both` row's, which covers the email's items too.
const INTENDED = [
  { what: 'an in-page link', why: 'a mail has no heading anchors for a #link to reach, and the email links only http, https and mailto (emailHref): the link is its words', page: (x) => x.list === 'links' && x.href.startsWith('#') },
  { what: 'a link off the web', why: 'a mail app opens only http, https and mailto: a relative path has no page to start from and a tel: link may not dial, so the link is its words', page: (x) => x.list === 'links' && !SENT.test(x.href) },
  { what: 'an image off the web', why: "a mail reader loads only a web image: a path's image is its alt, as a paragraph", page: (x) => x.list === 'images' && !WEB.test(x.src) },
  // On both sides: a heading with no words is in no outline.
  { what: 'a heading with no words', why: 'the page writes one as an empty <h2>; the email leaves it out, or keeps one of spaces; outline --json lists neither, so neither side is held to it', page: (x) => x.list === 'headings' && x.words === '', both: true },
  { what: 'a table of contents', why: 'its links go to heading anchors a mail does not have, so the email shows the list as text; the headings it lists are compared where they stand', within: 'bp-toc' },
];
// What the email writer does not write yet, each with why: the page's items it covers, as in INTENDED.
const GAPS = [
  { what: 'a card', why: 'the email shows the card as text, without a clickable action or an inline image', within: 'bp-card' },
  { what: 'a field block', why: 'the email shows a field image as its label and address in text', within: 'bp-field', types: ['field-image'] },
  { what: 'a lineage', why: 'the email shows the lineage as text, without clickable source links', within: 'bp-lineage' },
  { what: 'a heading at level 4 to 6', why: "the page's heading is the twin of Barkpark's (compose.ex), which writes h1 to h3 and any other level as h2; the email keeps h4 to h6, the same words", level: true },
];
// A row about block types Barkpark moved to an app pack (its `types`, scripts/lib/app-pack-types.mjs) holds only
// while the spec has one of them: after the split no case holds such a block, so no case needs the row.
const SPEC = readBlockSchema();
const ROWS = [...INTENDED, ...GAPS].filter((r) => !r.types?.every((type) => movedOut(type, SPEC)));

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const linked = (value, href) => t(value, [{ type: 'link', attrs: { href } }]);
// Each intended difference the shared cases may not hold, and the email's action link.
const OWN = {
  'an in-page link, a relative one, a tel: one and a web one': [
    { type: 'heading', level: 2, content: [t('Sowing seeds')] },
    { type: 'paragraph', content: [t('See '), linked('the sowing part', '#sowing-seeds'), t(', the '), linked('start page', '/guide/start'), t(', '), linked('call the desk', 'tel:+4712345678'), t(' or '), linked('the farm', 'https://example.com/farm')] },
  ],
  'an image at a path and one on the web': [{ type: 'image', src: 'pics/barn.png', alt: 'The barn' }, { type: 'image', src: 'https://example.com/field.png', alt: 'The field' }],
  'an action on the web and one that dials': [{ type: 'action', label: 'Book a visit', href: 'https://example.com/book' }, { type: 'action', label: 'Ring us', href: 'tel:+4712345678' }],
};

/** Each golden, shared case and own case as [where, blocks]. */
async function allDocs() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; the writers owe their outline only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) docs.push([`${folder} ${name}`, blocks]);
  for (const [name, blocks] of Object.entries(OWN)) {
    assert.ok(validate({ blocks }).ok, name);
    docs.push([`this test: ${name}`, blocks]);
  }
  return docs;
}

const page = (blocks) => renderPortableDocument(blocks, { blocks: { ...fieldBlocks, ...embedBlocks() }, headingIds: true });

/* ── an HTML outline ── */

const attr = (n, k) => n.attrs?.find((a) => a.name === k)?.value;
const textOf = (n) => (n.nodeName === '#text' ? n.value : (n.childNodes ?? []).map(textOf).join(''));
const norm = (s) => s.replace(/[\s ]+/g, ' ').trim();
const BLOCK_CLASSES = new Set(ROWS.map((r) => r.within).filter(Boolean));

/** `html`'s headings, links and images in order, each with the row-named block it sits in (or ''); an in-page link names the heading it reaches. */
function outlineOf(html) {
  const items = [];
  const anchors = new Map();
  const walk = (n, within) => {
    const own = (attr(n, 'class') ?? '').split(/\s+/).find((c) => BLOCK_CLASSES.has(c));
    const inside = within || own || '';
    const level = /^h([1-6])$/.exec(n.nodeName);
    if (level) {
      const heading = { list: 'headings', level: Number(level[1]), words: norm(textOf(n)), within: inside };
      if (attr(n, 'id')) anchors.set(attr(n, 'id'), heading);
      items.push(heading);
    }
    if (n.nodeName === 'a' && attr(n, 'href') !== undefined) items.push({ list: 'links', href: attr(n, 'href'), words: norm(textOf(n)), within: inside });
    if (n.nodeName === 'img') items.push({ list: 'images', src: attr(n, 'src') ?? '', alt: attr(n, 'alt') ?? '', within: inside });
    for (const c of n.content?.childNodes ?? n.childNodes ?? []) walk(c, inside);
  };
  walk(parseFragment(html), '');
  for (const x of items) if (x.list === 'links' && x.href.startsWith('#') && anchors.has(x.href.slice(1))) x.reaches = anchors.get(x.href.slice(1)).words;
  return items;
}

const show = (x) =>
  x.list === 'headings' ? `h${x.level} "${x.words}"` : x.list === 'links' ? `link "${x.words}" to ${x.reaches === undefined ? x.href : `the heading "${x.reaches}"`}` : `image ${x.src} "${x.alt}"`;
const same = (a, b) => show(a) === show(b);
const levelRow = ROWS.find((r) => r.level);

/** The first item of each list that differs between the page's and the email's outline, as a sentence naming `where`; `used` gains each row that excused an item. */
function differences(where, pageItems, emailItems, used = new Set()) {
  // A block the email leaves out covers all it holds, before any rule for one kind of item.
  const excuse = (x) => ROWS.find((r) => r.within && x.within === r.within) ?? ROWS.find((r) => r.page && r.page(x));
  const out = [];
  for (const x of emailItems) {
    const row = ROWS.find((r) => r.page && r.page(x));
    if (row && !row.both) out.push(`${where}: the email holds ${show(x)}, which "${row.what}" says it leaves out`);
  }
  for (const list of ['headings', 'links', 'images']) {
    const kept = [];
    for (const x of pageItems.filter((y) => y.list === list)) {
      const row = excuse(x);
      if (row) used.add(row);
      else kept.push(x);
    }
    const mail = emailItems.filter((y) => y.list === list && !ROWS.some((r) => r.both && r.page(y)));
    for (let i = 0; i < Math.max(kept.length, mail.length); i++) {
      const [a, b] = [kept[i], mail[i]];
      if (a && b && list === 'headings' && a.level === 2 && b.level >= 4 && a.words === b.words) {
        used.add(levelRow);
        continue;
      }
      if (a && b && same(a, b)) continue;
      out.push(`${where}: ${list} differ at item ${i + 1}: the page has ${a ? show(a) : 'nothing'}, the email ${b ? show(b) : 'nothing'}`);
      break;
    }
  }
  return out;
}

test('every golden and shared case gives the same headings, links and images from the React renderer and the email writer, or a listed difference', async () => {
  const docs = await allDocs();
  // No skip-pass (Z8): the cases hold each list in the email too.
  assert.ok(docs.length > 300, `${docs.length} docs`);
  for (const r of ROWS) assert.ok(r.why.trim().length > 30 && (r.within || r.page || r.level), `a row with no why or no mapping: ${r.what}`);
  const used = new Set();
  const wrong = [];
  const seen = { headings: 0, links: 0, images: 0 };
  for (const [where, blocks] of docs) {
    const [p, e] = [outlineOf(page(blocks)), outlineOf(toEmailHtml(blocks))];
    for (const x of e) seen[x.list]++;
    for (const d of differences(where, p, e, used)) wrong.push(d);
  }
  for (const [list, n] of Object.entries(seen)) assert.ok(n > 0, `the email shows no ${list} in any case`);
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} cases differ`);
  assert.deepEqual(ROWS.filter((r) => !used.has(r)).map((r) => r.what), [], 'rows no case needs: take them out');
});

test('a heading dropped from one side, or an alt changed, fails naming the case and the item', () => {
  const blocks = [{ type: 'heading', level: 1, content: [t('Garden guide')] }, { type: 'heading', level: 2, content: [t('Watering')] }, { type: 'image', src: 'https://example.com/can.png', alt: 'A can' }];
  const [p, e] = [outlineOf(page(blocks)), outlineOf(toEmailHtml(blocks))];
  assert.deepEqual(differences('the garden doc', p, e), []);
  const dropped = differences('the garden doc', p, e.filter((x) => x.words !== 'Watering'));
  assert.deepEqual(dropped, ['the garden doc: headings differ at item 2: the page has h2 "Watering", the email nothing']);
  const pageDropped = differences('the garden doc', p.filter((x) => x.words !== 'Garden guide'), e);
  assert.deepEqual(pageDropped, ['the garden doc: headings differ at item 1: the page has h2 "Watering", the email h1 "Garden guide"']);
  const alt = differences('the garden doc', p, e.map((x) => (x.list === 'images' ? { ...x, alt: 'A bucket' } : x)));
  assert.deepEqual(alt, ['the garden doc: images differ at item 1: the page has image https://example.com/can.png "A can", the email image https://example.com/can.png "A bucket"']);
});
