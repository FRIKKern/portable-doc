// What import, convert and the playground say when they cannot read a file: which file it is, what is wrong, and where. The same
// plain words for every kind of file that is parsed, on stderr, in --json and --report, and on the page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { run as convert } from '../packages/cli/commands/convert.js';
import { run as cli } from '../packages/cli/commands/import.js';
import { INPUT_FORMATS } from '../packages/cli/import-formats.js';
import { jsonOf, notJson, parseJson } from '../packages/cli/json.js';
import { readWords } from '../packages/cli/shared.js';
import { secondDoc } from './playground/compare.js';
import { zipBytes } from './playground/epub.js';
import { readFolder } from './playground/folder.js';
import { parseJson as pageJson } from './playground/parse.js';
import { readSettings } from './playground/settings.js';
import { WAYS_IN } from './playground/ways-in.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-refusals-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const WORD = 'Qzxharbour';
// A message is the importer's own sentence: a word from the sample is none of it, in any case, whole or cut.
const strays = (said) => String(said).toLowerCase().includes(WORD.slice(0, 4).toLowerCase());
const BROKEN = {
  json: [WORD, `{"key": ${WORD}}`, `{"key": "${WORD}"`, `"${WORD}" x`, `{${WORD}: 1}`, `[${WORD}]`, `["${WORD}" "${WORD}"]`, `{"a": 1} ${WORD}`, `{"a": '${WORD}'}`, `{"a": "b\n${WORD}"}`],
  jsonLines: [`{"a": 1}\n{"b": ${WORD}}\n`, `{"a": 1}\n{"${WORD}": 2}\n`],
  yaml: [`a: [${WORD}\n b: }${WORD}\n`, `key:\n\t${WORD}: "${WORD}\n`],
  toml: [`[${WORD}\nkey = ${WORD} = 1\n`],
  xml: [`<${WORD}>x</${WORD}>`, `<rss><a></${WORD}></rss>`, `<rss><${WORD}>`, `<rss ${WORD}="x`, `<rss ${WORD}="1" ${WORD}="2"/>`, `<rss a="&${WORD}"/>`, `<rss>${WORD}`, `<a/><${WORD}/>`, `</${WORD}>`],
};
// Kinds with a grammar of their own, that say where the reading stopped.
const STOPS = {
  graphql: [WORD, `type A { ${WORD} ${WORD} }`, `type A { a: B } %${WORD}`], proto: [WORD, `syntax = "proto3";\nmessage A { ${WORD} ${WORD} ${WORD} }`],
  terraform: [WORD, `${WORD} {\n}\n`, `resource "a" "b" {\n  x = <<${WORD}\n`, `resource "a" "b" {\n  ${WORD} =\n}\n`], sql: [`${WORD} TABLE a;`, `CREATE ${WORD} a;`, `"${WORD}" x;`],
  dockerfile: [`FROM a\n${WORD} x\n`], nginx: [`server { ${WORD} }`, `${WORD} {`], caddyfile: [`${WORD} {\n"${WORD}\n`],
};

