// Word import reads code blocks: paragraphs in code styles (Code, Source Code, HTML Preformatted,
// Macro Text, Code <Lang>) or whose non-empty runs are all monospace join consecutively into one code block.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { readDocx } from './docx-import.js';
import { toDocx } from './docx.js';
import { zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-code-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const text = (value) => ({ type: 'text', value });
const p = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const styled = (style, inner) => p(inner, `<w:pStyle w:val="${style}"/>`);
const r = (words, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${words}</w:t></w:r>`;
const font = (name) => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:cs="${name}"/>`;
const styleDef = (id, name, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${extra}</w:style>`;

const word = (body, styles = '', extra = []) =>
  zip([
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>` },
    ...(styles ? [{ name: 'word/styles.xml', data: `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>${styles}</w:styles>` }] : []),
    ...extra,
  ]);

const readValid = (bytes) => {
  const got = readDocx(bytes);
  assert.equal(got.error, undefined);
  assert.deepEqual(validate(got.doc), { ok: true });
  return got;
};

test('three consecutive Code-style paragraphs with w:br, leading spaces and w:tab join into one 4-line code block', () => {
  const body =
    styled('Code', r('function tide(hour) {')) +
    styled('Code', '<w:r><w:t xml:space="preserve">  const level = hour * 2;</w:t><w:br/><w:tab/><w:t xml:space="preserve">return level;</w:t></w:r>') +
    styled('Code', r('}'));
  const got = readValid(word(body, styleDef('Code', 'Code')));
  assert.deepEqual(got.notices, []);
  assert.deepEqual(got.doc.blocks, [
    {
      type: 'code',
      value: 'function tide(hour) {\n  const level = hour * 2;\n\treturn level;\n}',
    },
  ]);
  assert.equal('lang' in got.doc.blocks[0], false, 'no invented language');
});

test('a paragraph whose non-empty runs are all Consolas becomes a code block, and consecutive ones join', () => {
  const body =
    p(r('const ', font('Consolas') + '<w:color w:val="0000FF"/>') + r('port = 8080;', font('Consolas'))) +
    p(r('  listen(port);', font('Consolas')) + '<w:r><w:br/></w:r>' + r('  ready();', font('Consolas')));
  const got = readValid(word(body));
  assert.deepEqual(got.doc.blocks, [
    {
      type: 'code',
      value: 'const port = 8080;\n  listen(port);\n  ready();',
    },
  ]);
  assert.equal('lang' in got.doc.blocks[0], false);
});

test('a paragraph with one Consolas word among regular runs stays a paragraph with inline code', () => {
  const body = p(r('Run ') + r('npm test', font('Consolas')) + r(' before shipping.'));
  const got = readValid(word(body));
  assert.deepEqual(got.doc.blocks, [
    {
      type: 'paragraph',
      content: [text('Run '), { type: 'code', value: 'npm test' }, text(' before shipping.')],
    },
  ]);
});

test('other code styles, basedOn inheritance, and Code <Lang> language extraction work without inventing lang', () => {
  const styles =
    styleDef('SourceCode', 'Source Code') +
    styleDef('HTMLPreformatted', 'HTML Preformatted') +
    styleDef('MacroText', 'Macro Text') +
    styleDef('CodeBlock', 'Code Block') +
    styleDef('CodePython', 'Code Python') +
    styleDef('CodeBash', 'Code Bash') +
    styleDef('CustomCode', 'Harbour Snippet', '<w:basedOn w:val="SourceCode"/>');
  const body =
    styled('SourceCode', r('echo source')) +
    p(r('between')) +
    styled('HTMLPreformatted', r('&lt;pre&gt;hi&lt;/pre&gt;')) +
    p(r('between')) +
    styled('MacroText', r('Sub Run()')) +
    p(r('between')) +
    styled('CodeBlock', r('plain block')) +
    p(r('between')) +
    styled('CodePython', r('def add(a, b):')) +
    styled('CodePython', r('    return a + b')) +
    styled('CodeBash', r('printf "ok\\n"')) +
    p(r('between')) +
    styled('CustomCode', r('inherited style'));
  const got = readValid(word(body, styles));
  assert.deepEqual(got.doc.blocks, [
    { type: 'code', value: 'echo source' },
    { type: 'paragraph', content: [text('between')] },
    { type: 'code', value: '<pre>hi</pre>' },
    { type: 'paragraph', content: [text('between')] },
    { type: 'code', value: 'Sub Run()' },
    { type: 'paragraph', content: [text('between')] },
    { type: 'code', value: 'plain block' },
    { type: 'paragraph', content: [text('between')] },
    { type: 'code', lang: 'python', value: 'def add(a, b):\n    return a + b' },
    { type: 'code', lang: 'bash', value: 'printf "ok\\n"' },
    { type: 'paragraph', content: [text('between')] },
    { type: 'code', value: 'inherited style' },
  ]);
});

test('recognized monospace fonts and monospace paragraph styles produce code blocks, unless overridden by a regular run', () => {
  const fonts = [
    'Consolas',
    'Courier New',
    'Courier',
    'Menlo',
    'Monaco',
    'SF Mono',
    'JetBrains Mono',
    'Fira Code',
    'Inconsolata',
    'DejaVu Sans Mono',
    'Liberation Mono',
    'Source Code Pro',
  ];
  const body = fonts.map((name) => p(r(name, font(name))) + p(r('sep'))).join('');
  const got = readValid(word(body));
  const codes = got.doc.blocks.filter((b) => b.type === 'code').map((b) => b.value);
  assert.deepEqual(codes, fonts);

  const styles = styleDef('Listing', 'Listing', `<w:rPr>${font('Inconsolata')}</w:rPr>`);
  const mixBody =
    styled('Listing', r('all inherited')) +
    p(r('sep')) +
    styled('Listing', r('code ', '') + r('plain', font('Calibri')));
  const mix = readValid(word(mixBody, styles));
  assert.deepEqual(mix.doc.blocks, [
    { type: 'code', value: 'all inherited' },
    { type: 'paragraph', content: [text('sep')] },
    { type: 'paragraph', content: [text('code plain')] },
  ]);
});

