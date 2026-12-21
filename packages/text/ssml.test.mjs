import assert from 'node:assert/strict';
import { test } from 'node:test';
// jsdom is the repo's HTML parser; its DOMParser reads XML too.
import { JSDOM } from 'jsdom';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toSsml } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const SSML = 'http://www.w3.org/2001/10/synthesis';

/** The SSML read as XML: its <speak> element; fails when it does not parse. */
function parse(xml) {
  const { DOMParser } = new JSDOM('').window;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  assert.equal(doc.getElementsByTagName('parsererror').length, 0, `parses as XML:\n${xml.slice(0, 2000)}`);
  assert.equal(doc.documentElement.localName, 'speak');
  assert.equal(doc.documentElement.namespaceURI, SSML);
  return doc.documentElement;
}
const all = (root, name) => [...root.getElementsByTagName(name)];
const texts = (root, name) => all(root, name).map((el) => el.textContent);
/** Each element as its name and its attributes' names, in order. */
const shape = (root) => all(root, '*').map((el) => `${el.localName}[${[...el.attributes].map((a) => a.name).join(' ')}]`);

const DOC = {
  title: 'Release notes',
  meta: { lang: 'nb-NO' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Install')] },
    { type: 'paragraph', content: [t('Read '), t('the guide', [{ type: 'link', href: 'https://example.com/guide' }]), t(' first. Then go on.')] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('Download it')], children: [{ type: 'list', items: [[t('the zip')]] }] }, [t('Unpack it')]] },
    { type: 'heading', level: 2, content: [t('Use')] },
    { type: 'code', lang: 'python', value: 'x = 1\ny = 2\nprint(x)\n' },
    { type: 'table', head: [[t('Name')], [t('Cost')]], rows: [[[t('pen')], [t('2')]], [[t('ink')], [t('3')]]] },
    { type: 'image', src: 'https://example.com/barn.png', alt: 'A red barn at noon' },
  ],
};

test('a doc with two headings, a numbered list, code, a table, an image and a link is SSML with pauses, emphasis, summaries and the alt', () => {
  const out = toSsml(DOC);
  const speak = parse(out);
  assert.equal(speak.getAttribute('xml:lang'), 'nb-NO');
  assert.equal(speak.getAttribute('version'), '1.1');
  // The title and each heading: strong emphasis, 600 ms before and 300 ms after.
  assert.deepEqual(texts(speak, 'emphasis'), ['Release notes', 'Install', 'Use']);
  assert.deepEqual(all(speak, 'emphasis').map((e) => e.getAttribute('level')), ['strong', 'strong', 'strong']);
  assert.equal((out.match(/<break time="600ms"\/><p><emphasis level="strong">/g) ?? []).length, 3);
  assert.equal((out.match(/<\/emphasis><\/p><break time="300ms"\/>/g) ?? []).length, 3);
  // Sentences as written; a link is its words, never its address.
  assert.ok(texts(speak, 'p').includes('Read the guide first. Then go on.'));
  assert.doesNotMatch(out, /example\.com/);
  // Each item a sentence, numbered from the list's start; the nested item after its own.
  assert.deepEqual(texts(speak, 's').slice(0, 3), ['3. Download it', 'the zip', '4. Unpack it']);
  assert.ok(texts(speak, 'p').includes('Code example in python, 3 lines.'));
  assert.deepEqual(texts(speak, 's').slice(3), ['Table with 2 rows and 2 columns.', 'Columns: Name, Cost.']);
  assert.doesNotMatch(out, /pen|ink|print/);
  assert.ok(texts(speak, 'p').includes('A red barn at noon'));
});

test('a callout, a checklist, an equation and footnotes read as speech', () => {
  const speak = parse(toSsml([
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Copy the folder.')], slots: { body: [{ type: 'paragraph', text: 'Then run it.' }] } },
    { type: 'list', task: true, items: [{ content: [t('Write tests')], checked: true }, { content: [t('Ship')] }] },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'paragraph', content: [t('Loam[1] holds.')] },
    { type: 'footnote', notes: [{ text: 'Kept by hand.' }, { text: '' }, { text: 'Measured.' }] },
  ]));
  assert.deepEqual(texts(speak, 's'), ['Warning — Back up first.', 'Copy the folder.', 'Done: Write tests', 'To do: Ship', '1. Kept by hand.', '3. Measured.']);
  assert.ok(texts(speak, 'p').includes('Then run it.') && texts(speak, 'p').includes('E = mc²'));
  // With no meta.lang, the language speech services ask for.
  assert.equal(speak.getAttribute('xml:lang'), 'en-US');
});

