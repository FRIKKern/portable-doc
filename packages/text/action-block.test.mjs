// SPDX-License-Identifier: Apache-2.0
// An action block (a call-to-action button) is a link in every format: a link styled as a button by its
// priority in HTML and email, [label](href) in Markdown, its label and address in plain text, a link in
// Slack and Discord. An address no writer links (javascript:) leaves its label alone, never a dead button.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

const action = (label, href, priority) => ({ type: 'action', label, href, ...(priority ? { priority } : {}) });
const start = action('Start', 'https://x', 'primary');
const bad = action('Start', 'javascript:alert(1)', 'primary');
const anchor = (html) => /<a [^>]*>Start<\/a>/.exec(html)?.[0] ?? null;

test('a primary action is a link styled as a button in HTML and email, never a <button>', () => {
  const html = renderPortableDocument({ blocks: [start] });
  assert.match(anchor(html), /href="https:\/\/x"/);
  assert.match(anchor(html), /class="bp-button bp-button--primary"/);
  assert.doesNotMatch(html, /<button/);
  const email = anchor(toEmailHtml([start]));
  assert.match(email, /^<a href="https:\/\/x" style="display:inline-block;[^"]*background:#1e5347;color:#ffffff"/);
  assert.doesNotMatch(toEmailHtml([start]), /<button|\sclass=/);
});

test('a secondary action is an outlined button in email', () => {
  const email = anchor(toEmailHtml([action('Start', 'https://x', 'secondary')]));
  assert.match(email, /border:1px solid #1e5347;[^"]*background:#ffffff;color:#1e5347"/);
  assert.equal(anchor(toEmailHtml([action('Start', 'https://x')])), email, 'no priority reads as secondary');
});

test('Markdown writes [Start](https://x), plain text its label and address, chat a link', () => {
  assert.equal(toMarkdown([start]), '[Start](https://x)\n');
  assert.equal(toPlainText([start]), 'Start (https://x)\n');
  assert.deepEqual(toChatMessages([start], { flavor: 'slack' }), ['<https://x|Start>']);
  assert.deepEqual(toChatMessages([start], { flavor: 'discord' }), ['[Start](<https://x>)']);
});

test('a javascript: address writes only the label, in every format', () => {
  assert.equal(toMarkdown([bad]), 'Start\n');
  assert.equal(toPlainText([bad]), 'Start\n');
  assert.deepEqual(toChatMessages([bad], { flavor: 'slack' }), ['Start']);
  assert.deepEqual(toChatMessages([bad], { flavor: 'discord' }), ['Start']);
  const email = toEmailHtml([bad]);
  assert.ok(email.includes('>Start</p>'), email);
  assert.doesNotMatch(email, /<a |javascript/);
  assert.doesNotMatch(renderPortableDocument({ blocks: [bad] }), /javascript:/);
});