test('blank Code-style paragraph preserves a blank line; empty normal paragraph separates two code blocks', () => {
  const body =
    styled('Code', r('first')) +
    styled('Code', '') +
    styled('Code', r('second')) +
    p('') +
    styled('Code', r('separate'));
  const got = readValid(word(body, styleDef('Code', 'Code')));
  assert.deepEqual(got.doc.blocks, [
    { type: 'code', value: 'first\n\nsecond' },
    { type: 'code', value: 'separate' },
  ]);
});

test('lists, tables, and text boxes are not turned into code blocks or merged across boundaries', () => {
  const numbering = `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const body =
    p(r('list item', font('Consolas')), '<w:pStyle w:val="Code"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') +
    `<w:tbl><w:tr><w:tc>${styled('Code', r('cell code', font('Consolas')))}</w:tc></w:tr></w:tbl>` +
    styled('Code', r('outside') + '<w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><w:txbxContent>' + styled('Code', r('in box')) + '</w:txbxContent></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>') +
    styled('Code', r('after box'));
  const got = readValid(word(body, styleDef('Code', 'Code'), [{ name: 'word/numbering.xml', data: numbering }]));
  assert.deepEqual(got.doc.blocks, [
    { type: 'list', items: [{ content: [{ type: 'code', value: 'list item' }] }] },
    { type: 'table', rows: [[[{ type: 'code', value: 'cell code' }]]] },
    { type: 'code', value: 'outside' },
    { type: 'code', value: 'in box' },
    { type: 'code', value: 'after box' },
  ]);
});

test('round-trip: render --format docx then import keeps the exact code value and passes validate', () => {
  const sample = 'function greet(name) {\n  if (name && name.length > 0) {\n\treturn `hi <${name}>`;\n  }\n}';
  const input = {
    title: 'Code round-trip',
    blocks: [
      { type: 'paragraph', content: [text('Intro line.')] },
      { type: 'code', value: sample },
      { type: 'paragraph', content: [text('Outro line.')] },
    ],
  };

  // Direct toDocx -> readDocx round-trip.
  const direct = readValid(toDocx(input).data);
  assert.equal(direct.doc.title, 'Code round-trip');
  assert.deepEqual(direct.doc.blocks, [
    { type: 'paragraph', content: [text('Intro line.')] },
    { type: 'code', value: sample },
    { type: 'paragraph', content: [text('Outro line.')] },
  ]);

  // End-to-end CLI render --format docx -> import -o -> validate.
  const srcFile = path.join(tmp, 'src.json');
  const docxFile = path.join(tmp, 'out.docx');
  const importedFile = path.join(tmp, 'imported.json');
  fs.writeFileSync(srcFile, JSON.stringify(input));
  const rendered = run(['render', srcFile, '--format', 'docx', '-o', docxFile]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const imported = run(['import', docxFile, '-o', importedFile]);
  assert.equal(imported.status, 0, imported.stderr);
  const doc = JSON.parse(fs.readFileSync(importedFile, 'utf8'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks[1], { type: 'code', value: sample });
});

test('a Code-styled or all-Consolas paragraph with a supported hyperlink preserves the link instead of dropping it', () => {
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/docs" TargetMode="External"/></Relationships>';
  const body =
    styled('Code', r('line one')) +
    styled('Code', r('See ') + '<w:hyperlink r:id="rId1">' + r('the docs') + '</w:hyperlink>') +
    p('<w:hyperlink r:id="rId1">' + r('https://example.com/docs', font('Consolas')) + '</w:hyperlink>') +
    styled('Code', r('line two'));
  const got = readValid(word(body, styleDef('Code', 'Code'), [{ name: 'word/_rels/document.xml.rels', data: rels }]));
  assert.deepEqual(got.notices, []);
  assert.deepEqual(got.doc.blocks, [
    { type: 'code', value: 'line one' },
    { type: 'paragraph', content: [text('See '), { type: 'link', href: 'https://example.com/docs', children: [text('the docs')] }] },
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/docs', children: [{ type: 'code', value: 'https://example.com/docs' }] }] },
    { type: 'code', value: 'line two' },
  ]);
});

test('note reference substitution never deletes literal private-use code points in code or prose', () => {
  const sentinel = '\uE001f0\uE002';
  // Zero note references in the document: literal sentinel survives in Consolas and Code blocks.
  const noRefs = readValid(word(p(r(sentinel, font('Consolas'))) + p(r('sep')) + styled('Code', r(sentinel)), styleDef('Code', 'Code')));
  assert.deepEqual(noRefs.doc.blocks, [
    { type: 'code', value: sentinel },
    { type: 'paragraph', content: [text('sep')] },
    { type: 'code', value: sentinel },
  ]);

  // Alongside a real footnote reference in the same code block and in prose: real ref becomes [1], literal sentinel survives.
  const footnotes = `<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:id="1"><w:p>${r('Real note.')}</w:p></w:footnote></w:footnotes>`;
  const refRun = '<w:r><w:footnoteReference w:id="1"/></w:r>';
  const withRefs = readValid(
    word(
      styled('Code', r(`keep ${sentinel}`) + refRun) + styled('Code', r(`next ${sentinel}`)) + p(r(`prose ${sentinel}`) + refRun),
      styleDef('Code', 'Code'),
      [{ name: 'word/footnotes.xml', data: footnotes }],
    ),
  );
  assert.deepEqual(withRefs.doc.blocks, [
    { type: 'code', value: `keep ${sentinel}[1]\nnext ${sentinel}` },
    { type: 'paragraph', content: [text(`prose ${sentinel}[1]`)] },
    { type: 'footnote', notes: [{ text: 'Real note.', content: [text('Real note.')] }] },
  ]);
});

test('proportional fonts containing "mono" (such as Monotype Corsiva) stay plain paragraphs, not code blocks', () => {
  const body =
    p(r('Handwritten heading line', font('Monotype Corsiva'))) +
    p(r('Classical serif prose', font('Monotype Garamond'))) +
    p(r('Geometric sans prose', font('Harmonia Sans')));
  const got = readValid(word(body));
  assert.deepEqual(got.doc.blocks, [
    { type: 'paragraph', content: [text('Handwritten heading line')] },
    { type: 'paragraph', content: [text('Classical serif prose')] },
    { type: 'paragraph', content: [text('Geometric sans prose')] },
  ]);
});

test('a blank monospace line inside a monospace listing stays in one code block while an empty normal paragraph splits it', () => {
  const body =
    p(r('first', font('Consolas'))) +
    p(r('  ', font('Consolas'))) +
    p(r('second', font('Consolas'))) +
    p('') +
    p(r('third', font('Consolas'))) +
    p('', `<w:rPr>${font('Consolas')}</w:rPr>`) +
    p(r('fourth', font('Consolas')));
  const got = readValid(word(body));
  assert.deepEqual(got.doc.blocks, [
    { type: 'code', value: 'first\n  \nsecond' },
    { type: 'code', value: 'third\n\nfourth' },
  ]);

  const styles = styleDef('Listing', 'Listing', `<w:rPr>${font('Inconsolata')}</w:rPr>`);
  const styledBlank = readValid(word(styled('Listing', r('alpha')) + styled('Listing', '') + styled('Listing', r('beta')), styles));
  assert.deepEqual(styledBlank.doc.blocks, [{ type: 'code', value: 'alpha\n\nbeta' }]);
});

test('a blank monospace line inside a language-tagged listing stays in the listing without splitting it', () => {
  const styles = styleDef('CodePython', 'Code Python') + styleDef('CodeBash', 'Code Bash');
  const body =
    styled('CodePython', r('def add(a, b):')) +
    p(r('  ', font('Courier New'))) +
    styled('CodePython', r('    return a + b')) +
    p(r('  ', font('Courier New'))) +
    styled('CodeBash', r('echo done'));
  const got = readValid(word(body, styles));
  assert.deepEqual(got.doc.blocks, [
    { type: 'code', lang: 'python', value: 'def add(a, b):\n  \n    return a + b' },
    { type: 'code', lang: 'bash', value: 'echo done' },
  ]);
});

test('a proportional run with a character style named "Postal Code" is not promoted to a code block', () => {
  const styles = '<w:style w:type="character" w:styleId="PostalCode"><w:name w:val="Postal Code"/></w:style>';
  const body =
    p(r('0150 Oslo', '<w:rStyle w:val="PostalCode"/>' + font('Calibri'))) +
    p(r('5003 Bergen', '<w:rStyle w:val="PostalCode"/>'));
  const got = readValid(word(body, styles));
  assert.deepEqual(got.doc.blocks, [
    { type: 'paragraph', content: [{ type: 'code', value: '0150 Oslo' }] },
    { type: 'paragraph', content: [{ type: 'code', value: '5003 Bergen' }] },
  ]);
});

test('DOCX round-trip preserves emphasis on inline-code-only paragraphs while explicit Code styles keep code blocks', () => {
  const input = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'code', value: 'npm test' }] }] },
      { type: 'paragraph', content: [{ type: 'em', children: [{ type: 'code', value: 'git status' }] }] },
      { type: 'paragraph', content: [{ type: 'strikethrough', children: [{ type: 'code', value: 'old-cmd' }] }] },
      { type: 'code', value: 'plain code block' },
    ],
  };
  const got = readValid(toDocx(input).data);
  assert.deepEqual(got.doc.blocks, input.blocks);

  // Explicit Code style with syntax-highlighting bold runs still becomes a code block.
  const styledCode = readValid(word(styled('Code', r('const ', '<w:b/>') + r('x = 1;')), styleDef('Code', 'Code')));
  assert.deepEqual(styledCode.doc.blocks, [{ type: 'code', value: 'const x = 1;' }]);
});

test('DOCX round-trip preserves an inline-code-only paragraph followed by a code block as two separate blocks', () => {
  const input = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'code', value: 'npm test' }] },
      { type: 'code', value: 'echo done' },
    ],
  };

  // Direct toDocx -> readDocx round-trip.
  const direct = readValid(toDocx(input).data);
  assert.deepEqual(direct.doc.blocks, input.blocks);

  // End-to-end CLI render --format docx -> import -o -> validate.
  const srcFile = path.join(tmp, 'inline-then-code.json');
  const docxFile = path.join(tmp, 'inline-then-code.docx');
  const importedFile = path.join(tmp, 'inline-then-code-out.json');
  fs.writeFileSync(srcFile, JSON.stringify(input));
  const rendered = run(['render', srcFile, '--format', 'docx', '-o', docxFile]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const imported = run(['import', docxFile, '-o', importedFile]);
  assert.equal(imported.status, 0, imported.stderr);
  const doc = JSON.parse(fs.readFileSync(importedFile, 'utf8'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks, input.blocks);
});

test('older DOCX exports (without InlineCode character style) keep font-inferred paragraphs separate from adjacent Code-styled blocks', () => {
  // Previous writer XML shape: plain <w:p> with Consolas <w:rFonts> (no <w:rStyle>) adjacent to <w:pStyle w:val="Code"/>.
  const codeStyle = styleDef('Code', 'Code', `<w:rPr>${font('Consolas')}</w:rPr>`);
  const before = readValid(word(p(r('npm test', font('Consolas'))) + styled('Code', r('echo done')), codeStyle));
  assert.deepEqual(before.doc.blocks, [
    { type: 'code', value: 'npm test' },
    { type: 'code', value: 'echo done' },
  ]);

  const after = readValid(word(styled('Code', r('echo done')) + p(r('npm test', font('Consolas'))), codeStyle));
  assert.deepEqual(after.doc.blocks, [
    { type: 'code', value: 'echo done' },
    { type: 'code', value: 'npm test' },
  ]);
});

test('an empty Consolas run preserves a blank line in a listing while unformatted or Calibri empty paragraphs split blocks', () => {
  const emptyWithT = p(r('first', font('Consolas'))) + p(r('', font('Consolas'))) + p(r('second', font('Consolas')));
  assert.deepEqual(readValid(word(emptyWithT)).doc.blocks, [{ type: 'code', value: 'first\n\nsecond' }]);

  const emptyNoT =
    p(r('first', font('Consolas'))) +
    p(`<w:r><w:rPr>${font('Consolas')}</w:rPr></w:r>`) +
    p(r('second', font('Consolas')));
  assert.deepEqual(readValid(word(emptyNoT)).doc.blocks, [{ type: 'code', value: 'first\n\nsecond' }]);

  const separated =
    p(r('one', font('Consolas'))) +
    p('') +
    p(r('two', font('Consolas'))) +
    p(r('')) +
    p(r('three', font('Consolas'))) +
    p(r('', font('Calibri'))) +
    p(r('four', font('Consolas')));
  assert.deepEqual(readValid(word(separated)).doc.blocks, [
    { type: 'code', value: 'one' },
    { type: 'code', value: 'two' },
    { type: 'code', value: 'three' },
    { type: 'code', value: 'four' },
  ]);
});

test('DOCX round-trip keeps adjacent listings separate, preserves languages and trailing newlines/blank lines', () => {
  // Exact P2 #1 repro: adjacent different-language blocks with trailing blank lines.
  const repro = {
    blocks: [
      { type: 'code', lang: 'python', value: 'print(1)\n\n' },
      { type: 'code', lang: 'bash', value: 'echo 2' },
    ],
  };
  assert.deepEqual(readValid(toDocx(repro).data).doc.blocks, repro.blocks);

  // Adjacent same-language blocks, adjacent unlabeled blocks, whitespace-only blocks, and single/multiple trailing newlines.
  const edges = {
    blocks: [
      { type: 'code', lang: 'python', value: 'a = 1' },
      { type: 'code', lang: 'python', value: 'b = 2\n' },
      { type: 'code', value: 'plain one\n  \n' },
      { type: 'code', value: 'plain two\n\n\n' },
      { type: 'code', value: '\n' },
      { type: 'code', value: '  ' },
    ],
  };
  const round = readValid(toDocx(edges).data);
  assert.deepEqual(round.doc.blocks, edges.blocks);
  assert.equal('lang' in round.doc.blocks[2], false);
  assert.equal('lang' in round.doc.blocks[4], false);

  // Unlabeled empty code blocks emit nothing beyond the empty doc (matching writers-empty) and never merge neighbors;
  // styled (language-tagged) empty code blocks preserve their styled paragraph across DOCX export -> import.
  const emptyDoc = toDocx({ blocks: [] }).data;
  assert.deepEqual(toDocx({ blocks: [{ type: 'code', value: '' }] }).data, emptyDoc);
  assert.deepEqual(toDocx({ blocks: [{ type: 'code', lang: '', value: '' }] }).data, emptyDoc);
  assert.deepEqual(readValid(toDocx({ blocks: [{ type: 'code', lang: 'python', value: '' }] }).data).doc.blocks, [
    { type: 'code', lang: 'python', value: '' },
  ]);

  // Empty no-op blocks (empty paragraph or unlabeled empty code block) between two code blocks still keep them separate.
  const withEmptyBlocks = {
    blocks: [
      { type: 'code', lang: 'python', value: 'first()' },
      { type: 'paragraph', content: [] },
      { type: 'code', value: '' },
      { type: 'code', lang: 'python', value: 'second()' },
    ],
  };
  assert.deepEqual(readValid(toDocx(withEmptyBlocks).data).doc.blocks, [
    { type: 'code', lang: 'python', value: 'first()' },
    { type: 'code', lang: 'python', value: 'second()' },
  ]);
});

test('DOCX round-trip and import preserve special-character language names without collisions, and omit empty lang', () => {
  const langs = ['c', 'c++', 'c#', 'objective-c', 'f#', 'vb.net', 'x86_64', 'c/c++', 'text'];
  const input = {
    blocks: [
      ...langs.map((lang) => ({ type: 'code', lang, value: `// ${lang}` })),
      { type: 'code', lang: '', value: 'empty lang' },
      { type: 'code', lang: '   ', value: 'blank lang' },
      { type: 'code', value: 'missing lang' },
    ],
  };
  const round = readValid(toDocx(input).data);
  assert.deepEqual(round.doc.blocks, [
    ...langs.map((lang) => ({ type: 'code', lang, value: `// ${lang}` })),
    { type: 'code', value: 'empty lang' },
    { type: 'code', value: 'blank lang' },
    { type: 'code', value: 'missing lang' },
  ]);
  for (const b of round.doc.blocks.slice(-3)) assert.equal('lang' in b, false);

  // External Word documents with symbol-containing Code <Lang> style names also import accurately.
  const extStyles =
    styleDef('CodeCpp', 'Code C++') +
    styleDef('CodeCSharp', 'Code C#') +
    styleDef('CodeObjC', 'Code Objective-C') +
    styleDef('CodeAsm', 'Code x86_64');
  const extBody =
    styled('CodeCpp', r('int main() {}')) +
    styled('CodeCSharp', r('var x = 1;')) +
    styled('CodeObjC', r('@interface A @end')) +
    styled('CodeAsm', r('mov eax, 1'));
  assert.deepEqual(readValid(word(extBody, extStyles)).doc.blocks, [
    { type: 'code', lang: 'c++', value: 'int main() {}' },
    { type: 'code', lang: 'c#', value: 'var x = 1;' },
    { type: 'code', lang: 'objective-c', value: '@interface A @end' },
    { type: 'code', lang: 'x86_64', value: 'mov eax, 1' },
  ]);
});

