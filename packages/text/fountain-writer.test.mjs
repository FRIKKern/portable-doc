// toFountain: the title page, sections, scenes, cues, action, transitions, callouts and page breaks
// it writes, and the one escape that keeps doc text from reading as Fountain syntax.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toFountain, writer } from './writers/fountain.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const br = { type: 'hardBreak' };

const SCRIPT = {
  title: 'Brick',
  meta: { author: ['Ann Lee'], date: '2026-12-05' },
  blocks: [
    { type: 'heading', level: 1, content: [t('Act one')] },
    { type: 'heading', level: 2, content: [t('int. kitchen - day')] },
    p(t('Rain '), t('hits', ['italic']), t(' the '), t('glass', ['bold']), t(' and the '), t('door', ['underline']), t('.')),
    p(t('BOB')),
    { type: 'blockquote', content: [t('BOB'), br, t('quietly', ['italic']), br, t('Where is it?')] },
    p(t('CUT TO:')),
    { type: 'heading', level: 4, content: [t('The roof')] },
    { type: 'callout', tone: 'note', content: [t('Bob finds the key')] },
    { type: 'callout', tone: 'warning', title: 'Cut', content: [t('Maybe drop this')] },
    { type: 'divider' },
    { type: 'list', items: [[t('rope')], [t('torch')]] },
  ],
};

test('a doc with meta, a section, two scene headings, a cue, action like a cue, a transition, callouts and a divider writes the expected Fountain', () => {
  assert.equal(
    toFountain(SCRIPT),
    [
      'Title: Brick\nCredit: Written by\nAuthor: Ann Lee\nDraft date: 2026-12-05',
      '# Act one',
      'INT. KITCHEN - DAY',
      'Rain *hits* the **glass** and the _door_.',
      // A paragraph in capitals would read as a cue: ! forces it to action.
      '!BOB',
      'BOB\n(quietly)\nWhere is it?',
      '> CUT TO:',
      '.The roof',
      '= Info\n= Bob finds the key',
      '[[Warning — Cut\nMaybe drop this]]',
      '===',
      // A list has no Fountain form: its plain text is action.
      '- rope\n- torch',
    ].join('\n\n') + '\n',
  );
  // render --format fountain writes the same; the registry writes the blocks alone, with no title page.
  assert.equal(writer.format.write(SCRIPT), toFountain(SCRIPT));
  assert.equal(writer.registry[0].write(SCRIPT.blocks).output, toFountain(SCRIPT).split('\n\n').slice(1).join('\n\n'));
  // A cue Fountain would not read as a name is forced with @; a quote with no cue is action in quotation marks.
  assert.equal(toFountain([{ type: 'quote', content: [t('DR. NO 2'), br, t('Hi')] }]), 'DR. NO 2\nHi\n');
  assert.equal(toFountain([{ type: 'quote', content: [t('EXT. GATE'), br, t('Hi')] }]), '@EXT. GATE\nHi\n');
  assert.equal(toFountain([{ type: 'quote', content: [t('Leave no trace.')], cite: 'The ranger' }]), '“Leave no trace.”\n\n— The ranger\n');
  // No title page: a first line that reads as a title page key is forced to action; an empty doc is empty.
  assert.equal(toFountain([p(t('Title: not a page'))]), '!Title: not a page\n');
  assert.equal(toFountain({ blocks: [] }), '');
  // A wikilink is its alias, else its words, else its target, as the other text writers write it.
  assert.equal(toFountain([p({ type: 'wikilink', target: 'page', children: [t('the *page*')] })]), 'the \\*page\\*\n');
});

test('a line opening with Fountain syntax and text holding { } < > * _ stay text, through the one escape', () => {
  const lines = ['. not a scene', '> not a transition', '! bang', '@ not a cue', '~ not a lyric', '= not a synopsis', '# not a section', '[[ not a note ]]', 'ext. not a scene'];
  // A [[ ]] is parted by a zero-width space wherever it is, so it opens no note and needs no !.
  const want = lines.map((l) => (l.startsWith('[[') ? '[\u200b[ not a note ]\u200b]' : `!${l}`));
  assert.equal(toFountain(lines.map((l) => p(t(l)))), want.join('\n\n') + '\n');
  const out = toFountain([p(t('{x} <script>alert(1)</script> *a* _b_ /* hid */ [[n]]'))]);
  assert.equal(out, '{x} <script>alert(1)</script> \\*a\\* \\_b\\_ /\\* hid \\*/ [\u200b[n]\u200b]\n');
  for (const ch of ['{', '}', '<', '>']) assert.ok(out.includes(ch), `${ch} stays text`);
  // Title page values go through the same escape and stay on one line.
  assert.equal(toFountain({ title: 'A *big*\nday', blocks: [] }), 'Title: A \\*big\\* day\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toFountain(structuredClone(SCRIPT)), toFountain(structuredClone(SCRIPT)));
});
