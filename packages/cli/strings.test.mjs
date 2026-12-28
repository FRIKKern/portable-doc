import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-strings-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const at = (name) => path.join(tmp, name);

const link = { type: 'link', attrs: { href: 'https://example.com/map' } };
const doc = {
  title: 'Welcome',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: [{ type: 'text', value: 'Before you start' }] },
    {
      id: 'intro',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Bring a ' },
        { type: 'strong', children: [{ type: 'text', value: 'warm coat' }] },
        { type: 'text', value: ' and read ' },
        { type: 'text', value: 'the map', marks: [link] },
        { type: 'text', value: '.' },
      ],
    },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: [{ type: 'text', value: 'Water' }] }, { content: [{ type: 'text', value: 'Snacks' }] }] },
    { id: 'view', type: 'figure', caption: 'The view.', child: { id: 'view-image', type: 'image', src: 'https://example.com/view.jpg', alt: 'A valley' } },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run extract' },
  ],
};
fs.writeFileSync(at('guide.json'), JSON.stringify(doc));

// The nb words for each unit, placeholders written {n}…{/n}; /blocks/2/items/1/content is left untranslated.
const nb = {
  '/title': 'Velkommen',
  '/blocks/0/content': 'Før du begynner',
  '/blocks/1/content': 'Ta med {1}varm jakke{/1} og les {2}kartet{/2}.',
  '/blocks/2/items/0/content': 'Vann',
  '/blocks/3/caption': 'Utsikten.',
  '/blocks/3/child/alt': 'En dal',
};

const translated = structuredClone(doc);
translated.title = 'Velkommen';
translated.meta.lang = 'nb';
translated.blocks[0].content = [{ type: 'text', value: 'Før du begynner' }];
translated.blocks[1].content = [
  { type: 'text', value: 'Ta med ' },
  { type: 'strong', children: [{ type: 'text', value: 'varm jakke' }] },
  { type: 'text', value: ' og les ' },
  { type: 'text', value: 'kartet', marks: [link] },
  { type: 'text', value: '.' },
];
translated.blocks[2].items[0].content = [{ type: 'text', value: 'Vann' }];
translated.blocks[3].caption = 'Utsikten.';
translated.blocks[3].child.alt = 'En dal';

test('strings export writes XLIFF 2.0 units by pointer; import of the filled file gives the translated doc with marks and links in place', async () => {
  const out = await call(['strings', 'export', at('guide.json'), '--to', 'nb', '-o', at('guide.nb.xlf')]);
  assert.equal(out.status, 0, out.stderr);
  const xlf = fs.readFileSync(at('guide.nb.xlf'), 'utf8');
  assert.match(xlf, /<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en" trgLang="nb">/);
  assert.match(xlf, /<unit id="u3" name="\/blocks\/1\/content">\n {6}<notes><note category="type">paragraph<\/note><\/notes>/);
  assert.match(xlf, /<source>Bring a <pc id="1">warm coat<\/pc> and read <pc id="2">the map<\/pc>.<\/source>/);
  assert.equal([...xlf.matchAll(/<unit /g)].length, 7, 'code blocks are left out');
  assert.doesNotMatch(xlf, /npm run extract/);

  const filled = xlf.replace(/(<unit [^>]*name="([^"]+)">[\s\S]*?<\/source>)/g, (all, head, name) =>
    nb[name] === undefined ? all : `${head}<target>${nb[name].replace(/\{(\d+)\}/g, '<pc id="$1">').replace(/\{\/\d+\}/g, '</pc>')}</target>`);
  fs.writeFileSync(at('filled.xlf'), filled);
  const back = await call(['strings', 'import', at('guide.json'), at('filled.xlf'), '-o', at('guide.nb.json')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, 'untranslated: /blocks/2/items/1/content, source words kept\n');
  assert.deepEqual(JSON.parse(fs.readFileSync(at('guide.nb.json'), 'utf8')), translated);
});

test('strings export --format po writes msgctxt by pointer; import of the filled PO gives the same doc, and a missing unit keeps the source', async () => {
  const out = await call(['strings', 'export', at('guide.json'), '--to', 'nb', '--format', 'po']);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /"Language: nb\\n"/);
  assert.match(out.stdout, /\n#\. paragraph\nmsgctxt "\/blocks\/1\/content"\nmsgid "Bring a <1>warm coat<\/1> and read <2>the map<\/2>."\nmsgstr ""\n/);

  const filled = out.stdout.replace(/msgctxt "([^"]+)"\nmsgid (".*")\nmsgstr ""/g, (all, name, id) =>
    nb[name] === undefined ? all : `msgctxt "${name}"\nmsgid ${id}\nmsgstr "${nb[name].replace(/\{(\/?\d+)\}/g, '<$1>')}"`);
  fs.writeFileSync(at('filled.po'), filled);
  const back = await call(['strings', 'import', at('guide.json'), at('filled.po')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, 'untranslated: /blocks/2/items/1/content, source words kept\n');
  assert.deepEqual(JSON.parse(back.stdout), translated);
});