test('Word import preserves trailing blank and whitespace-only styled Code paragraphs before prose, at EOF, and across double round-trip', () => {
  const codeStyle = styleDef('Code', 'Code') + styleDef('CodePython', 'Code Python') + styleDef('CodeBash', 'Code Bash');

  // Exact P2 #2 repro: trailing whitespace-only Code paragraph before normal prose.
  const beforeProse = styled('Code', r('a()')) + styled('Code', r('  ')) + p(r('After.'));
  assert.deepEqual(readValid(word(beforeProse, codeStyle)).doc.blocks, [
    { type: 'code', value: 'a()\n  ' },
    { type: 'paragraph', content: [text('After.')] },
  ]);

  // Trailing whitespace-only and empty Code paragraphs at EOF.
  const atEofSpace = styled('Code', r('a()')) + styled('Code', r('  '));
  assert.deepEqual(readValid(word(atEofSpace, codeStyle)).doc.blocks, [{ type: 'code', value: 'a()\n  ' }]);

  const atEofBlank = styled('Code', r('a()')) + styled('Code', '') + styled('Code', '');
  assert.deepEqual(readValid(word(atEofBlank, codeStyle)).doc.blocks, [{ type: 'code', value: 'a()\n\n' }]);

  // Trailing blank styled paragraph before another language listing and before an unstyled separator.
  const multi =
    styled('CodePython', r('print(1)')) +
    styled('CodePython', '') +
    styled('CodeBash', r('echo 2')) +
    styled('CodeBash', r('  ')) +
    p('') +
    styled('CodeBash', r('echo 3'));
  const firstImport = readValid(word(multi, codeStyle));
  const expected = [
    { type: 'code', lang: 'python', value: 'print(1)\n' },
    { type: 'code', lang: 'bash', value: 'echo 2\n  ' },
    { type: 'code', lang: 'bash', value: 'echo 3' },
  ];
  assert.deepEqual(firstImport.doc.blocks, expected);

  // Full DOCX -> portable-doc -> DOCX -> portable-doc double round-trip.
  const secondImport = readValid(toDocx(firstImport.doc).data);
  assert.deepEqual(secondImport.doc.blocks, expected);
});

