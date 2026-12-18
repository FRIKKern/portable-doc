// toDita writes a doc as a DITA topic: an id from the title, a shortdesc, sections by heading,
// lists, steps, tables, code, notes, figures and footnotes, every piece of the doc's text escaped
// for XML. A small XML reader below parses each output, so markup a word made would fail to parse
// or show up as an element.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toDita } from './index.js';

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => {
  assert.doesNotMatch(s.replace(/&(?:amp|lt|gt|quot|apos|#\d+);/g, ''), /[<&]/, `a bare < or & in ${s}`);
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e) => ENTITY[e] ?? String.fromCodePoint(Number(e.slice(1))));
};
// A start tag, an end tag, an empty tag or text; anything else is no XML.
const TOKEN = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/y;
/** The one root element of a DITA topic, as { name, attrs, children }: tags closed in order, text and attributes unescaped. */
function parse(xml) {
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE topic PUBLIC "-//OASIS//DTD DITA Topic//EN" "topic.dtd">\n';
  assert.ok(xml.startsWith(head), 'the XML declaration and the topic DOCTYPE');
  const body = xml.slice(head.length);
  const doc = { children: [] };
  const open = [doc];
  for (let at = 0; at < body.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(body);
    assert.ok(m, `not XML at ${body.slice(at, at + 40)}`);
    const [, close, name, attrs, empty, chars] = m;
    if (chars !== undefined) open.at(-1).children.push(unescape(chars));
    else if (close) assert.equal(open.pop().name, name, 'tags close in order');
    else {
      const el = { name, attrs: Object.fromEntries([...attrs.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unescape(v)])), children: [] };
      open.at(-1).children.push(el);
      if (!empty) open.push(el);
    }
  }
  assert.equal(open.length, 1, 'every element closed');
  assert.deepEqual(doc.children.filter((c) => typeof c === 'string' && c.trim() !== ''), [], 'no text outside the root');
  const roots = doc.children.filter((c) => typeof c !== 'string');
  assert.equal(roots.length, 1, 'one root');
  return roots[0];
}
const kids = (el) => el.children.filter((c) => typeof c !== 'string');
/** Every element named `name` in `el`, `el` too, in document order. */
const all = (el, name) => [...(el.name === name ? [el] : []), ...kids(el).flatMap((c) => all(c, name))];
const textOf = (el) => (typeof el === 'string' ? el : el.children.map(textOf).join(''));

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value, id) => ({ type: 'heading', level, content: [t(value)], ...(id ? { id } : {}) });

const DOC = {
  title: 'Harbour guide',
  meta: { lang: 'nb' },
  blocks: [
    p(t('Read this first.[1]')),
    h(2, 'Tides', 'tides'),
    p(t('See '), t('the moorings', [{ type: 'link', href: '#moorings' }]), t(', '), t('bold', ['bold']), t(' and '), t('the chart', [{ type: 'link', href: 'https://example.com/chart' }]), t('.[1]')),
    h(3, 'Moorings', 'moorings'),
    { type: 'list', ordered: true, items: [{ content: [t('Rope')], children: [{ type: 'list', task: true, items: [{ content: [t('Coiled')], checked: true }, { content: [t('Dry')] }] }] }, [t('Fenders')]] },
    { type: 'table', head: [[t('Pier')], [t('Depth')]], rows: [[[t('North')], [t('4 m')]]] },
    { type: 'code', lang: 'sh', value: 'tide --at 06:00 && echo "<ok>"\n' },
    h(2, 'Weather', 'weather'),
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Check the forecast.')] },
    { type: 'figure', caption: 'The north pier', child: { type: 'image', src: 'pier.png', alt: 'A long pier', width: 300 } },
    { type: 'footnote', notes: [{ text: 'Tide tables are local.' }] },
  ],
};