test('strings import keeps the source for bad placeholders and a changed source, and lists both', async () => {
  const po = (target) => `msgid ""\nmsgstr "Language: nb\\n"\n\nmsgctxt "/blocks/1/content"\nmsgid "Bring a <1>warm coat</1> and read <2>the map</2>."\nmsgstr "${target}"\n\nmsgctxt "/title"\nmsgid "Hello"\nmsgstr "Hei"\n`;
  fs.writeFileSync(at('bad.po'), po('Ta med <1>varm jakke og les <3/>.'));
  const back = await call(['strings', 'import', at('guide.json'), at('bad.po')]);
  assert.equal(back.status, 0, back.stderr);
  assert.match(back.stderr, /^bad: \/blocks\/1\/content: placeholder 3 is not in the source; source words kept$/m);
  assert.match(back.stderr, /^stale: \/title, its source changed since export; export again$/m);
  const result = JSON.parse(back.stdout);
  assert.deepEqual(result.blocks[1], doc.blocks[1]);
  assert.equal(result.title, 'Welcome');
  assert.equal(result.meta.lang, 'nb');

  const usage = await call(['strings', 'export', at('guide.json')]);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /export needs --to <lang>/);
});

test('strings export leaves a filetree block out: its file names are not words to translate', async () => {
  const tree = { title: 'Layout', meta: { lang: 'en' }, blocks: [{ id: 'files', type: 'filetree', text: 'src/\n├── index.js\n└── words.js' }] };
  fs.writeFileSync(at('tree.json'), JSON.stringify(tree));
  const xlf = await call(['strings', 'export', at('tree.json'), '--to', 'nb']);
  assert.equal(xlf.status, 0, xlf.stderr);
  assert.doesNotMatch(xlf.stdout, /name="\/blocks\/0\/text"/);
  assert.doesNotMatch(xlf.stdout, /index\.js/);
  const po = await call(['strings', 'export', at('tree.json'), '--to', 'nb', '--format', 'po']);
  assert.equal(po.status, 0, po.stderr);
  assert.doesNotMatch(po.stdout, /msgctxt "\/blocks\/0\/text"/);
});

test('strings round-trips four nested reader texts once each', async () => {
  const make = (summary, label, item, cite) => ({
    blocks: [{ type: 'expandable', summary, blocks: [
      { type: 'tabs', tabs: [{ label, blocks: [{ type: 'list', items: [item] }, { type: 'blockquote', cite }] }] },
    ] }],
  });
  fs.writeFileSync(at('nested.json'), JSON.stringify(make('More', 'Kit', 'Lamp', 'Guide')));
  const out = await call(['strings', 'export', at('nested.json'), '--to', 'nb']);
  assert.equal(out.status, 0, out.stderr);
  const tab = '/blocks/0/blocks/0/tabs/0';
  assert.deepEqual([...out.stdout.matchAll(/<unit [^>]*name="([^"]+)"/g)].map((m) => m[1]), [
    '/blocks/0/summary', `${tab}/label`, `${tab}/blocks/0/items/0`, `${tab}/blocks/1/cite`,
  ]);
  const words = { More: 'Mer', Kit: 'Utstyr', Lamp: 'Lampe', Guide: 'Veileder' };
  const filled = out.stdout.replace(/<source>(.*?)<\/source>/g, (s, word) => s + '<target>' + words[word] + '</target>');
  fs.writeFileSync(at('nested.xlf'), filled);
  const back = await call(['strings', 'import', at('nested.json'), at('nested.xlf')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, '');
  assert.deepEqual(JSON.parse(back.stdout), { ...make('Mer', 'Utstyr', 'Lampe', 'Veileder'), meta: { lang: 'nb' } });
});

