import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT_LIMITS, toChatMessages } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const DOC = [
  { type: 'heading', level: 1, content: [t('Release notes')] },
  p(t('Read '), t('the docs', [{ type: 'link', href: 'https://example.com/docs' }]), t(' now, '), t('soon', [{ type: 'bold' }]), t(' and '), t('maybe', [{ type: 'italic' }]), t('.')),
  { type: 'list', items: ['One', 'Two'] },
  { type: 'list', ordered: true, items: ['First', 'Second'] },
  { type: 'code', lang: 'js', value: 'run(a < b);' },
  { type: 'table', head: ['Name', 'Role'], rows: [['Ada', 'Engineer'], ['Grace', 'Admiral']] },
  { type: 'image', src: 'https://example.com/a.png', alt: 'A chart' },
];
const fences = (s) => (s.match(/```/g) ?? []).length;

test('Slack: a link becomes <url|words>, a heading a bold line, marks mrkdwn, code escaped', () => {
  const [msg, ...rest] = toChatMessages(DOC, { flavor: 'slack' });
  assert.deepEqual(rest, []);
  assert.ok(msg.startsWith('*Release notes*\n\n'), msg);
  assert.ok(msg.includes('Read <https://example.com/docs|the docs> now, *soon* and _maybe_.'), msg);
  assert.ok(msg.includes('• One\n• Two'), msg);
  assert.ok(msg.includes('1. First\n2. Second'), msg);
  assert.ok(msg.includes('```\nrun(a &lt; b);\n```'), msg);
  assert.ok(msg.includes('```\nName   Role\n-----  --------\nAda    Engineer\nGrace  Admiral\n```'), msg);
  assert.ok(msg.endsWith('A chart <https://example.com/a.png>'), msg);
});

test('Discord: Markdown marks, masked links, the code keeps its language', () => {
  const [msg] = toChatMessages({ blocks: DOC }, { flavor: 'discord' });
  assert.ok(msg.startsWith('**Release notes**\n\n'), msg);
  assert.ok(msg.includes('Read [the docs](<https://example.com/docs>) now, **soon** and *maybe*.'), msg);
  assert.ok(msg.includes('- One\n- Two'), msg);
  assert.ok(msg.includes('```js\nrun(a < b);\n```'), msg);
});

test('Discord: a long doc splits into messages under 2000 characters with no fence cut', () => {
  const words = 'The quick brown fox jumps over the lazy dog. '.repeat(20).trim();
  const code = Array.from({ length: 120 }, (_, i) => `const line${i} = ${i};`).join('\n');
  const doc = [...Array.from({ length: 12 }, () => p(t(words))), { type: 'code', lang: 'js', value: code }, p(t(words))];
  const messages = toChatMessages(doc, { flavor: 'discord' });
  assert.ok(messages.length > 2, `${messages.length}`);
  for (const m of messages) {
    assert.ok(m.length <= CHAT_LIMITS.discord, `${m.length}`);
    assert.equal(fences(m) % 2, 0, `a fence cut: ${m.slice(0, 80)}`);
  }
  // Every code line is kept, each inside a whole fence.
  const kept = messages.join('\n').match(/^const line\d+ = \d+;$/gm);
  assert.equal(kept.length, 120);
  // A paragraph that fits is never split across messages.
  assert.ok(messages.every((m) => m.split('\n\n').every((part) => part.startsWith('```') || part === words)));
});

test('Discord: a long code block in a callout or a list item is cut into whole fences', () => {
  const code = Array.from({ length: 120 }, (_, i) => `const line${i} = ${i};`).join('\n');
  const block = { type: 'code', lang: 'js', value: code };
  const docs = {
    '> ': [{ type: 'callout', tone: 'info', slots: { body: [block] } }],
    '    ': [{ type: 'list', items: [{ content: [t('Item')], children: [block] }] }],
  };
  for (const [prefix, doc] of Object.entries(docs)) {
    const messages = toChatMessages(doc, { flavor: 'discord' });
    assert.ok(messages.length > 1, `${messages.length}`);
    const kept = [];
    for (const m of messages) {
      assert.ok(m.length <= CHAT_LIMITS.discord, `${m.length}`);
      assert.equal(fences(m) % 2, 0, `a fence cut: ${m.slice(0, 80)}`);
      // Every code line sits between an opening and a closing fence of this message.
      let inside = false;
      for (const line of m.split('\n')) {
        if (line.trimStart().replace(/^> ?/, '').trimStart().startsWith('```')) inside = !inside;
        else if (/const line\d+/.test(line)) {
          assert.ok(inside, `a code line outside a fence: ${line}`);
          assert.ok(line.startsWith(prefix), line);
          kept.push(line);
        }
      }
      assert.equal(inside, false);
    }
    assert.equal(kept.length, 120);
  }
});

test('Slack: the limit is 4000; a paragraph over it is cut at a space', () => {
  const long = 'word '.repeat(1500).trim();
  const messages = toChatMessages([p(t(long))], { flavor: 'slack' });
  assert.equal(CHAT_LIMITS.slack, 4000);
  assert.equal(messages.length, 2);
  for (const m of messages) assert.ok(m.length <= 4000 && !m.startsWith(' ') && !m.endsWith(' '));
  assert.equal(messages.join(' '), long);
});

test('text is escaped for each platform, and @everyone does not ping', () => {
  assert.deepEqual(toChatMessages([p(t('a < b & *c*'))], { flavor: 'slack' }), ['a &lt; b &amp; *c*']);
  assert.deepEqual(toChatMessages([p(t('*c* @everyone'))], { flavor: 'discord' }), ['\\*c\\* @​everyone']);
});

// Blocks with no chat form of their own: each reads as its plain text, escaped, never as nothing.
const NO_FORM = [
  { type: 'tabs', tabs: [{ label: 'Harbour', blocks: [p(t('Tide tables'))] }, { label: 'Lighthouse', blocks: [p(t('Lamp <hours>'))] }] },
  { type: 'steps', steps: [{ title: 'Unmoor', blocks: [p(t('Loosen the bowline'))] }, { title: 'Sail', blocks: [p(t('Hoist the jib'))] }] },
  { type: 'footnote', notes: [{ text: 'Charts from the almanac' }] },
];
const NO_FORM_WORDS = ['Harbour', 'Tide', 'tables', 'Lighthouse', 'Lamp', 'hours', 'Unmoor', 'Loosen', 'bowline', 'Sail', 'Hoist', 'jib', 'Charts', 'almanac'];

test('tabs, steps and a footnote keep every word in Slack and in Discord, escaped for each', () => {
  for (const flavor of ['slack', 'discord']) {
    const out = toChatMessages(NO_FORM, { flavor }).join('\n\n');
    const words = new Set(out.match(/\p{L}+/gu));
    assert.deepEqual(NO_FORM_WORDS.filter((w) => !words.has(w)), [], `${flavor}: ${out}`);
  }
  assert.ok(toChatMessages(NO_FORM, { flavor: 'slack' }).join('').includes('Lamp &lt;hours&gt;'));
  assert.ok(toChatMessages(NO_FORM, { flavor: 'discord' }).join('').includes('Lamp \\<hours\\>'));
});

test('an empty doc gives no message; a flavor other than slack or discord is a TypeError', () => {
  assert.deepEqual(toChatMessages([], { flavor: 'slack' }), []);
  assert.deepEqual(toChatMessages({ blocks: [p(t(''))] }, { flavor: 'discord' }), []);
  for (const options of [undefined, {}, { flavor: 'teams' }]) assert.throws(() => toChatMessages(DOC, options), TypeError);
});
