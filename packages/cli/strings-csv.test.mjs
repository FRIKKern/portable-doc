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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-strings-csv-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const at = (name) => path.join(tmp, name);

const words = (value) => [{ type: 'text', value }];
const link = { type: 'link', attrs: { href: 'https://example.com/map' } };
const doc = {
  title: 'Tides',
  meta: { lang: 'en' },
  blocks: [
    {
      id: 'intro',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Bring a ' },
        { type: 'strong', children: words('warm') },
        { type: 'text', value: ' coat, and read ' },
        { type: 'text', value: 'the map', marks: [link] },
        { type: 'text', value: '.' },
      ],
    },
    { id: 'times', type: 'table', head: [words('Tide'), words('Time')], rows: [[words('High'), words('06:12')]] },
    { id: 'sum', type: 'paragraph', content: words('=SUM(A1:A2)') },
  ],
};
fs.writeFileSync(at('tides.json'), JSON.stringify(doc));

test('strings export --format csv writes one row per unit with a BOM, placeholders in the PO form and a formula cell guarded', async () => {
  const out = await call(['strings', 'export', at('tides.json'), '--to', 'nb', '--format', 'csv', '-o', at('tides.nb.csv')]);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stderr, `wrote ${at('tides.nb.csv')}: 7 units\n`);
  assert.equal(
    fs.readFileSync(at('tides.nb.csv'), 'utf8'),
    [
      '﻿id,type,source (en),target (nb),note',
      '/title,title,Tides,,',
      '/blocks/0/content,paragraph,"Bring a <1>warm</1> coat, and read <2>the map</2>.",,"<1> strong, <2> link"',
      '/blocks/1/head/0,table,Tide,,',
      '/blocks/1/head/1,table,Time,,',
      '/blocks/1/rows/0/0,table,High,,',
      '/blocks/1/rows/0/1,table,06:12,,',
      "/blocks/2/content,paragraph,'=SUM(A1:A2),,",
      '',
    ].join('\r\n'),
  );
});

test('strings import reads a CSV saved with semicolons back into the translated doc with marks and link kept; an empty target is listed', async () => {
  const csv = [
    '﻿id;type;source (en);target (nb);note',
    '/title;title;Tides;Tidevann;',
    '/blocks/0/content;paragraph;Bring a <1>warm</1> coat, and read <2>the map</2>.;Ta med en <1>varm</1> jakke, og les <2>kartet</2>.;"<1> strong; <2> link"',
    '/blocks/1/head/0;table;Tide;Tidevann;',
    '/blocks/1/head/1;table;Time;Tid;',
    '/blocks/1/rows/0/0;table;High;Flo;',
    '/blocks/1/rows/0/1;table;06:12;;',
    "/blocks/2/content;paragraph;'=SUM(A1:A2);'=SUMMER(A1:A2);",
    '',
  ].join('\r\n');
  fs.writeFileSync(at('filled.csv'), csv);
  const back = await call(['strings', 'import', at('tides.json'), at('filled.csv')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, 'untranslated: /blocks/1/rows/0/1, source words kept\n');

  const translated = structuredClone(doc);
  translated.title = 'Tidevann';
  translated.meta.lang = 'nb';
  translated.blocks[0].content = [
    { type: 'text', value: 'Ta med en ' },
    { type: 'strong', children: words('varm') },
    { type: 'text', value: ' jakke, og les ' },
    { type: 'text', value: 'kartet', marks: [link] },
    { type: 'text', value: '.' },
  ];
  translated.blocks[1].head = [words('Tidevann'), words('Tid')];
  translated.blocks[1].rows[0][0] = words('Flo');
  translated.blocks[2].content = words('=SUMMER(A1:A2)');
  assert.deepEqual(JSON.parse(back.stdout), translated);
});

test('strings import of a tab-separated CSV keeps the source for a broken placeholder and a changed source, and lists each', async () => {
  const csv = [
    'id\ttype\tsource (en)\ttarget (nb)\tnote',
    '/blocks/0/content\tparagraph\tBring a <1>warm</1> coat, and read <2>the map</2>.\tTa med en <1>varm jakke, og les <3/>.\t',
    '/title\ttitle\tHello\tHei\t',
    '/blocks/2/content\tparagraph\t=SUM(A1:A2)\t=SUMMER(A1:A2)\t',
  ].join('\n');
  fs.writeFileSync(at('tabs.csv'), csv);
  const back = await call(['strings', 'import', at('tides.json'), at('tabs.csv')]);
  assert.equal(back.status, 0, back.stderr);
  assert.match(back.stderr, /^bad: \/blocks\/0\/content: placeholder 3 is not in the source; source words kept$/m);
  assert.match(back.stderr, /^stale: \/title, its source changed since export; export again$/m);
  assert.match(back.stderr, /^untranslated: \/blocks\/1\/head\/0, source words kept$/m);
  const result = JSON.parse(back.stdout);
  assert.deepEqual(result.blocks[0], doc.blocks[0]);
  assert.equal(result.title, 'Tides');
  assert.deepEqual(result.blocks[2].content, words('=SUMMER(A1:A2)'));
  assert.equal(result.meta.lang, 'nb');
});

test('strings import of an older CSV still translates a text that is all code, and an empty target is untranslated', async () => {
  const code = (value) => [{ type: 'text', value, marks: ['code'] }];
  const blocks = [{ type: 'paragraph', content: code('Save') }, { type: 'paragraph', content: code('Open') }];
  fs.writeFileSync(at('allcode.json'), JSON.stringify({ blocks }));
  fs.writeFileSync(at('allcode.csv'), [
    'id,type,source (en),target (nb),note',
    '/blocks/0/content,paragraph,<1>Save</1>,<1>Lagre</1>,<1> code',
    '/blocks/1/content,paragraph,<1>Open</1>,,<1> code',
    '',
  ].join('\r\n'));
  const back = await call(['strings', 'import', at('allcode.json'), at('allcode.csv')]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(back.stderr, 'untranslated: /blocks/1/content, source words kept\n');
  assert.deepEqual(JSON.parse(back.stdout).blocks, [{ type: 'paragraph', content: code('Lagre') }, blocks[1]]);
});

test('the CSV note shows the code each placeholder stands for', async () => {
  const content = [{ type: 'text', value: 'Use ' }, { type: 'text', value: 'go()', marks: ['code'] }, { type: 'text', value: ' or ' }, { type: 'code', value: 'run' }];
  fs.writeFileSync(at('note.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content }] }));
  const out = await call(['strings', 'export', at('note.json'), '--to', 'nb', '--format', 'csv']);
  assert.equal(out.status, 0, out.stderr);
  assert.ok(out.stdout.includes('/blocks/0/content,paragraph,Use <1/> or <2/>,,"<1/> code `go()`, <2/> code `run`"\r\n'), out.stdout);
});
