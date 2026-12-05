// SPDX-License-Identifier: Apache-2.0
// An action block (a call-to-action button) is a link of its label in every writer: a button-styled
// link in email (filled for priority primary, outlined for any other), [label](href) in Markdown,
// "label (href)" in plain text and chat messages (Slack and Discord link the address themselves), a link
// in Slack Block Kit; an address that is not http, https, mailto or relative is written as the label alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText, toSlackBlocks } from './index.js';

const action = (label, href, priority) => ({ type: 'action', label, href, ...(priority ? { priority } : {}) });
const doc = (...blocks) => ({ blocks });
const start = doc(action('Start', 'https://example.com/start', 'primary'));
const unsafe = doc(action('Start', 'javascript:alert(1)', 'primary'));

test('email writes a primary action as a filled button link and any other as an outlined one', () => {
  const primary = toEmailHtml(start);
  const link = primary.match(/<a href="https:\/\/example\.com\/start" style="([^"]*)">Start<\/a>/);
  assert.ok(link, primary);
  assert.match(link[1], /display:inline-block/);
  assert.match(link[1], /background:#1e5347/);
  assert.match(link[1], /color:#ffffff/);
  assert.match(link[1], /text-decoration:none/);
  const secondary = toEmailHtml(doc(action('Later', 'mailto:desk@example.com', 'secondary'))).match(/<a href="mailto:desk@example\.com" style="([^"]*)">Later<\/a>/);
  assert.ok(secondary);
  assert.match(secondary[1], /background:#ffffff/);
  assert.match(secondary[1], /border:2px solid #1e5347/);
  assert.doesNotMatch(toEmailHtml(start), /<button/);
});

test('Markdown writes [label](href), plain text and chat messages label (href), Block Kit a link', () => {
  assert.equal(toMarkdown(start).trim(), '[Start](https://example.com/start)');
  assert.equal(toPlainText(start).trim(), 'Start (https://example.com/start)');
  assert.deepEqual(toChatMessages(start, { flavor: 'slack' }), ['Start (https://example.com/start)']);
  assert.deepEqual(toChatMessages(start, { flavor: 'discord' }), ['Start (https://example.com/start)']);
  assert.equal(toSlackBlocks(start).messages[0].blocks[0].text.text, '<https://example.com/start|Start>');
});

test('chat formats escape the label', () => {
  assert.deepEqual(toChatMessages(doc(action('Fish & <chips>', 'https://example.com/f')), { flavor: 'slack' }), ['Fish &amp; &lt;chips&gt; (https://example.com/f)']);
  assert.deepEqual(toChatMessages(doc(action('Fish & <chips>', 'https://example.com/f')), { flavor: 'discord' }), ['Fish & \\<chips\\> (https://example.com/f)']);
});

test('a javascript: address writes the label alone in every writer', () => {
  assert.equal(toMarkdown(unsafe).trim(), 'Start');
  assert.equal(toPlainText(unsafe).trim(), 'Start');
  assert.deepEqual(toChatMessages(unsafe, { flavor: 'slack' }), ['Start']);
  assert.deepEqual(toChatMessages(unsafe, { flavor: 'discord' }), ['Start']);
  assert.equal(toSlackBlocks(unsafe).messages[0].blocks[0].text.text, 'Start');
  const email = toEmailHtml(unsafe);
  assert.doesNotMatch(email, /<a |javascript/);
  assert.match(email, />Start<\/p>/);
});