test('DOCX round-trip handles JS replacement-pattern sequences in lang and legacy code aliases when value is empty', () => {
  // P2 #1 repro: $&, $$, $', $` in lang must never be expanded by String.prototype.replace into word/styles.xml.
  const dollarLangs = ['r$&', 'r$$', "r$'", 'r$`'];
  const dollarInput = {
    blocks: dollarLangs.map((lang) => ({ type: 'code', lang, value: 'x' })),
  };
  assert.deepEqual(validate(dollarInput), { ok: true });
  assert.deepEqual(readValid(toDocx(dollarInput).data).doc.blocks, dollarInput.blocks);

  // P2 #2 repro: empty value falls through to populated legacy aliases (code, content, text).
  const legacy = {
    blocks: [
      { type: 'code', value: '', code: 'echo legacy' },
      { type: 'code', value: '', content: 'from content' },
      { type: 'code', value: '', text: 'from text' },
    ],
  };
  assert.deepEqual(readValid(toDocx(legacy).data).doc.blocks, [
    { type: 'code', value: 'echo legacy' },
    { type: 'code', value: 'from content' },
    { type: 'code', value: 'from text' },
  ]);
});

test('DOCX round-trip preserves code stored as inline arrays without trailing newlines or dropping whitespace', () => {
  const input = {
    blocks: [
      { type: 'code', value: [{ type: 'text', value: 'echo hello' }] },
      { type: 'code', value: [{ type: 'text', value: '  ' }] },
      { type: 'code', value: [{ type: 'text', value: '  ' }], code: 'echo legacy' },
      { type: 'code', value: [{ type: 'text', value: '' }], code: 'echo legacy' },
      { type: 'code', value: [], code: 'echo fallback' },
      { type: 'code', value: [{ type: 'text', value: 'a' }, { type: 'hardBreak' }, { type: 'text', value: 'b' }] },
      { type: 'code', value: [{ type: 'strong', children: [{ type: 'text', value: 'const x = 1;' }] }] },
    ],
  };
  const expected = [
    { type: 'code', value: 'echo hello' },
    { type: 'code', value: '  ' },
    { type: 'code', value: '  ' },
    { type: 'code', value: 'echo fallback' },
    { type: 'code', value: 'a\nb' },
    { type: 'code', value: 'const x = 1;' },
  ];

  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, expected);

  // End-to-end CLI validate -> render --format docx -> import.
  const srcFile = path.join(tmp, 'inline-array-code.json');
  const docxFile = path.join(tmp, 'inline-array-code.docx');
  const outFile = path.join(tmp, 'inline-array-code-out.json');
  fs.writeFileSync(srcFile, JSON.stringify(input));
  const checked = run(['validate', srcFile]);
  assert.equal(checked.status, 0, checked.stderr);
  const rendered = run(['render', srcFile, '--format', 'docx', '-o', docxFile]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const imported = run(['import', docxFile, '-o', outFile]);
  assert.equal(imported.status, 0, imported.stderr);
  const doc = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks, expected);
});

