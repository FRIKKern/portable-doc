import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

// The email example's message, run against the workspace packages so the example cannot rot.
// Importing it writes nothing: only `npm start` in examples/email writes out/.

const eml = new URL('../examples/email/out/starter.eml', import.meta.url);
const stamp = () => (fs.existsSync(eml) ? fs.statSync(eml).mtimeMs : null);
const before = stamp();
const { emailOf } = await import('../examples/email/src/email.mjs');
const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

/** The message's headers as a string and each part as { headers, body } with its body decoded. */
function parse(message) {
  const [head, ...rest] = message.split('\r\n\r\n');
  const boundaries = [...head.matchAll(/boundary="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(boundaries.length, 1, 'one boundary');
  const [boundary] = boundaries;
  const chunks = rest.join('\r\n\r\n').split(`--${boundary}`);
  assert.equal(chunks.at(-1), '--\r\n', 'the closing delimiter ends the message');
  const parts = chunks.slice(1, -1).map((c) => {
    const [headers, body] = c.replace(/^\r\n/, '').split('\r\n\r\n');
    assert.match(headers, /Content-Transfer-Encoding: base64/);
    assert.match(headers, /charset=UTF-8/);
    return { headers, body: Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8') };
  });
  return { head, parts };
}

test('the starter mails as one text part and one html part', () => {
  const { head, parts } = parse(emailOf(starter, { from: 'docs@example.com', to: 'reader@example.com' }));
  assert.match(head, /^From: docs@example\.com\r\nTo: reader@example\.com\r\n/);
  assert.match(head, /\r\nMIME-Version: 1\.0\r\nContent-Type: multipart\/alternative; boundary="/);
  assert.equal(parts.length, 2);
  const [text, html] = parts;
  assert.match(text.headers, /Content-Type: text\/plain/);
  assert.match(html.headers, /Content-Type: text\/html/);
  for (const line of text.body.split('\n')) assert.ok([...line].length <= 72, `over 72 cells: ${line}`);
  assert.match(text.body, /spec\s\[1\]/);
  assert.match(text.body, /^\[1\] https:\/\/github\.com\/FRIKKern\/portable-doc\/blob\/main\/SPEC\.md$/m);
  const first = starter.blocks.find((b) => b.type === 'heading');
  assert.match(head, new RegExp(`\r\nSubject: ${first.text}\r\n`));
  assert.ok(html.body.includes(first.text), 'the html part holds the first heading');
  assert.match(html.body, /<h1[^>]*>Hello, PortableDoc<\/h1>/);
});

test('a title that is not ASCII is an RFC 2047 subject', () => {
  const { head } = parse(emailOf({ title: 'Møte', blocks: starter.blocks }));
  const m = /\r\nSubject: =\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=\r\n/.exec(head);
  assert.ok(m, head);
  assert.equal(Buffer.from(m[1], 'base64').toString('utf8'), 'Møte');
});

test('a line break in a subject cannot start a header', () => {
  const { head } = parse(emailOf(starter, { subject: 'Hi\r\nBcc: someone@example.com' }));
  assert.doesNotMatch(head, /^Bcc:/m);
});

test('importing the example writes nothing', () => {
  assert.equal(stamp(), before);
});