test('a doc with a title, two sections, a list, a table, code, a warning, a figure and a footnote writes a DITA topic that parses', () => {
  const out = toDita(DOC);
  const topic = parse(out);
  assert.deepEqual([topic.name, topic.attrs.id, topic.attrs['xml:lang']], ['topic', 'harbour-guide', 'nb']);
  assert.deepEqual(kids(topic).map((c) => c.name), ['title', 'shortdesc', 'body']);
  assert.equal(textOf(kids(topic)[0]), 'Harbour guide');
  // The excerpt, its footnote marker left out.
  assert.match(textOf(kids(topic)[1]), /^Read this first\. See the moorings, bold and the chart\./);
  // Each h2 a section with its id; the h3 inside one a bold <p>, its id kept.
  const sections = kids(kids(topic)[2]).filter((c) => c.name === 'section');
  assert.deepEqual(sections.map((s) => [s.attrs.id, textOf(kids(s)[0])]), [['tides', 'Tides'], ['weather', 'Weather']]);
  const [moorings] = all(sections[0], 'p').filter((el) => el.attrs.outputclass === 'h3');
  assert.deepEqual([moorings.attrs.id, kids(moorings)[0].name, textOf(moorings)], ['moorings', 'b', 'Moorings']);
  // Links: to a section of the topic, then to the web.
  assert.deepEqual(all(topic, 'xref').filter((x) => x.attrs.type !== 'fn').map((x) => [x.attrs.href, x.attrs.scope, textOf(x)]), [['#harbour-guide/moorings', undefined, 'the moorings'], ['https://example.com/chart', 'external', 'the chart']]);
  assert.deepEqual(all(topic, 'b').slice(0, 1).map(textOf), ['bold']);
  // An <ol> holding a checklist, one item checked.
  const [ol] = all(topic, 'ol');
  const [checklist] = all(ol, 'ul');
  assert.deepEqual([checklist.attrs.outputclass, ...kids(checklist).map((li) => li.attrs.outputclass)], ['checklist', 'checked', 'unchecked']);
  assert.deepEqual(kids(ol).map((li) => textOf(kids(li)[0])), ['Rope', 'Fenders']);
  // The table's head row in <thead>.
  const [table] = all(topic, 'table');
  assert.equal(all(table, 'tgroup')[0].attrs.cols, '2');
  assert.deepEqual(all(all(table, 'thead')[0], 'entry').map(textOf), ['Pier', 'Depth']);
  assert.deepEqual(all(all(table, 'tbody')[0], 'entry').map(textOf), ['North', '4 m']);
  const [codeblock] = all(topic, 'codeblock');
  assert.deepEqual([codeblock.attrs.outputclass, textOf(codeblock)], ['language-sh', 'tide --at 06:00 && echo "<ok>"']);
  // The warning: its title a <b> lead before its words.
  const [note] = all(topic, 'note');
  assert.equal(note.attrs.type, 'warning');
  assert.deepEqual([kids(kids(note)[0])[0].name, textOf(kids(note)[0])], ['b', 'Back up first Check the forecast.']);
  const [fig] = all(topic, 'fig');
  assert.equal(textOf(kids(fig)[0]), 'The north pier');
  assert.deepEqual(all(fig, 'image')[0].attrs, { href: 'pier.png', width: '300px', placement: 'break' });
  assert.equal(textOf(all(fig, 'alt')[0]), 'A long pier');
  // The note at its first marker, an <xref type="fn"> at the next; the footnote block writes nothing more.
  const [fn] = all(topic, 'fn');
  assert.deepEqual([fn.attrs.id, textOf(fn)], ['fn-1', 'Tide tables are local.']);
  assert.deepEqual(all(topic, 'xref').filter((x) => x.attrs.type === 'fn').map((x) => x.attrs.href), ['#harbour-guide/fn-1']);
  assert.equal(out.split('Tide tables are local.').length, 2, 'the note once');
});

test('a doc of steps writes them as an <ol> of <li>, each step\'s title a <p> over its blocks', () => {
  const doc = { title: '1 Pump', blocks: [{ type: 'steps', steps: [{ title: 'Open the valve', blocks: [p(t('Slowly.'))] }, { title: 'Fill the tank' }, { title: '' }] }] };
  const topic = parse(toDita(doc));
  assert.equal(topic.attrs.id, 'topic-1-pump', 'an id opens with a letter');
  const [ol] = all(topic, 'ol');
  assert.equal(ol.attrs.outputclass, 'steps');
  assert.deepEqual(kids(ol).map((li) => kids(li).map((c) => [c.name, textOf(c)])), [[['p', 'Open the valve'], ['p', 'Slowly.']], [['p', 'Fill the tank']]]);
  // A bare list of blocks has no title words and no shortdesc.
  assert.deepEqual(kids(parse(toDita([p(t('one'))]))).map((c) => c.name), ['title', 'body']);
});