test('DOCX round-trip preserves standalone wikilinks, deep nested inline code wrappers, and U+2028 language labels', () => {
  // P2 #1: standalone wikilink nodes (alias, target-only, and with children).
  const wikilinkInput = {
    blocks: [
      { type: 'code', value: [{ type: 'text', value: 'before ' }, { type: 'wikilink', target: 'Target', alias: 'Display' }, { type: 'text', value: ' after' }] },
      { type: 'code', value: [{ type: 'wikilink', target: 'Target' }] },
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', children: [{ type: 'text', value: 'Custom' }] }] },
    ],
  };
  assert.deepEqual(validate(wikilinkInput), { ok: true });
  assert.deepEqual(readValid(toDocx(wikilinkInput).data).doc.blocks, [
    { type: 'code', value: 'before Display after' },
    { type: 'code', value: 'Target' },
    { type: 'code', value: 'Custom' },
  ]);

  // P2 #2: deep valid nested inline wrappers (60+ levels, well beyond old MAX_DEPTH/2 = 50 cap).
  const wrap = (depth, leaf) => {
    let node = leaf;
    for (let i = 0; i < depth; i++) node = { type: 'strong', children: [node] };
    return node;
  };
  const deepInput = {
    blocks: [
      { type: 'code', value: [{ type: 'text', value: 'prefix ' }, wrap(60, { type: 'text', value: 'nested' })] },
      { type: 'code', value: [wrap(60, { type: 'text', value: 'deep' })], code: 'echo legacy' },
    ],
  };
  assert.deepEqual(validate(deepInput), { ok: true });
  assert.deepEqual(readValid(toDocx(deepInput).data).doc.blocks, [
    { type: 'code', value: 'prefix nested' },
    { type: 'code', value: 'deep' },
  ]);

  // P3: language labels containing U+2028 / U+2029 line separators round-trip cleanly.
  const lineSepInput = {
    blocks: [
      { type: 'code', lang: 'r\u2028x', value: 'x' },
      { type: 'code', lang: 'r\u2029y', value: 'y' },
    ],
  };
  assert.deepEqual(validate(lineSepInput), { ok: true });
  assert.deepEqual(readValid(toDocx(lineSepInput).data).doc.blocks, lineSepInput.blocks);
});