const HOSTILE = '<break time="9s"/> & <audio src="https://evil.example/a.mp3"/> "q" \'a\' ]]>\u0001end';
/** A doc with `w` in every place a word can be: title, heading, paragraph, item, table head, alt, callout title, code language and footnote. */
const placed = (w, lang = 'en') => ({
  title: `${w} title`,
  meta: { lang },
  blocks: [
    { type: 'heading', level: 1, content: [t(`${w} heading`)] },
    { type: 'paragraph', content: [t(`${w} paragraph`), t(w, [{ type: 'link', href: 'https://example.com/' }])] },
    { type: 'list', ordered: true, items: [[t(`${w} item`)]] },
    { type: 'table', head: [[t(`${w} head`)]], rows: [[[t(w)]]] },
    { type: 'image', src: 'https://example.com/a.png', alt: `${w} alt` },
    { type: 'callout', tone: 'info', title: `${w} callout`, content: [t(w)] },
    { type: 'code', lang: `${w} lang`, value: w },
    { type: 'footnote', notes: [{ text: `${w} note` }] },
  ],
});

test('text holding <break/>, & and quotes is escaped: it is said as written and makes no element or attribute', () => {
  const out = toSsml(placed(HOSTILE, 'en" onload="x'));
  const speak = parse(out);
  assert.deepEqual(shape(speak), shape(parse(toSsml(placed('plain words')))), 'the same elements and attributes as the doc with plain words');
  assert.deepEqual(all(speak, 'break').map((b) => b.getAttribute('time')), ['600ms', '300ms', '600ms', '300ms'], 'only its own pauses');
  assert.equal(all(speak, 'audio').length, 0);
  const said = HOSTILE.replace('\u0001', '');
  for (const place of ['title', 'heading', 'paragraph', 'item', 'head', 'alt', 'callout', 'lang', 'note']) assert.ok(speak.textContent.includes(`${said} ${place}`), place);
  // A language that is no language tag is not written: the default stands.
  assert.equal(speak.getAttribute('xml:lang'), 'en-US');
  assert.doesNotMatch(out, /onload|[\u0001]/);
});

test('a 2 MB doc of markup in headings, items and paragraphs is written in under 1 s of CPU, and parses', () => {
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 500) {
    blocks.push({ type: 'heading', level: (i % 6) + 1, content: [t(`${HOSTILE}${i}`)] }, { type: 'list', ordered: true, items: [[t(HOSTILE)]] }, { type: 'paragraph', content: [t(`${HOSTILE.repeat(3)} w${i}`)] });
  }
  const out = underBudget(1000, () => toSsml({ title: HOSTILE, blocks }));
  const speak = parse(out);
  assert.equal(all(speak, 'emphasis').length, blocks.length / 3 + 1);
  assert.equal(all(speak, 'audio').length, 0);
});

test('code, a code tab and a diff holding a long run of line ends are written in linear time, their last line ends cut', () => {
  const N = 100_000;
  const speak = (b) => `<speak version="1.1" xmlns="${SSML}" xml:lang="en-US">\n${b}\n</speak>\n`;
  // A run of line ends with no end of the source after it: /\n+$/ tried each of them as a start.
  const run = `a${'\n'.repeat(N)}x`;
  assert.equal(underBudget(250, () => toSsml({ title: '', blocks: [{ type: 'code', lang: 'js', value: run }] })), speak(`<p>Code example in js, ${N + 1} lines.</p>`));
  assert.equal(underBudget(250, () => toSsml({ title: '', blocks: [{ type: 'code-tabs', tabs: [{ label: 'T', language: 'sh', value: run }] }] })), speak(`<p>T</p>\n<p>Code example in sh, ${N + 1} lines.</p>`));
  assert.equal(underBudget(250, () => toSsml({ title: '', blocks: [{ type: 'diff', file: 'f', diff: run }] })), speak(`<p>f</p>\n<p>Changes, ${N + 1} lines.</p>`));
  // In a list, the code's words are read back out of its tags.
  assert.equal(underBudget(250, () => toSsml({ title: '', blocks: [{ type: 'list', items: [{ content: [t('i')], children: [{ type: 'code', value: run }] }] }] })), speak(`<p><s>i</s><s>Code example, ${N + 1} lines.</s></p>`));
  // The line ends at the end go, the rest stays as written.
  assert.equal(underBudget(250, () => toSsml({ title: '', blocks: [{ type: 'code', value: `${run}${'\n'.repeat(N)}` }] })), speak(`<p>Code example, ${N + 1} lines.</p>`));
});

test('code whose last line ends are cut reads as replace(/\\n+$/) read it, on short sources too', () => {
  const lines = (value) => toSsml({ title: '', blocks: [{ type: 'code', value }] }).match(/<p>([^<]*)<\/p>/)?.[1] ?? '';
  assert.equal(lines(''), '');
  assert.equal(lines('\n'), '');
  assert.equal(lines('\n\n\n'), '');
  assert.equal(lines('a\n'), 'Code example, 1 line.');
  assert.equal(lines('a\n\n'), 'Code example, 1 line.');
  assert.equal(lines('\na'), 'Code example, 2 lines.');
  // \r is no \n: a \r\n end keeps its \r, and the line before it stays a line.
  assert.equal(lines('a\r\n'), 'Code example, 1 line.');
  assert.equal(lines('a\r\n\r\n'), 'Code example, 2 lines.');
  assert.equal(lines('a\n\r'), 'Code example, 2 lines.');
  // U+2028 and U+2029 are no \n either.
  assert.equal(lines('a \n'), 'Code example, 1 line.');
  assert.equal(lines('a\n '), 'Code example, 2 lines.');
});
