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