test('DOCX round-trip matches inline.js precedence for wikilink, legacy inline code children, blockref, chip, and valueref', () => {
  const input = {
    blocks: [
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', alias: 'Display', children: [{ type: 'text', value: 'Custom' }] }] },
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', children: [{ type: 'text', value: '' }] }] },
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', children: [{ type: 'text', value: 'Custom' }] }] },
      { type: 'code', value: [{ type: 'code', children: [{ type: 'text', value: 'inner' }] }] },
      { type: 'code', value: [{ type: 'blockref', anchor: 'sec-1' }] },
      { type: 'code', value: [{ type: 'chip', text: 'Status', note: 'OK' }] },
      { type: 'code', value: [{ type: 'valueref', resolved: '42', fallback: '0' }, { type: 'text', value: '/' }, { type: 'valueref', resolved: '', fallback: '0' }] },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, [
    { type: 'code', value: 'Display' },
    { type: 'code', value: 'Target' },
    { type: 'code', value: 'Custom' },
    { type: 'code', value: 'inner' },
    { type: 'code', value: '^sec-1' },
    { type: 'code', value: 'Status — OK' },
    { type: 'code', value: '42/0' },
  ]);
});

test('DOCX round-trip matches inline:text alias fallback and flat literal children under wikilink and inline code', () => {
  const input = {
    blocks: [
      // P2 #1: empty value on inline text leaf falls back to text alias (standalone and inside wikilink).
      { type: 'code', value: [{ type: 'text', value: '', text: 'echo legacy' }] },
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', children: [{ type: 'text', value: '', text: 'echo legacy' }] }] },
      // currentWhitespaceWins: true for inline:text -> whitespace-only value wins over text alias.
      { type: 'code', value: [{ type: 'text', value: '  ', text: 'echo legacy' }] },
      // P2 #2: replacing marks do not rewrite literal child text under wikilink or legacy inline code.children.
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', children: [{ type: 'text', value: 'Original', marks: [{ type: 'tag', name: 'marked' }] }] }] },
      { type: 'code', value: [{ type: 'code', children: [{ type: 'text', value: 'Original', marks: [{ type: 'tag', name: 'marked' }] }] }] },
      // Top-level replacing marks (flat = false) still rewrite text leaves as before.
      { type: 'code', value: [{ type: 'text', value: 'Original', marks: [{ type: 'tag', name: 'marked' }] }] },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, [
    { type: 'code', value: 'echo legacy' },
    { type: 'code', value: 'echo legacy' },
    { type: 'code', value: '  ' },
    { type: 'code', value: 'Original' },
    { type: 'code', value: 'Original' },
    { type: 'code', value: '#marked' },
  ]);
});

test('DOCX round-trip follows string and object legacy children on inline code and wikilink nodes', () => {
  const input = {
    blocks: [
      { type: 'code', value: [{ type: 'text', value: 'before ' }, { type: 'code', children: 'echo string' }, { type: 'text', value: ' after' }] },
      { type: 'code', value: [{ type: 'text', value: 'before ' }, { type: 'code', children: { type: 'text', value: 'echo object' } }, { type: 'text', value: ' after' }] },
      { type: 'code', value: [{ type: 'text', value: 'before ' }, { type: 'wikilink', target: 'Target', children: { type: 'code', children: 'echo nested' } }, { type: 'text', value: ' after' }] },
      { type: 'code', value: [{ type: 'wikilink', target: 'Target', children: 'echo wiki string' }] },
    ],
  };
  const expected = [
    { type: 'code', value: 'before echo string after' },
    { type: 'code', value: 'before echo object after' },
    { type: 'code', value: 'before echo nested after' },
    { type: 'code', value: 'echo wiki string' },
  ];

  // Direct round-trip + end-to-end CLI validate -> render --format docx -> import.
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, expected);

  const srcFile = path.join(tmp, 'non-array-children.json');
  const docxFile = path.join(tmp, 'non-array-children.docx');
  const outFile = path.join(tmp, 'non-array-children-out.json');
  fs.writeFileSync(srcFile, JSON.stringify(input));
  const checked = run(['validate', srcFile]);
  assert.equal(checked.status, 0, checked.stderr);
  const rendered = run(['render', srcFile, '--format', 'docx', '-o', docxFile]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const imported = run(['import', docxFile, '-o', outFile]);
  assert.equal(imported.status, 0, imported.stderr);
  const doc = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks, expected);
});

test('P2-1: paragraph inline writer preserves legacy children, content, aliases, wikilinks, and marks in parity with packages/text', () => {
  const input = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'code', children: 'echo code' }] },
      { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'code', children: 'echo code' }] }] },
      { type: 'paragraph', content: [{ type: 'strong', children: { type: 'code', children: 'echo obj' } }] },
      { type: 'paragraph', content: [{ type: 'wikilink', target: 'Target', children: { type: 'text', value: 'wiki label' } }] },
      { type: 'paragraph', content: [{ type: 'em', children: [{ type: 'wikilink', target: 'Target', children: { type: 'text', value: 'wiki label' } }] }] },
      { type: 'paragraph', content: [{ type: 'wikilink', target: 'Target', alias: 'Alias', children: { type: 'text', value: 'Ignored' } }] },
      { type: 'paragraph', content: [{ type: 'wikilink', target: 'Target', children: [{ type: 'text', value: '' }] }] },
      { type: 'paragraph', content: [{ type: 'text', value: '', text: 'legacy text', marks: ['italic'] }] },
      { type: 'paragraph', content: [{ type: 'code', text: 'wrong', children: 'expected' }] },
      { type: 'paragraph', content: [{ type: 'strong', content: 'from content' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'blockref', anchor: 'sec-1' },
          { type: 'text', value: ' ' },
          { type: 'chip', text: 'Status', note: 'OK' },
          { type: 'text', value: ' ' },
          { type: 'valueref', resolved: '', fallback: '0' },
        ],
      },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, [
    { type: 'paragraph', content: [{ type: 'code', value: 'echo code' }] },
    { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'code', value: 'echo code' }] }] },
    { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'code', value: 'echo obj' }] }] },
    { type: 'paragraph', content: [text('wiki label')] },
    { type: 'paragraph', content: [{ type: 'em', children: [text('wiki label')] }] },
    { type: 'paragraph', content: [text('Alias')] },
    { type: 'paragraph', content: [text('Target')] },
    { type: 'paragraph', content: [{ type: 'em', children: [text('legacy text')] }] },
    { type: 'paragraph', content: [{ type: 'code', value: 'expected' }] },
    { type: 'paragraph', content: [{ type: 'strong', children: [text('from content')] }] },
    { type: 'paragraph', content: [text('^sec-1 Status — OK 0')] },
  ]);
});

