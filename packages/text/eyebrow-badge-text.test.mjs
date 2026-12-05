// SPDX-License-Identifier: Apache-2.0
// An eyebrow is a small label line above the heading it introduces, and a pre-gate badge its label and
// tone in brackets with its title after it, in Markdown, plain text, email and chat: never dropped,
// never colour alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMarkdown, toPlainText } from './index.js';
import { toEmailHtml } from './email-html.js';
import { toChatMessages } from './chat.js';
import { keeps as markdownKeeps } from './writers/markdown.js';
import { keeps as textKeeps } from './writers/text.js';
import { keeps as slackKeeps } from './writers/slack.js';
import { keeps as discordKeeps } from './writers/discord.js';

const eyebrow = { type: 'eyebrow', text: 'Dispatches' };
const heading = { type: 'heading', level: 2, text: 'The week' };
const badge = { type: 'pre-gate-badge', label: 'Beta', tone: 'warning', anchor: 'byline', title: 'Readers see a preview.' };
const slack = (blocks) => toChatMessages(blocks, { flavor: 'slack' }).join('\n\n');
const discord = (blocks) => toChatMessages(blocks, { flavor: 'discord' }).join('\n\n');

test('an eyebrow is an italic line above its heading in Markdown, a plain line in text, small uppercase in email, italic in chat', () => {
  assert.equal(toMarkdown([eyebrow, heading]), '*Dispatches*\n\n## The week\n');
  assert.equal(toPlainText([eyebrow, heading]), 'Dispatches\n\nThe week\n');
  const html = toEmailHtml([eyebrow, heading]);
  assert.match(html, /<p style="[^"]*text-transform:uppercase[^"]*">Dispatches<\/p><h2 /);
  assert.equal(slack([eyebrow, heading]), '_Dispatches_\n\n*The week*');
  assert.equal(discord([eyebrow, heading]), '*Dispatches*\n\n**The week**');
  // Its content form, with marks, reads the same; a blank one writes nothing.
  assert.equal(toMarkdown([{ type: 'eyebrow', content: [{ type: 'text', value: 'From the ' }, { type: 'link', href: 'https://example.com/desk', children: [{ type: 'text', value: 'desk' }] }] }]), '*From the [desk](https://example.com/desk)*\n');
  for (const write of [toMarkdown, toPlainText, slack]) assert.equal(write([{ type: 'eyebrow', text: '  ' }]).trim(), '');
  assert.equal(toEmailHtml([{ type: 'eyebrow', text: '' }]).includes('uppercase'), false);
});

test('a badge is "[label: tone]" and its title in Markdown, text, email and chat, the tone word always written', () => {
  assert.equal(toMarkdown([badge]), '[Beta: warning] Readers see a preview.\n');
  assert.equal(toPlainText([badge]), '[Beta: warning] Readers see a preview.\n');
  assert.match(toEmailHtml([badge]), /<strong style="color:#[0-9a-f]{6}">\[Beta: warning\]<\/strong> Readers see a preview\.<\/p>/);
  assert.equal(slack([badge]), '[Beta: warning] Readers see a preview.');
  assert.equal(discord([badge]), '\\[Beta: warning\\] Readers see a preview.');
  // Its anchor places it (byline tucks it under the byline): a layout, not an address, so no link.
  for (const out of [toMarkdown([badge]), toEmailHtml([badge]), slack([badge])]) assert.doesNotMatch(out, /byline|href=|\]\(/);
});

test('a badge reads its tone as React does: warning, else neutral; a badge with no words writes nothing', () => {
  for (const tone of [undefined, 'pink', 'Warning', ''])
    assert.equal(toPlainText([{ type: 'pre-gate-badge', label: 'Old', tone }]), '[Old: neutral]\n', String(tone));
  assert.equal(toPlainText([{ type: 'pre-gate-badge', tone: 'warning', title: 'Held back.' }]), '[warning] Held back.\n');
  for (const write of [toMarkdown, toPlainText, slack]) assert.equal(write([{ type: 'pre-gate-badge', tone: 'warning', label: ' ' }]).trim(), '');
  assert.equal(toEmailHtml([{ type: 'pre-gate-badge', tone: 'warning' }]).includes('<strong'), false);
});

test("a badge's words are escaped as each format's text", () => {
  const hostile = { type: 'pre-gate-badge', label: '<b>x</b>', tone: 'warning', title: '[a](javascript:alert(1)) & *b*' };
  const html = toEmailHtml([hostile]);
  assert.ok(html.includes('[&lt;b&gt;x&lt;/b&gt;: warning]') && html.includes('&amp;'), html);
  assert.doesNotMatch(html, /<b>|href=/);
  const md = toMarkdown([hostile]);
  // Its brackets are escaped, so no link: \[a\](javascript:...) is text.
  assert.doesNotMatch(md, /(^|[^\\])\]\(javascript:/);
  assert.ok(md.startsWith('[') && md.includes(': warning]'), md);
});

test('each text writer file declares what it still drops of a badge: its colour and its placement', () => {
  const files = { 'readable Markdown': markdownKeeps, 'plain text': textKeeps, 'Slack messages': slackKeeps, 'Discord messages': discordKeeps };
  for (const [name, keeps] of Object.entries(files)) {
    const drops = keeps[name]['eyebrow-badge']?.drops;
    assert.deepEqual(drops?.map(([field]) => field), ['tone', 'anchor'], name);
    for (const [field, why] of drops) assert.ok(why.trim().split(/\s+/).length >= 3, `${name}: ${field} says why`);
  }
});