test('text holding <, & and ]]>, and quotes in an address, a title and an alt, are escaped: no word makes an element', () => {
  const words = 'a < b & c ]]> d <p>e</p> &amp; "f"';
  const out = toDita({ title: words, meta: { lang: 'en" onload="x' }, blocks: [
    h(2, words, 'x" y'),
    p(t(words), t('link', [{ type: 'link', href: 'https://example.com/?a=1&b="2"' }])),
    { type: 'callout', tone: 'tip', title: words, content: [t(words)] },
    { type: 'image', src: 'https://example.com/a.png', alt: words },
    { type: 'image', src: 'javascript:alert(1)', alt: 'unsafe' },
    { type: 'code', lang: 'x" y', value: words },
  ] });
  assert.ok(out.includes('a &lt; b &amp; c ]]&gt; d &lt;p&gt;e&lt;/p&gt; &amp;amp; &quot;f&quot;'), out);
  const topic = parse(out);
  assert.equal(topic.attrs['xml:lang'], undefined, 'a language that is no tag is left out');
  assert.equal(all(topic, 'section')[0].attrs.id, undefined, 'an id that is no XML name is left out');
  for (const name of ['title', 'alt', 'codeblock', 'b']) assert.ok(all(topic, name).some((el) => textOf(el) === words), name);
  assert.ok(all(topic, 'p').some((el) => textOf(el) === `${words}link`), 'p');
  assert.equal(all(topic, 'xref')[0].attrs.href, 'https://example.com/?a=1&b="2"');
  assert.deepEqual(all(topic, 'image').map((i) => i.attrs.href), ['https://example.com/a.png']);
  assert.doesNotMatch(out, /javascript:/);
  assert.deepEqual(all(all(topic, 'body')[0], 'p').filter((el) => kids(el).length && el.attrs.outputclass === undefined).map((el) => kids(el).map((c) => c.name)), [['xref'], ['b']], 'the only elements in a paragraph are the link and the note title');
});

test('a 2 MB doc of markup, every heading level and footnote markers is written in under 1 s of CPU, and parses', () => {
  const evil = '<x a="1"> & ]]> "q" [1] ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 150) blocks.push(h((i % 6) + 1, `${evil}${i}`, `s${i}`), p(t(`${evil.repeat(3)} w${i}`)));
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toDita({ title: evil, blocks }));
  const topic = parse(out);
  // Each h1 opens a section; h2 to h6 inside it are bold paragraphs.
  assert.equal(all(topic, 'section').length, Math.ceil((blocks.length - 1) / 12));
  assert.equal(all(topic, 'fn').length, 1);
});

test('a heading or alt holding a long run of spaces is put on one line in linear time, its words unchanged', () => {
  // /\s*\n\s*/ tried every start in a run with no line break, quadratic: seconds for these runs on its own.
  const run = ' '.repeat(100_000);
  const doc = { title: 'Run', blocks: [{ type: 'h1', text: `a${run}b \n c` }, { type: 'image', src: 'https://example.com/a.png', alt: `x${run}y` }] };
  const out = underBudget(500, () => toDita(doc));
  assert.equal(out, [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE topic PUBLIC "-//OASIS//DTD DITA Topic//EN" "topic.dtd">',
    '<topic id="run">',
    '<title>Run</title>',
    '<body>',
    `<section><title>a${run}b c</title>`,
    `<image href="https://example.com/a.png" placement="break"><alt>x${run}y</alt></image>`,
    '</section>',
    '</body>',
    '</topic>',
    '',
  ].join('\n'));
});

test('code, a code tab or a diff holding a long run of line ends is written in linear time, its lines unchanged', () => {
  // /\n+$/ tried again from each line end of a run that something follows, quadratic: seconds for these runs on its own.
  const run = '\n'.repeat(50_000);
  const doc = {
    title: 'Run',
    blocks: [
      { type: 'code', lang: 'js', code: `a${run}b${run}` },
      { type: 'code-tabs', tabs: [{ label: 'T', code: `c${run}d\r\n${run}` }] },
      { type: 'diff', diff: `+e${run}-f${run}` },
    ],
  };
  const out = underBudget(250, () => toDita(doc));
  assert.equal(out, [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE topic PUBLIC "-//OASIS//DTD DITA Topic//EN" "topic.dtd">',
    '<topic id="run">',
    '<title>Run</title>',
    '<body>',
    `<codeblock outputclass="language-js">a${run}b</codeblock>`,
    '<p><b>T</b></p>',
    `<codeblock>c${run}d&#13;</codeblock>`,
    `<codeblock outputclass="language-diff">+e${run}-f</codeblock>`,
    '</body>',
    '</topic>',
    '',
  ].join('\n'));
});

test('code cut of its closing line ends reads as /\\n+$/ cut it: only \\n goes, \\r and line separators stay', () => {
  const sources = ['', '\n', '\n\n\n', 'x', 'x\n', 'x\n\n', '\r\n', 'x\r\n\r\n', 'x\n\r', 'x \n', 'x ', ' \n', 'a\n\nb'];
  for (const source of sources) {
    const old = source.replace(/\n+$/, '');
    const want = old.trim() === '' ? '<body/>' : `<body>\n<codeblock>${old.replaceAll('\r', '&#13;')}</codeblock>\n</body>`;
    assert.equal(toDita([{ type: 'code', code: source }]).split('\n').slice(4, -2).join('\n'), want, JSON.stringify(source));
  }
});