test('P2-2 & P2-3: code block alias precedence matches packages/text and supports block-level children', () => {
  const input = {
    blocks: [
      // P2-2: code.value has currentWhitespaceWins: false, so whitespace-only value falls back to non-whitespace alias.
      { type: 'code', value: '   ', code: 'echo fallback' },
      { type: 'code', value: '   ', content: 'from content' },
      { type: 'code', value: '   ', text: 'from text' },
      { type: 'code', value: '   ', code: '' },
      { type: 'code', value: '   ', code: '  ' },
      { type: 'code', value: '', code: '  ' },
      // P2-2: inline:code ignores text and reads children (and whitespace value wins over children).
      { type: 'code', value: [{ type: 'code', text: 'wrong', children: 'expected' }] },
      { type: 'code', value: [{ type: 'code', value: '  ', children: 'ignored' }] },
      // code.lang also has currentWhitespaceWins: false.
      { type: 'code', lang: '  ', language: 'python', value: 'print(1)' },
      // P2-3: block-level children (number 0, string, single object, non-empty array) and precedence behind value/code/content/text.
      { type: 'code', children: 0 },
      { type: 'code', children: 'echo string' },
      { type: 'code', children: { type: 'text', value: 'echo object' } },
      { type: 'code', children: [{ type: 'text', value: 'echo array' }] },
      { type: 'code', value: '   ', children: 'echo child fallback' },
      { type: 'code', value: '   ', children: 0 },
      { type: 'code', text: 'from text', children: 'from children' },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, [
    { type: 'code', value: 'echo fallback' },
    { type: 'code', value: 'from content' },
    { type: 'code', value: 'from text' },
    { type: 'code', value: '   ' },
    { type: 'code', value: '   ' },
    { type: 'code', value: '  ' },
    { type: 'code', value: 'expected' },
    { type: 'code', value: '  ' },
    { type: 'code', lang: 'python', value: 'print(1)' },
    { type: 'code', value: '0' },
    { type: 'code', value: 'echo string' },
    { type: 'code', value: 'echo object' },
    { type: 'code', value: 'echo array' },
    { type: 'code', value: 'echo child fallback' },
    { type: 'code', value: '0' },
    { type: 'code', value: 'from text' },
  ]);
});

test('P2-4: empty styled code blocks round-trip through DOCX export and import without breaking adjacent separation', () => {
  const input = {
    blocks: [
      { type: 'code', lang: 'python', value: '' },
      { type: 'code', lang: 'python', value: [] },
      { type: 'code', language: 'bash', value: '' },
      { type: 'code', lang: 'python', value: 'print(1)' },
    ],
  };
  const expected = [
    { type: 'code', lang: 'python', value: '' },
    { type: 'code', lang: 'python', value: '' },
    { type: 'code', lang: 'bash', value: '' },
    { type: 'code', lang: 'python', value: 'print(1)' },
  ];
  assert.deepEqual(validate(input), { ok: true });
  const first = readValid(toDocx(input).data);
  assert.deepEqual(first.doc.blocks, expected);
  // Double round-trip stays identical.
  assert.deepEqual(readValid(toDocx(first.doc).data).doc.blocks, expected);
});

test('P2-5: monospace listings preserve leading and trailing whitespace-only lines before prose and at EOF without turning spacers into code', () => {
  // Leading and trailing whitespace-only Consolas paragraphs before prose.
  const beforeProse =
    p(r('  ', font('Consolas'))) +
    p(r('x', font('Consolas'))) +
    p(r('   ', font('Consolas'))) +
    p(r('After.'));
  assert.deepEqual(readValid(word(beforeProse)).doc.blocks, [
    { type: 'code', value: '  \nx\n   ' },
    { type: 'paragraph', content: [text('After.')] },
  ]);

  // Leading and trailing whitespace-only Consolas paragraphs at EOF.
  const atEof =
    p(r('  ', font('Consolas'))) +
    p(r('x', font('Consolas'))) +
    p(r('   ', font('Consolas')));
  assert.deepEqual(readValid(word(atEof)).doc.blocks, [
    { type: 'code', value: '  \nx\n   ' },
  ]);

  // Monospace paragraph style with leading and trailing whitespace-only lines before prose.
  const styles = styleDef('Listing', 'Listing', `<w:rPr>${font('Inconsolata')}</w:rPr>`);
  const styledMono =
    styled('Listing', r('  ')) +
    styled('Listing', r('alpha')) +
    styled('Listing', r('   ')) +
    p(r('After.'));
  assert.deepEqual(readValid(word(styledMono, styles)).doc.blocks, [
    { type: 'code', value: '  \nalpha\n   ' },
    { type: 'paragraph', content: [text('After.')] },
  ]);

  // Empty and whitespace-only spacer paragraphs between normal prose never become code blocks.
  const spacers =
    p(r('Before.')) +
    p('') +
    p(r('   ')) +
    p(r('  ', font('Consolas'))) +
    styled('Listing', '') +
    p(r('After.'));
  assert.deepEqual(readValid(word(spacers, styles)).doc.blocks, [
    { type: 'paragraph', content: [text('Before.')] },
    { type: 'paragraph', content: [text('After.')] },
  ]);
});

test('P2-1 (re-review): direct marks on legacy inline code, wikilink, and wrapper nodes are preserved in DOCX paragraphs', () => {
  const input = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'code', children: 'echo code', marks: ['bold'] }] },
      { type: 'paragraph', content: [{ type: 'wikilink', target: 'Target', children: { type: 'text', value: 'wiki label' }, marks: ['italic'] }] },
      {
        type: 'paragraph',
        content: [
          {
            type: 'wikilink',
            target: 'Target',
            children: { type: 'text', value: 'styled link' },
            marks: ['italic', 'strike', 'code', { type: 'link', href: 'https://example.com/wiki' }],
          },
        ],
      },
      { type: 'paragraph', content: [{ type: 'strong', marks: ['italic'], children: { type: 'text', value: 'both' } }] },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'code', value: 'echo code' }] }] },
    { type: 'paragraph', content: [{ type: 'em', children: [text('wiki label')] }] },
    {
      type: 'paragraph',
      content: [
        {
          type: 'link',
          href: 'https://example.com/wiki',
          children: [{ type: 'em', children: [{ type: 'strikethrough', children: [{ type: 'code', value: 'styled link' }] }] }],
        },
      ],
    },
    { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'em', children: [text('both')] }] }] },
  ]);
});