test('an older XLIFF still translates the rich item and reports the missing plain item', async () => {
  const items = ['Lamp', { content: [{ type: 'text', value: 'Map' }] }];
  fs.writeFileSync(at('old.json'), JSON.stringify({ blocks: [{ type: 'list', items }] }));
  const unit = '<unit id="u1" name="/blocks/0/items/1/content">';
  fs.writeFileSync(at('old.xlf'), '<xliff version="2.0" srcLang="en" trgLang="nb"><file id="f1">' +
    unit + '<segment><source>Map</source><target>Kart</target></segment></unit></file></xliff>');
  const back = await call(['strings', 'import', at('old.json'), at('old.xlf')]);
  assert.equal(back.status, 0, back.stderr);
  assert.deepEqual(JSON.parse(back.stdout).blocks[0].items, ['Lamp', { content: [{ type: 'text', value: 'Kart' }] }]);
  assert.equal(back.stderr, 'untranslated: /blocks/0/items/0, source words kept\n');
  const out = await call(['strings', 'export', at('old.json'), '--to', 'nb']);
  assert.equal(out.status, 0, out.stderr);
  assert.ok(out.stdout.includes(unit));
});

test('strings distinguishes reader labels and cells from keys, addresses, dates and code', async () => {
  const blocks = [
    { type: 'action', label: 'Read', href: 'https://example.test', priority: 'high' },
    { type: 'quote', attribution: 'Ranger' },
    { type: 'blockquote', cite: 'https://example.test/source' },
    { type: 'byline', items: ['Editor', '2025-01-01'] },
    { type: 'note', label: 'Tip', lead: 'First' },
    { type: 'notes', items: [{ label: 'Hint', lead: 'Next' }] },
    { type: 'bulletList', items: ['Trail', 7, '  ', { text: 'Camp' }] },
    { type: 'table', columns: [{ key: 'a/b~', label: 'Place' }], rows: [{ 'a/b~': 'Hill', id: 'row' }] },
    { type: 'table', header: ['Name'], rows: [['Lake', 3], { cells: ['Path', '2025-02-01'] }] },
    { type: 'code', text: 'run()' },
    { type: 'diagram', source: 'graph', caption: 'Plan' },
    { type: 'table', columns: [{ type: 'text', key: 's', label: 'Stop' }] },
    { type: 'paragraph', content: [{ type: 'text', value: '2025-01-01' }] },
    { type: 'heading', text: 'End' },
    { type: 'blockquote', cite: 'Sailor', attribution: 'Sailor' },
  ];
  fs.writeFileSync(at('fields.json'), JSON.stringify({ blocks }));
  const out = await call(['strings', 'export', at('fields.json'), '--to', 'nb']);
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual([...out.stdout.matchAll(/<source>(.*?)<\/source>/g)].map((m) => m[1]), [
    'Read', 'Ranger', 'Editor', 'Tip', 'First', 'Hint', 'Next', 'Trail', 'Camp', 'Place', 'Hill', 'Name', 'Lake', 'Path', 'Plan', 'Stop', '2025-01-01', 'End', 'Sailor',
  ]);
  assert.ok(out.stdout.includes('name="/blocks/7/rows/0/a~1b~0"'));
  assert.ok(out.stdout.includes('id="u4" name="/blocks/13/text"'));
});

test('old PO placeholders still import when code is protected and a typed column gains a label', async () => {
  const code = { type: 'text', marks: ['code'], value: 'go()' };
  const blocks = [
    { type: 'paragraph', content: [{ type: 'text', value: 'Use ' }, code] },
    { type: 'table', columns: [{ type: 'text', key: 'a', text: 'City' }, { type: 'text', key: 'b', label: 'Road' }] },
  ];
  fs.writeFileSync(at('mixed.json'), JSON.stringify({ blocks }));
  const out = await call(['strings', 'export', at('mixed.json'), '--to', 'nb', '--format', 'po']);
  assert.equal(out.status, 0, out.stderr);
  assert.ok(out.stdout.includes('msgid "Use <1/>"'));
  assert.ok(out.stdout.includes('msgid "Road"'));
  fs.writeFileSync(at('old.po'), [
    'msgctxt "/blocks/0/content"\nmsgid "Use <1>go()</1>"\nmsgstr "Bruk <1>go()</1>"',
    'msgctxt "/blocks/1/columns"\nmsgid "<1>City</1><2/>"\nmsgstr "<1>By</1><2/>"',
  ].join('\n\n'));
  const back = await call(['strings', 'import', at('mixed.json'), at('old.po'), '--to', 'nb']);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, 'untranslated: /blocks/1/columns/1/label, source words kept\n');
  const result = JSON.parse(back.stdout);
  assert.deepEqual(result.blocks[0].content, [{ type: 'text', value: 'Bruk ' }, code]);
  assert.equal(result.blocks[1].columns[0].text, 'By');
});

