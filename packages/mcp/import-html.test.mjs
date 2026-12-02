import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readHtml } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

// Synthetic page: a title, lang nb, an h2, a list, a table, a relative image and a script.
const PAGE = [
  '<!DOCTYPE html>',
  '<html lang="nb">',
  '<head><title>Plan</title><script src="https://example.org/track.js"></script></head>',
  '<body>',
  '<h2>Steps</h2>',
  '<ul><li>draft</li><li>review</li></ul>',
  '<table><tr><th>Step</th><th>Owner</th></tr><tr><td>draft</td><td>writer</td></tr></table>',
  '<p><img src="./img/plan.png" alt="The plan"></p>',
  '<p>Read <a href="../next.html">next</a></p>',
  '<script>window.alert(1)</script>',
  '</body></html>',
].join('\n');

const call = async (args) => (await callTool({}, 'import_html', args)).structuredContent;
const find = (blocks, type) => JSON.stringify(blocks).includes(`"type":"${type}"`);

test('import_html is listed, local, read-only and idempotent, takes html, base_url and whole_page, and says it never fetches', () => {
  const tool = TOOLS.find((t) => t.name === 'import_html');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['html']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['html', 'base_url', 'whole_page']);
  assert.match(tool.description, /never fetches anything/);
});

test('a page gives the blocks readHtml gives, its title and lang, a valid doc and a script notice', async () => {
  const { doc, notices } = await call({ html: PAGE });
  assert.deepEqual(doc.blocks, readHtml(PAGE).blocks);
  assert.equal(doc.title, 'Plan');
  assert.deepEqual(doc.meta, { lang: 'nb' });
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.blocks[0].type, 'heading');
  for (const type of ['list', 'table', 'image']) assert.ok(find(doc.blocks, type), `no ${type} block`);
  const script = notices.find((n) => n.code === 'element_dropped' && n.element === 'script');
  assert.equal(script.count, 2);
  assert.equal(script.line, 3);
  assert.equal(notices.filter((n) => n.code === 'element_dropped').length, 1);
});

test('base_url makes the relative image and link full in the result only', async () => {
  const { doc } = await call({ html: PAGE, base_url: 'https://example.org/a/' });
  const json = JSON.stringify(doc.blocks);
  assert.ok(json.includes('"src":"https://example.org/a/img/plan.png"'), json);
  assert.ok(json.includes('"href":"https://example.org/next.html"'), json);
  assert.ok(!json.includes('"src":"./img/plan.png"'));
});

test('with no <title> the first h1 names the doc; style, form and iframe each get one notice', async () => {
  const html = '<style>p{}</style><h1>Hello <em>there</em></h1><form><input name="q"><button>Go</button></form><!-- <iframe src="https://hidden.example"> --><iframe src="https://maps.example.net/x"></iframe>';
  const { doc, notices } = await call({ html });
  assert.equal(doc.title, 'Hello there');
  assert.equal(doc.meta, undefined);
  assert.deepEqual(notices.filter((n) => n.code === 'element_dropped').map((n) => [n.element, n.count]), [['style', 1], ['form', 1], ['iframe', 1]]);
  assert.deepEqual(notices.find((n) => n.element === 'iframe').hosts, ['maps.example.net']);
});

test('whole_page: true keeps the header the article read leaves out, as import --whole-page does', async () => {
  const html = '<header><p>Kept</p></header><p>Body</p>';
  const whole = await call({ html, whole_page: true });
  assert.deepEqual(whole.doc.blocks, readHtml(html, { wholePage: true }).blocks);
  const texts = JSON.stringify(whole.doc.blocks);
  assert.ok(texts.includes('Kept') && texts.includes('Body'), texts);
  assert.equal(whole.doc.blocks.filter((b) => b.type === 'paragraph').length, 2);
  assert.equal(whole.notices.find((n) => n.code === 'page_parts_left_out'), undefined);
  const article = await call({ html });
  assert.ok(!JSON.stringify(article.doc.blocks).includes('Kept'));
  assert.ok(article.notices.find((n) => n.code === 'page_parts_left_out'));
  assert.deepEqual((await call({ html, whole_page: false })).doc.blocks, article.doc.blocks);
});

test('the tool never calls fetch, for addresses in the HTML or base_url', async () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error('import_html must not fetch');
  };
  try {
    const html = `${PAGE}<iframe src="https://example.net/frame"></iframe><link rel="stylesheet" href="https://example.net/a.css"><img src="https://example.net/b.png">`;
    const reply = await callTool({}, 'import_html', { html, base_url: 'https://example.org/a/' });
    assert.equal(reply.isError, undefined);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls, []);
});

test('a non-string html, a bad base_url, a non-boolean whole_page and an unknown argument are InvalidParams', async () => {
  for (const args of [{}, { html: 1 }, { html: null }, { html: ['<p>x</p>'] }, { html: '<p>x</p>', base_url: 'img/' }, { html: '<p>x</p>', base_url: 'ftp://example.org/' }, { html: '<p>x</p>', base_url: 3 }, { html: '', doc: {} }, { html: '<p>x</p>', whole_page: 'yes' }]) {
    await assert.rejects(callTool({}, 'import_html', args), (e) => e.code === ErrorCode.InvalidParams, JSON.stringify(args));
  }
});
