import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { emailOf } from '../examples/email/src/email.mjs';

// The email example's message, run against the text workspace so the example cannot rot.
// Importing it writes nothing: only `npm start` in examples/email writes out/.

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const cellWidth = (s) => [...s].reduce((n, c) => n + (/\p{Emoji_Presentation}|[一-鿿]/u.test(c) ? 2 : 1), 0);

/** The message's headers (folded lines joined), its boundary and its parts' headers and decoded bodies. */
function parse(eml) {
  const [head, ...rest] = eml.split('\r\n\r\n');
  const headers = head.replace(/\r\n /g, ' ');
  const boundaries = [...headers.matchAll(/boundary="([^"]+)"/g)].map((m) => m[1]);
  const parts = rest.join('\r\n\r\n').split(`--${boundaries[0]}`).slice(1, -1).map((p) => {
    const [ph, body] = p.replace(/^\r\n/, '').split('\r\n\r\n');
    return { headers: ph, body: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8') };
  });
  return { headers, boundaries, parts, closed: eml.endsWith(`--${boundaries[0]}--\r\n`) };
}

test('the starter mails as one multipart/alternative message with a text and an html part', () => {
  const { headers, boundaries, parts, closed } = parse(emailOf(starter, { from: 'a@example.com', to: 'b@example.com' }));
  assert.equal(boundaries.length, 1, 'one boundary');
  assert.match(headers, /^MIME-Version: 1\.0$/m);
  assert.match(headers, /^Content-Type: multipart\/alternative; boundary="/m);
  assert.match(headers, /^From: a@example\.com$/m);
  assert.match(headers, /^Subject: Hello, PortableDoc$/m, 'no title, so the first heading');
  assert.ok(closed, 'the closing boundary ends the message');
  assert.equal(parts.length, 2);
  assert.match(parts[0].headers, /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64/);
  assert.match(parts[1].headers, /Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64/);

  const text = parts[0].body;
  for (const l of text.split(/\r\n/)) assert.ok(cellWidth(l) <= 72, `too wide: ${JSON.stringify(l)}`);
  assert.match(text, /spec\s\[1\]/, 'the link reads as text [1]');
  assert.match(text, /^\[1\] https:\/\/github\.com\/FRIKKern\/portable-doc\/blob\/main\/SPEC\.md$/m, 'and its note');
  assert.ok(parts[1].body.includes('Hello, PortableDoc</h1>'), "the html part holds the starter's first heading");
  const html = new JSDOM(parts[1].body).window.document;
  assert.equal(html.querySelector('a').href, 'https://github.com/FRIKKern/portable-doc/blob/main/SPEC.md');
  assert.equal(html.querySelector('a').textContent, 'spec');
  assert.equal(html.querySelector('style, link, [class]'), null, 'no page stylesheet needed');
});

// Compare complete elements from the synced mail reference, independently of either writer.
test('the decoded message keeps the reference heading, paragraph and all five callout tones', () => {
  const tones = ['info', 'success', 'warning', 'danger', 'neutral'];
  const blocks = [
    { type: 'heading', level: 1, text: 'Heading One' },
    { type: 'paragraph', text: 'A plain body paragraph.' },
    ...tones.map((tone) => ({ type: 'callout', tone, text: `${tone} body` })),
  ];
  const { parts } = parse(emailOf(blocks));
  const lines = [
    'Heading One', 'A plain body paragraph.',
    'Info: info body', 'Success: success body', 'Warning: warning body', 'Danger: danger body', 'Neutral: neutral body',
  ];
  assert.equal(parts[0].body, lines.join('\r\n\r\n') + '\r\n');

  const reference = fs.readFileSync(new URL('../goldens/email.html', import.meta.url), 'utf8');
  const column = JSDOM.fragment(reference).firstElementChild;
  const expected = column.querySelectorAll(':scope > h1, :scope > p:first-of-type, :scope > div:has(> div > span)');
  assert.equal(expected.length, blocks.length);
  const sample = column.cloneNode(false);
  for (const el of expected) sample.append(el);
  const body = new JSDOM(parts[1].body).window.document.body;
  assert.equal(body.innerHTML.trim(), sample.outerHTML);
});

test('fields and embedded paper names stay readable as text in both alternatives', () => {
  const { parts } = parse(emailOf({ blocks: [
    { type: 'field-number', label: 'Weight', value: 2.5, unit: 'kg' },
    { type: 'embed', target: 'Field <notes> & plans' },
  ] }));
  assert.equal(parts[0].body, 'Weight: 2.5 kg\r\n\r\n↪ Field <notes> & plans\r\n');
  const body = new JSDOM(parts[1].body).window.document.body;
  assert.deepEqual([...body.querySelectorAll('p')].map((p) => p.textContent), ['Weight: 2.5 kg', '↪ Field <notes> & plans']);
});

test('a title that is not ASCII is an RFC 2047 encoded word', () => {
  const { headers } = parse(emailOf({ title: 'Møte', blocks: starter.blocks }));
  assert.match(headers, /^Subject: =\?UTF-8\?B\?TcO4dGU=\?=$/m);
  const long = parse(emailOf({ title: 'Møte '.repeat(20), blocks: [] })).headers.match(/^Subject: (.*)$/m)[1];
  const words = long.split(' ');
  assert.ok(words.length > 1, 'a long subject splits into several words');
  for (const w of words) assert.ok(w.length <= 75 && /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/.test(w), w);
  const decoded = words.map((w) => Buffer.from(w.slice(10, -2), 'base64').toString('utf8')).join('');
  assert.equal(decoded, 'Møte '.repeat(20).trim());
});

test('an address with a line break cannot add a header', () => {
  assert.match(emailOf(starter, { to: 'b@example.com\r\nBcc: c@example.com' }), /^To: b@example\.com Bcc: c@example\.com$/m);
  assert.throws(() => emailOf(starter, { from: 'Åse <a@example.com>' }), TypeError);
});