test('a number in a sentence and a date heading are still exported, and an older file still translates them', async () => {
  const two = { type: 'text', value: '2', marks: ['strong'] };
  const blocks = [
    { type: 'paragraph', content: [{ type: 'text', value: 'Bring ' }, two, { type: 'text', value: ' lamps' }] },
    { type: 'heading', text: '2025-01-01' },
    { type: 'byline', items: ['2025-01-01'] },
  ];
  fs.writeFileSync(at('numbers.json'), JSON.stringify({ blocks }));
  const out = await call(['strings', 'export', at('numbers.json'), '--to', 'nb', '--format', 'po']);
  assert.equal(out.status, 0, out.stderr);
  assert.ok(out.stdout.includes('msgid "Bring <1>2</1> lamps"'));
  assert.ok(out.stdout.includes('msgctxt "/blocks/1/text"\nmsgid "2025-01-01"'));
  assert.ok(!out.stdout.includes('/blocks/2/'));
  fs.writeFileSync(at('numbers.po'), [
    'msgctxt "/blocks/0/content"\nmsgid "Bring <1>2</1> lamps"\nmsgstr "Ta med <1>2</1> lamper"',
    'msgctxt "/blocks/1/text"\nmsgid "2025-01-01"\nmsgstr "1. januar 2025"',
  ].join('\n\n'));
  const back = await call(['strings', 'import', at('numbers.json'), at('numbers.po'), '--to', 'nb']);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, '');
  const result = JSON.parse(back.stdout);
  assert.deepEqual(result.blocks[0].content, [{ type: 'text', value: 'Ta med ' }, two, { type: 'text', value: ' lamper' }]);
  assert.equal(result.blocks[1].text, '1. januar 2025');
});

const bold = (value) => ({ type: 'text', value, marks: ['strong'] });
const code = (value) => ({ type: 'text', value, marks: ['code'] });

test('a list item stored as JSON text gives its words, not its JSON, and goes back as JSON text', async () => {
  const stored = (words, strong) => JSON.stringify([{ type: 'text', value: words }, bold(strong)]);
  const only = JSON.stringify([{ type: 'code', value: 'go()' }]);
  const make = (words, strong, plain, lamp) => [{ type: 'bullet_list', items: [stored(words, strong), only, plain, lamp] }];
  fs.writeFileSync(at('stored.json'), JSON.stringify({ blocks: make('Read ', 'the map', '[draft', 'Lamp') }));
  const out = await call(['strings', 'export', at('stored.json'), '--to', 'nb']);
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual([...out.stdout.matchAll(/name="([^"]+)"[\s\S]*?<source>(.*?)<\/source>/g)].map((m) => [m[1], m[2]]), [
    ['/blocks/0/items/0', 'Read <pc id="1">the map</pc>'],
    ['/blocks/0/items/2', '[draft'],
    ['/blocks/0/items/3', 'Lamp'],
  ]);
  const nbWords = ['Les <pc id="1">kartet</pc>', '[utkast', 'Lampe'];
  fs.writeFileSync(at('stored.xlf'), out.stdout.replace(/<\/source>/g, (s) => `${s}<target>${nbWords.shift()}</target>`));
  const back = await call(['strings', 'import', at('stored.json'), at('stored.xlf')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, '');
  assert.deepEqual(JSON.parse(back.stdout).blocks, make('Les ', 'kartet', '[utkast', 'Lampe'));
});

