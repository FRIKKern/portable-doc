import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readHtml } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const LINES = [
  '<!doctype html>',
  '<html lang="nb">',
  '<head><title>Plan</title></head>',
  '<body>',
  '<h2>Steg</h2>',
  '<ul><li>en</li><li>to</li></ul>',
  '<table><thead><tr><th>Navn</th><th>Tall</th></tr></thead><tbody><tr><td>a</td><td>1</td></tr></tbody></table>',
  '<p><img src="./img/kart.png" alt="Kart"></p>',
  "<script>fetch('https://example.com/x'); document.write('<form><iframe src=\"https://example.com\">');</script>",
  '</body>',
  '</html>',
];
const PAGE = LINES.join('\n');
const SCRIPT_LINE = LINES.findIndex((l) => l.startsWith('<script')) + 1;

const call = async (args) => {
  const reply = await callTool({}, 'import_html', args);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent;
};

test('import_html is listed, local, read-only and idempotent, takes html and base_url and says it fetches nothing', () => {
  const tool = TOOLS.find((t) => t.name === 'import_html');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['html']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['html', 'base_url']);
  assert.match(tool.description, /never fetches/);
});

test('a page gives the doc readHtml reads, its title and lang, and a notice for its script', async () => {
  const { doc, notices } = await call({ html: PAGE });
  const read = readHtml(PAGE);
  assert.deepEqual(doc, { title: 'Plan', meta: { lang: 'nb' }, blocks: read.blocks });
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks.map((b) => b.type).slice(0, 3), ['heading', 'list', 'table']);
  assert.ok(JSON.stringify(doc).includes('"./img/kart.png"'), 'the image stays relative without base_url');
  assert.deepEqual(notices.filter((n) => n.code !== 'html_dropped'), read.notices);
  // The <form> and <iframe> inside the script are its text, not elements.
  assert.deepEqual(notices.filter((n) => n.code === 'html_dropped'), [{ code: 'html_dropped', path: '/blocks', line: SCRIPT_LINE, element: 'script', count: 1 }]);
});

test('base_url makes the relative image full, on the result only', async () => {
  const { doc } = await call({ html: PAGE, base_url: 'https://example.org/a/' });
  const text = JSON.stringify(doc);
  assert.ok(text.includes('"https://example.org/a/img/kart.png"'), text);
  assert.ok(!text.includes('"./img/kart.png"'));
  assert.deepEqual(validate(doc), { ok: true });
});

test('the tool never calls fetch, whatever addresses the page and base_url name', async () => {
  const before = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    throw new Error('import_html fetched');
  };
  try {
    const html = `${PAGE}<iframe src="https://video.example.net/e/1"></iframe><a href="./b.html">b</a><link rel="stylesheet" href="https://example.com/s.css">`;
    const { notices } = await call({ html, base_url: 'https://example.org/a/' });
    assert.deepEqual(notices.find((n) => n.element === 'iframe')?.hosts, ['video.example.net']);
  } finally {
    globalThis.fetch = before;
  }
  assert.equal(calls, 0);
});

test('with no <title> the first level-1 heading is the title; style, form and iframe are named', async () => {
  const html = '<style>p{}</style>\n<h2>Før</h2><h1>Hoved <em>tittel</em></h1>\n<form><input name="q"></form><iframe src="/x"></iframe><iframe src="https://b.example"></iframe>';
  const { doc, notices } = await call({ html });
  assert.equal(doc.title, 'Hoved tittel');
  assert.equal(doc.meta, undefined);
  const dropped = notices.filter((n) => n.code === 'html_dropped').map(({ element, count, line, hosts }) => ({ element, count, line, hosts }));
  assert.deepEqual(dropped, [
    { element: 'style', count: 1, line: 1, hosts: undefined },
    { element: 'form', count: 1, line: 3, hosts: undefined },
    { element: 'iframe', count: 2, line: 3, hosts: ['b.example'] },
  ]);
});

test('html that is not a string, or a base_url that is not a full http address, is InvalidParams', async () => {
  for (const args of [{ html: 5 }, { html: null }, { html: ['<p>x</p>'] }, {}, { html: '<p>x</p>', base_url: 'a/b' }, { html: '<p>x</p>', base_url: 'file:///tmp/' }, { html: '<p>x</p>', base_url: 7 }]) {
    await assert.rejects(callTool({}, 'import_html', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, JSON.stringify(args));
      assert.match(e.message, /html|base_url/);
      return true;
    });
  }
});