test('P2-2/P2-3 (re-review): selected non-empty array or object code field returns immediately without falling through to lower-priority aliases', () => {
  const input = {
    blocks: [
      { type: 'code', value: [{ type: 'text', value: '' }], code: 'obsolete' },
      { type: 'code', value: [{ type: 'text', value: '' }], children: 0 },
      { type: 'code', lang: 'python', value: [{ type: 'text', value: '' }], code: 'obsolete' },
      { type: 'code', lang: 'bash', value: [{ type: 'text', value: '' }], children: 0 },
      { type: 'code', code: [{ type: 'text', value: '' }], text: 'obsolete', children: 'obsolete' },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  assert.deepEqual(readValid(toDocx(input).data).doc.blocks, [
    { type: 'code', lang: 'python', value: '' },
    { type: 'code', lang: 'bash', value: '' },
  ]);
});

test('P2-5 (re-review): blank Consolas paragraph after styled Code Python preserves leading line for immediately following Consolas listing', () => {
  const styles = styleDef('CodePython', 'Code Python') + styleDef('CodeBash', 'Code Bash');
  const body =
    styled('CodePython', r('a')) +
    p(r('  ', font('Consolas'))) +
    p(r('x', font('Consolas'))) +
    p(r('   ', font('Consolas')));
  assert.deepEqual(readValid(word(body, styles)).doc.blocks, [
    { type: 'code', lang: 'python', value: 'a' },
    { type: 'code', value: '  \nx\n   ' },
  ]);

  // Same before trailing prose.
  assert.deepEqual(readValid(word(body + p(r('After.')), styles)).doc.blocks, [
    { type: 'code', lang: 'python', value: 'a' },
    { type: 'code', value: '  \nx\n   ' },
    { type: 'paragraph', content: [text('After.')] },
  ]);

  // Discarded when prose, EOF, or another styled block follows instead of an unstyled monospace listing.
  const beforeProse = styled('CodePython', r('a')) + p(r('  ', font('Consolas'))) + p(r('After.'));
  assert.deepEqual(readValid(word(beforeProse, styles)).doc.blocks, [
    { type: 'code', lang: 'python', value: 'a' },
    { type: 'paragraph', content: [text('After.')] },
  ]);
  const atEof = styled('CodePython', r('a')) + p(r('  ', font('Consolas')));
  assert.deepEqual(readValid(word(atEof, styles)).doc.blocks, [
    { type: 'code', lang: 'python', value: 'a' },
  ]);
  const beforeOtherStyled = styled('CodePython', r('a')) + p(r('  ', font('Consolas'))) + styled('CodeBash', r('b'));
  assert.deepEqual(readValid(word(beforeOtherStyled, styles)).doc.blocks, [
    { type: 'code', lang: 'python', value: 'a' },
    { type: 'code', lang: 'bash', value: 'b' },
  ]);
});

test('P2-1 & P2-2 (origin/main regression guards): nested link inside wikilink keeps hyperlink and text-only legacy inline code renders', () => {
  const input = {
    blocks: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'wikilink',
            target: 'Target',
            children: [{ type: 'link', href: 'https://example.com/nested', children: [{ type: 'text', value: 'wiki label' }] }],
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', value: 'Before ' },
          { type: 'code', text: 'echo legacy' },
          { type: 'text', value: ' after' },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'code', text: 'echo bold', marks: ['bold'] },
          { type: 'text', value: ' ' },
          { type: 'code', text: 'wrong', children: 'expected' },
        ],
      },
      { type: 'code', value: [{ type: 'code', text: 'echo legacy' }] },
      { type: 'code', value: [{ type: 'code', text: 'wrong', children: 'expected' }] },
    ],
  };
  assert.deepEqual(validate(input), { ok: true });
  const docx = toDocx(input).data;
  const got = readValid(docx);
  assert.deepEqual(got.doc.blocks, [
    {
      type: 'paragraph',
      content: [{ type: 'link', href: 'https://example.com/nested', children: [text('wiki label')] }],
    },
    {
      type: 'paragraph',
      content: [text('Before '), { type: 'code', value: 'echo legacy' }, text(' after')],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'strong', children: [{ type: 'code', value: 'echo bold' }] },
        text(' '),
        { type: 'code', value: 'expected' },
      ],
    },
    { type: 'code', value: 'echo legacy' },
    { type: 'code', value: 'expected' },
  ]);
});