async function heard(command, args) {
  let said = '';
  let out = '';
  const code = await command(args, { stdout: (t) => (out += t), stderr: (t) => (said += t) }).catch((error) => ((said += error.message), 2));
  let json;
  try {
    json = JSON.parse(out);
  } catch {}
  // The doc itself holds what was read; everything else printed is about it.
  if (json && typeof json === 'object') delete json.doc;
  return { code, said: `${said}${json ? JSON.stringify(json) : code ? out : ''}` };
}
let count = 0;
const put = (name, bytes) => {
  const file = path.join(tmp, String(count++), name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  return file;
};
const next = (name) => path.join(tmp, `out-${count++}`, name);
const found = [];
async function silent(file, args, why, all = true) {
  fs.mkdirSync(path.join(tmp, `out-${count}`), { recursive: true });
  const out = next('doc.json');
  for (const [command, given] of [[cli, [file, '-o', out, ...args]], [cli, [file, '-o', out, '--json', ...args]], [cli, [file, '-o', `${out}-dry`, '--dry-run', ...args]], [convert, [file, `${out}.html`]], [convert, [file, `${out}.md`, '--report', '--json']]].slice(0, all ? 5 : 2)) {
    const { code, said } = await heard(command, given);
    // A .json that is a file of its own to convert is a doc: what is wrong with a doc is validate's to say.
    if (command === convert && /\.json$/.test(file) && code !== 2) continue;
    if (strays(said)) found.push(`${why}: ${said.replaceAll(tmp, '').slice(0, 300)}`);
  }
}
async function silentPage(name, text, why) {
  const file = { name, size: text.length, text: async () => text };
  const { error, status, notes } = await WAYS_IN.file(file);
  const folder = await readFolder([file]);
  for (const said of [error, status, JSON.stringify(notes?.notices), folder.message, secondDoc(text, name).error]) if (said && strays(said)) found.push(`${why}: ${said}`);
}

test('a refusal of a file says what is wrong in the importer\'s own words', async () => {
  // MDX reads any tag, and names it in a notice of what it kept.
  const TAKEN = new Set(['mdx']);
  let refused = 0;
  for (const row of INPUT_FORMATS.filter((one) => !one.folder && !TAKEN.has(one.id))) {
    for (const [kind, texts] of Object.entries({ ...(['json', 'xml'].some((end) => row.ends.includes(end)) || row.id === 'slack' || row.module ? BROKEN : { json: BROKEN.json.slice(0, 2), xml: BROKEN.xml.slice(0, 2), yaml: BROKEN.yaml }), own: STOPS[row.id] ?? [] })) {
      for (const [i, text] of texts.entries()) {
        const file = put(`file.${row.ends[0]}`, text);
        const why = `${row.id}, ${kind}, ${JSON.stringify(text)}`;
        if ((await heard(cli, [file, '-o', next('x.json'), '--from', row.id])).code) refused++;
        await silent(file, ['--from', row.id], why, i === 0 || kind === 'own');
        await silentPage(path.basename(file), text, why);
      }
    }
  }
  assert.deepEqual(found.splice(0), []);
  assert.ok(refused > 300, `only ${refused} were refused`);
});

test('a refusal of a file in an archive or an export folder does too', async () => {
  const NOTE = '{"title":"Tide","textContent":"x","createdTimestampUsec":1,"userEditedTimestampUsec":1}';
  let told = 0;
  for (const text of [...BROKEN.json, ...BROKEN.jsonLines, ...BROKEN.xml]) {
    const dir = path.dirname(put('tide.json', NOTE));
    fs.writeFileSync(path.join(dir, 'broken.json'), text);
    for (const args of [[], ['--json'], ['--dry-run']]) {
      const { said } = await heard(cli, [dir, '-o', next('keep'), ...args]);
      assert.ok(!strays(said), said);
      if (said.includes('broken.json')) told++;
    }
    const zips = {
      'book.epub': ['META-INF/container.xml'], 'book.docx': ['word/document.xml', '[Content_Types].xml'], 'book.odt': ['content.xml'], 'book.xlsx': ['xl/workbook.xml'], 'book.pptx': ['ppt/presentation.xml'],
      'bookstack.zip': ['data.json'], 'outline.zip': ['metadata.json', 'a/b.md'], 'doc.pdoc.zip': ['manifest.json', 'doc.json'], 'note.textpack': ['info.json', 'text.md'],
    };
    for (const [name, entries] of Object.entries(zips)) {
      const bytes = Buffer.from(await zipBytes(entries.map((entry) => ({ name: entry, data: entry.endsWith('.md') ? 'x' : text }))));
      await silent(put(name, bytes), [], `${name}, ${JSON.stringify(text)}`, text === BROKEN.json[0]);
    }
    const listed = Buffer.from(await zipBytes([{ name: 'manifest.json', data: JSON.stringify({ entries: [{ name: `${WORD}.png`, sha256: '' }] }) }, { name: 'doc.json', data: '{}' }]));
    await silent(put('listed.pdoc.zip', listed), [], 'a bundle');
  }
  assert.deepEqual(found.splice(0), []);
  assert.ok(told >= 3 * BROKEN.json.length, `the broken note was told of ${told} times`);
});

test('a request file that is broken: nothing hidden in it is in what is said', async () => {
  const har = put('shop.har', `{"log": {"entries": [{"request": {"url": "https://ada:${WORD}@h.example.com/a?token=${WORD}", "headers": [{"name": "Authorization", "value": "Bearer ${WORD}"}]}} {`);
  assert.deepEqual(await heard(cli, [har, '-o', next('x.json')]), { code: 2, said: `${har}: not a HAR file: its text is not JSON\n` });
  await silent(har, [], 'a HAR');
  await silentPage('shop.har', fs.readFileSync(har, 'utf8'), 'a HAR');
  // A .http file is read as text, broken JSON in a body too: it is taken, and the doc shows none of it either.
  const http = put('shop.http', `POST https://ada:${WORD}@h.example.com/a?token=${WORD}\nAuthorization: Bearer ${WORD}\nContent-Type: application/json\n\n{"page": 2, "token": "${WORD}" "password": "${WORD}\n\n> {% client.log("${WORD}") %}\n`);
  const out = next('x.json');
  fs.mkdirSync(path.dirname(out));
  const { code, said } = await heard(cli, [http, '-o', out]);
  assert.equal(code, 0, said);
  assert.ok(!strays(said) && !strays(fs.readFileSync(out, 'utf8')), said);
  assert.match(fs.readFileSync(out, 'utf8'), /h\.example\.com[^]*page[^]*hidden/);
  await silent(http, [], 'a .http file');
  await silentPage('shop.http', fs.readFileSync(http, 'utf8'), 'a .http file');
  assert.deepEqual(found.splice(0), []);
});

test('a refusal of broken JSON names the place', () => {
  assert.equal(notJson(`{\n  "key": ${WORD}\n}`), 'not JSON: line 2, column 10');
  assert.equal(notJson(`{"key": "${WORD}`), 'not JSON: it ends too early');
  assert.equal(notJson(' '), 'not JSON: it is empty');
  assert.throws(() => jsonOf('{ "a": }', 'data.json'), { message: 'data.json is not JSON: line 1, column 8' });
  for (const text of [...BROKEN.json, ...BROKEN.jsonLines]) {
    let thrown;
    try {
      JSON.parse(text);
    } catch (error) {
      thrown = error;
    }
    const said = [notJson(text), readWords(thrown), parseJson(text).message, pageJson(text).error.message, readSettings(text).error];
    for (const one of said) assert.ok(one && !strays(one), `${text}: ${one}`);
  }
});

test('a workbook that lists a sheet it does not hold, and a notebook of no known format', async () => {
  const book = (name) => zipBytes([
    { name: 'xl/workbook.xml', data: `<workbook xmlns:r="r"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/${name}.xml"/></Relationships>` },
  ]);
  const file = put('book.xlsx', Buffer.from(await book(WORD)));
  assert.equal((await heard(cli, [file, '-o', next('x.json')])).said, `${file}: a sheet the workbook lists is not in the file\n`);
  await silent(file, [], 'a workbook');
  for (const [format, said] of [[JSON.stringify(WORD), 'nbformat is no number'], [`["${WORD}"]`, 'nbformat is no number'], [`{"${WORD}":1}`, 'nbformat is no number'], ['3', 'nbformat 3']]) {
    const text = `{"nbformat":${format},"cells":[]}`;
    const note = put('note.ipynb', text);
    assert.ok((await heard(cli, [note, '-o', next('x.json')])).said.includes(`${said}, needs 4 or later`), said);
    await silent(note, [], 'a notebook');
    await silentPage('note.ipynb', text, 'a notebook');
  }
  assert.deepEqual(found.splice(0), []);
});

test('files that name another file, or have a wrong value where a word is asked for', async () => {
  const zips = {
    'book.epub': [['META-INF/container.xml', `<container><rootfiles><rootfile full-path="${WORD}.opf"/></rootfiles></container>`]],
    'two.epub': [['META-INF/container.xml', '<container><rootfiles><rootfile full-path="a.opf"/></rootfiles></container>'], ['a.opf', `<package><manifest><item id="${WORD}" href="${WORD}.xhtml"/></manifest><spine><itemref idref="${WORD}"/></spine></package>`]],
    'book.docx': [['word/document.xml', '<w:document><w:body/></w:document>'], ['word/_rels/document.xml.rels', `<Relationships><Relationship Id="${WORD}" Target="${WORD}.xml"/>`]],
    'deck.pptx': [['ppt/presentation.xml', '<p:presentation><p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>'], ['ppt/_rels/presentation.xml.rels', `<Relationships><Relationship Id="rId1" Target="slides/${WORD}.xml"/></Relationships>`]],
    'bookstack.zip': [['data.json', `{"${WORD}":"${WORD}"}`]],
    'outline.zip': [['metadata.json', `{"${WORD}":"${WORD}"`], ['a/b.md', 'x']],
  };
  for (const [name, entries] of Object.entries(zips)) await silent(put(name, Buffer.from(await zipBytes(entries.map(([entry, data]) => ({ name: entry, data }))))), [], name);
  // Whole JSON with the wrong thing in each place, for every kind of JSON file.
  const wrong = [`"${WORD}"`, `["${WORD}"]`, `{"${WORD}":"${WORD}"}`];
  for (const key of ['openapi', 'asyncapi', 'openrpc', 'info', 'version', 'type', 'nodes', 'pandoc-api-version', 'log', 'resources', 'blocks', 'cells', 'item', '$schema', 'compilerOptions', 'db', 'name']) wrong.push(`{"${key}":"${WORD}"}`, `{"${key}":{"${WORD}":["${WORD}"]}}`);
  for (const row of INPUT_FORMATS.filter((one) => !one.folder && (one.ends.includes('json') || ['slack', 'notebook', 'canvas', 'avro', 'har'].includes(one.id)))) {
    for (const text of wrong) {
      const file = put(`file.${row.ends[0]}`, text);
      const { code, said } = await heard(cli, [file, '-o', next('x.json'), '--json', '--from', row.id]);
      // A file that is read may have its words named; one that is refused has not.
      if (code) assert.ok(!strays(said), `${row.id}, ${text}: ${said}`);
    }
  }
  assert.deepEqual(found.splice(0), []);
});

test('--profile and the settings of the page name the place too', async () => {
  const { loadProfile } = await import('../packages/cli/profiles.js');
  for (const text of BROKEN.json) assert.throws(() => loadProfile(put('team.json', text)), (error) => /not JSON/.test(error.message) && !strays(error.message), text);
});
