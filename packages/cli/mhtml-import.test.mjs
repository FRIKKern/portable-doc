import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMhtml } from './mhtml-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mhtml-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A PNG header a 2 by 1 image starts with: signature, then IHDR's width and height.
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0, 1, 2, 3]);
const base64 = png.toString('base64').replace(/.{20}/g, '$&\r\n');
const B = '----=_NextPart_01D9';
const archive = (parts, boundary = B) => `MIME-Version: 1.0\r\nContent-Type: multipart/related;\r\n\tboundary="${boundary}"\r\n\r\nThis is a multi-part message in MIME format.\r\n\r\n${parts.map((p) => `--${boundary}\r\n${p}\r\n`).join('')}--${boundary}--\r\n`;
const htmlPart = (html) => `Content-Location: file:///C:/notes/page.htm\r\nContent-Transfer-Encoding: quoted-printable\r\nContent-Type: text/html; charset="windows-1252"\r\n\r\n${html}`;
const imagePart = (location) => `Content-Location: ${location}\r\nContent-Transfer-Encoding: base64\r\nContent-Type: image/png\r\n\r\n${base64}`;
const blocksOf = (node, out = []) => {
  if (Array.isArray(node)) for (const n of node) blocksOf(n, out);
  else if (node && typeof node === 'object') {
    if (typeof node.type === 'string') out.push(node);
    for (const v of Object.values(node)) blocksOf(v, out);
  }
  return out;
};

test('import page.mht -o: the quoted-printable page reads to a doc that passes validate, its image written beside it and its src rewritten', () => {
  // A soft line break (=\r\n) inside a tag, =3D for "=" and =E9 a windows-1252 é.
  const html = '<html><head><title>Field notes</title></head><body><h1>Field notes</h1><h2>Caf=E9 tides</h2><ul><li>Reefs</li><li>Sand=\r\nbars</li></ul><p><img src=3D"image001.png" alt=3D"A map" width=3D"2" height=3D"1"></p></body></html>';
  const file = path.join(tmp, 'page.mht');
  fs.writeFileSync(file, archive([htmlPart(html), imagePart('file:///C:/notes/image001.png'), 'Content-Location: file:///C:/notes/filelist.xml\r\nContent-Type: text/xml\r\n\r\n<xml/>']), 'latin1');
  const out = path.join(tmp, 'page.json');
  const r = run(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.notices.filter((n) => n.code === 'mhtml_parts_left_out').map((n) => n.count), [1]);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const blocks = blocksOf(doc.blocks);
  assert.ok(blocks.some((b) => b.type === 'heading'), JSON.stringify(doc));
  assert.ok(blocks.some((b) => b.type === 'list'), JSON.stringify(doc));
  assert.match(JSON.stringify(doc), /Café tides/);
  assert.match(JSON.stringify(doc), /Sandbars/);
  const image = blocks.find((b) => b.type === 'image');
  assert.match(image.src, /^\.\/page-files\/[0-9a-f]{12}\.png$/);
  assert.deepEqual(fs.readFileSync(path.join(tmp, image.src)), png);
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stderr + v.stdout);
});

test('an archive with no text/html part is refused with a plain message, and no -o is a usage error', () => {
  const file = path.join(tmp, 'pictures.mhtml');
  fs.writeFileSync(file, archive([imagePart('image001.png')]), 'latin1');
  const r = run(['import', file, '-o', path.join(tmp, 'pictures.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no text\/html part in the archive/);
  assert.equal(fs.existsSync(path.join(tmp, 'pictures.json')), false);
  assert.equal(run(['import', file]).status, 2);
});

test('a Content-Location or cid: address is only a name: a stubbed fetch is never called', () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    throw new Error('fetched');
  };
  try {
    const html = '<html><body><p>Two</p><img src=3D"https://example.com/a.png"><img src=3D"cid:b@x"></body></html>';
    const cid = `Content-ID: <b@x>\r\nContent-Transfer-Encoding: base64\r\nContent-Type: image/png\r\n\r\n${base64}`;
    const got = readMhtml(archive([htmlPart(html), imagePart('https://example.com/a.png'), cid]), { stem: 'web' });
    const srcs = blocksOf(got.doc.blocks).filter((b) => b.type === 'image').map((b) => b.src);
    assert.equal(srcs.length, 2);
    for (const src of srcs) assert.match(src, /^\.\/web-files\/[0-9a-f]{12}\.png$/);
    assert.equal(got.pictures.length, 1, 'the same bytes are one file');
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test('hostile archives are cut by the shared work meter in under 1 s: 100,000 empty parts, a huge quoted-printable line, nested multiparts', () => {
  const page = htmlPart('<html><body><h1>Kept</h1><p>Words</p></body></html>');
  const empties = `${archive([page])}`.replace(`--${B}--`, `${`--${B}\r\n\r\n`.repeat(100_000)}--${B}--`);
  const many = underBudget(1000, () => readMhtml(empties));
  assert.ok(many.notices.some((n) => n.code === 'import_work_spent'), JSON.stringify(many.notices));
  assert.match(JSON.stringify(many.doc), /Kept/);

  const long = underBudget(1000, () => readMhtml(archive([htmlPart(`<p>${'x'.repeat(8_000_000)}=3D</p>`)])));
  assert.ok(long.notices.some((n) => n.code === 'import_work_spent'), JSON.stringify(long.notices));

  let nested = page;
  for (let n = 0; n < 1000; n++) nested = `Content-Type: multipart/mixed; boundary="n${n}"\r\n\r\n--n${n}\r\n${nested}\r\n--n${n}--`;
  const deep = underBudget(1000, () => readMhtml(`MIME-Version: 1.0\r\n${nested}`));
  assert.equal(deep.error, undefined);
  assert.ok(deep.doc.blocks.length > 0);
});