test('an older XLIFF still translates a text that is all code; an empty target is untranslated, only a changed source is stale', async () => {
  const blocks = [
    { type: 'paragraph', content: [code('Save')] },
    { type: 'table', rows: [[[code('Open')]]] },
    { type: 'paragraph', content: [code('Close')] },
    { type: 'paragraph', content: [code('Print')] },
  ];
  fs.writeFileSync(at('allcode.json'), JSON.stringify({ blocks }));
  const unit = (pointer, source, target) => `<unit id="u1" name="${pointer}"><segment><source><pc id="1">${source}</pc></source>${target}</segment></unit>`;
  fs.writeFileSync(at('allcode.xlf'), '<xliff version="2.0" srcLang="en" trgLang="nb"><file id="f1">' +
    unit('/blocks/0/content', 'Save', '<target><pc id="1">Lagre</pc></target>') +
    unit('/blocks/1/rows/0/0', 'Open', '<target></target>') +
    unit('/blocks/2/content', 'Quit', '<target><pc id="1">Avslutt</pc></target>') + '</file></xliff>');
  const back = await call(['strings', 'import', at('allcode.json'), at('allcode.xlf')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, 'untranslated: /blocks/1/rows/0/0, source words kept\nstale: /blocks/2/content, its source changed since export; export again\n');
  assert.deepEqual(JSON.parse(back.stdout).blocks, [{ type: 'paragraph', content: [code('Lagre')] }, ...blocks.slice(1)]);
  const out = await call(['strings', 'export', at('allcode.json'), '--to', 'nb']);
  assert.equal(out.status, 0, out.stderr);
  assert.doesNotMatch(out.stdout, /<unit /);
});

test('a table head whose placeholders do not keep the columns is listed as bad, and each label stays on its column', async () => {
  const columns = [{ type: 'text', key: 'a', text: 'City' }, { type: 'text', key: 'b', label: 'Road' }];
  fs.writeFileSync(at('columns.json'), JSON.stringify({ blocks: [{ type: 'table', columns }] }));
  const translate = async (target) => {
    fs.writeFileSync(at('columns.po'), [
      `msgctxt "/blocks/0/columns"\nmsgid "<1>City</1><2/>"\nmsgstr "${target}"`,
      'msgctxt "/blocks/0/columns/1/label"\nmsgid "Road"\nmsgstr "Vei"',
    ].join('\n\n'));
    const back = await call(['strings', 'import', at('columns.json'), at('columns.po'), '--to', 'nb']);
    assert.equal(back.status, 0, back.stderr);
    return { stderr: back.stderr, columns: JSON.parse(back.stdout).blocks[0].columns };
  };
  const road = { ...columns[1], label: 'Vei' };
  for (const target of ['<1>By</1>', '<1>By</1> og <2/>', '<2/><1>By</1>', '<1>By</1><2/><2/>']) {
    const got = await translate(target);
    assert.match(got.stderr, /^bad: \/blocks\/0\/columns: [^\n]+; source words kept\n$/, target);
    assert.deepEqual(got.columns, [columns[0], road], target);
  }
  assert.deepEqual(await translate('<1>By</1><2/>'), { stderr: '', columns: [{ ...columns[0], text: 'By' }, road] });
});

test('a row cell whose column key is header is a cell, not a table head: its translation may move the placeholder', async () => {
  const accept = (value) => ({ type: 'strong', children: [{ type: 'text', value }] });
  const table = (label, header) => ({ type: 'table', columns: [{ key: 'header', label }], rows: [{ header }] });
  const cell = [{ type: 'text', value: 'The ' }, accept('Accept'), { type: 'text', value: ' field' }];
  fs.writeFileSync(at('headerkey.json'), JSON.stringify({ blocks: [table('Header', cell)] }));
  fs.writeFileSync(at('headerkey.po'), [
    'msgctxt "/blocks/0/columns/0/label"\nmsgid "Header"\nmsgstr "Felt"',
    'msgctxt "/blocks/0/rows/0/header"\nmsgid "The <1>Accept</1> field"\nmsgstr "<1>Accept</1>-feltet"',
  ].join('\n\n'));
  const back = await call(['strings', 'import', at('headerkey.json'), at('headerkey.po'), '--to', 'nb']);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, '');
  assert.deepEqual(JSON.parse(back.stdout).blocks, [table('Felt', [accept('Accept'), { type: 'text', value: '-feltet' }])]);
});

test('the note of a sentence with code in it shows the code its placeholder stands for, in XLIFF and PO', async () => {
  fs.writeFileSync(at('note.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Use ' }, code('a < b')] }] }));
  const xlf = await call(['strings', 'export', at('note.json'), '--to', 'nb']);
  assert.equal(xlf.status, 0, xlf.stderr);
  assert.ok(xlf.stdout.includes('<note category="type">paragraph</note><note category="code">&lt;ph id=&quot;1&quot;/&gt; code `a &lt; b`</note></notes>'), xlf.stdout);
  const po = await call(['strings', 'export', at('note.json'), '--to', 'nb', '--format', 'po']);
  assert.equal(po.status, 0, po.stderr);
  assert.ok(po.stdout.includes('#. paragraph\n#. <1/> code `a < b`\nmsgctxt'), po.stdout);
});
