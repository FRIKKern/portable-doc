// SPDX-License-Identifier: Apache-2.0
// eyebrow and pre-gate-badge blocks write readable text in every text writer: an eyebrow is a small
// label line above the heading it introduces (italic in Markdown, its words in plain text, a small
// uppercase line in email); a badge is "[label: tone]", the tone always a word and never a colour
// alone, a link to its anchor where the format has links, then its title.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

const kicker = [{ type: 'eyebrow', text: 'Dispatches' }, { type: 'heading', level: 2, text: 'Harbour news' }];
const badge = { type: 'pre-gate-badge', label: 'Beta', tone: 'warning', title: 'One table header renders empty', anchor: 'byline' };

test('an eyebrow writes a label line above the heading it introduces: italic in Markdown, plain in text, small uppercase in email', () => {
  assert.equal(toMarkdown(kicker), '*Dispatches*\n\n## Harbour news\n');
  assert.equal(toPlainText(kicker), 'Dispatches\n\nHarbour news\n');
  const email = toEmailHtml(kicker);
  assert.match(email, /<p style="[^"]*text-transform:uppercase[^"]*">Dispatches<\/p><h2 /);
  assert.ok(toChatMessages(kicker, { flavor: 'slack' }).join('\n').startsWith('Dispatches\n'));
  // Its own italic words take underscores, so the line stays italic and never turns bold.
  assert.equal(toMarkdown([{ type: 'eyebrow', content: [{ type: 'text', value: 'Lead', marks: ['em'] }] }]), '_*Lead*_\n');
  assert.equal(toMarkdown([{ type: 'eyebrow', text: '  ' }]), '');
});

test('a badge writes "[label: tone]" linking its anchor, then its title, in Markdown, text, email and chat', () => {
  assert.equal(toMarkdown([badge]), '[\\[Beta: warning\\]](#byline) One table header renders empty\n');
  assert.equal(toPlainText([badge]), '[Beta: warning] One table header renders empty\n');
  assert.match(toEmailHtml([badge]), /<a href="#byline"[^>]*><strong style="color:#[0-9a-f]{6}">\[Beta: warning\]<\/strong><\/a> One table header renders empty<\/p>/);
  assert.deepEqual(toChatMessages([badge], { flavor: 'slack' }), ['[Beta: warning] One table header renders empty']);
  assert.deepEqual(toChatMessages([badge], { flavor: 'discord' }), ['\\[Beta: warning\\] One table header renders empty']);
});

test('a badge reads its tone as the renderer does, never as a colour alone, and links only an id-like anchor', () => {
  // Any tone but warning is neutral, as the renderer's class is; the word is always written.
  assert.equal(toPlainText([{ type: 'pre-gate-badge', label: 'Beta', tone: 'pink' }]), '[Beta: neutral]\n');
  assert.equal(toPlainText([{ type: 'pre-gate-badge', title: 'Only a title' }]), '[neutral] Only a title\n');
  assert.equal(toPlainText([{ type: 'pre-gate-badge' }]), '');
  assert.equal(toMarkdown([{ ...badge, anchor: 'javascript:alert(1)' }]), '\\[Beta: warning\\] One table header renders empty\n');
  assert.doesNotMatch(toEmailHtml([{ ...badge, anchor: '"><script>' }]), /<a |<script>/);
});
