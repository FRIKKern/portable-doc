// The playground's Read aloud speaks the doc with the browser's speechSynthesis: one utterance per
// top-level block, a longer pause before headings, code announced and skipped, a table's size
// announced, the voice picked by meta.lang, and no button where the browser has no speech.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAUSE, langOf, readAloud, speechOf, utterancesOf, voiceFor } from './playground/read-aloud.js';

const doc = () => ({
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [
    { type: 'heading', level: 2, text: 'Overview' },
    { type: 'paragraph', text: 'What it  is.' },
    { type: 'code', language: 'js', value: 'console.log(1)' },
    { type: 'heading', level: 2, text: 'Numbers' },
    { type: 'table', head: [[{ type: 'text', value: 'a' }], [{ type: 'text', value: 'b' }]], rows: [[[{ type: 'text', value: '1' }], [{ type: 'text', value: '2' }]], [[{ type: 'text', value: '3' }], [{ type: 'text', value: '4' }]]] },
  ],
});

// A speechSynthesis stand-in: keeps what it is asked to speak; `finish()` ends the one speaking.
function standIn() {
  const said = [];
  const calls = [];
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  const synth = {
    speak: (u) => said.push(u),
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
    cancel: () => calls.push('cancel'),
    getVoices: () => [],
  };
  const waits = [];
  const wait = (fn, ms) => (waits.push(ms), fn(), waits.length);
  const finish = () => said.at(-1).onend();
  return { said, calls, synth, Utterance, wait, waits, finish };
}

test('two headings, a paragraph, a code block and a table read in order, longer pauses before headings', () => {
  const items = utterancesOf(doc());
  assert.deepEqual(
    items.map(({ path, text, kind }) => [path, kind, text]),
    [
      ['/blocks/0', 'heading', 'Overview'],
      ['/blocks/1', 'text', 'What it is.'],
      ['/blocks/2', 'code', 'Code example.'],
      ['/blocks/3', 'heading', 'Numbers'],
      ['/blocks/4', 'table', 'Table, 2 rows by 2 columns.'],
    ],
  );
  assert.ok(PAUSE.heading > PAUSE.block);
  assert.deepEqual(items.map((i) => i.pause), [PAUSE.heading, PAUSE.block, PAUSE.block, PAUSE.heading, PAUSE.block]);
  assert.ok(!items.some((i) => i.text.includes('console')), 'the code itself is not read');
});

test('a section reads from its heading to the next one of its level', () => {
  assert.deepEqual(utterancesOf(doc(), '/blocks/3').map((i) => i.path), ['/blocks/3', '/blocks/4']);
  assert.deepEqual(utterancesOf(doc(), '/blocks/1'), [], 'no heading there');
  assert.deepEqual(utterancesOf('nope'), []);
});

test('the reader speaks each utterance after its pause, marks each block, and pauses, resumes and stops', () => {
  const s = standIn();
  const marked = [];
  let ended = 0;
  const r = readAloud(utterancesOf(doc()), { synth: s.synth, Utterance: s.Utterance, lang: 'en', wait: s.wait, onBlock: (i) => marked.push(i.path), onEnd: () => ended++ });
  assert.deepEqual(s.said.map((u) => u.text), ['Overview']);
  assert.equal(s.said[0].lang, 'en');
  s.finish();
  s.finish();
  assert.deepEqual(s.said.map((u) => u.text), ['Overview', 'What it is.', 'Code example.']);
  assert.deepEqual(s.waits, [0, PAUSE.block, PAUSE.block], 'the first at once');
  assert.deepEqual(marked, ['/blocks/0', '/blocks/1', '/blocks/2']);
  r.pause();
  r.resume();
  r.stop();
  assert.deepEqual(s.calls, ['pause', 'resume', 'cancel']);
  assert.equal(ended, 1);
  s.finish();
  assert.equal(s.said.length, 3, 'nothing more after Stop');
  assert.equal(ended, 1);
});

test('the reader ends once the last utterance is spoken', () => {
  const s = standIn();
  let ended = 0;
  readAloud(utterancesOf(doc(), '/blocks/3'), { synth: s.synth, Utterance: s.Utterance, wait: s.wait, onEnd: () => ended++ });
  s.finish();
  assert.deepEqual(s.waits, [0, PAUSE.block]);
  s.finish();
  assert.equal(ended, 1);
});

test('a Norwegian doc asks for an nb voice', () => {
  const voices = [{ name: 'Samantha', lang: 'en-US' }, { name: 'Nora', lang: 'nb-NO' }, { name: 'Old', lang: 'no_NO' }];
  const norsk = { meta: { lang: 'nb' }, blocks: [{ type: 'paragraph', text: 'Hei.' }] };
  assert.equal(langOf(norsk), 'nb');
  assert.equal(voiceFor(voices, langOf(norsk)).name, 'Nora');
  assert.equal(voiceFor([{ name: 'Old', lang: 'no_NO' }], 'nb').name, 'Old', 'a no voice reads nb');
  assert.equal(voiceFor(voices, 'en-US').name, 'Samantha');
  assert.equal(voiceFor(voices, 'fr'), null);
  assert.equal(voiceFor(voices, ''), null);
  const s = standIn();
  readAloud(utterancesOf(norsk), { synth: s.synth, Utterance: s.Utterance, lang: 'nb', voice: voiceFor(voices, 'nb'), wait: s.wait });
  assert.equal(s.said[0].lang, 'nb');
  assert.equal(s.said[0].voice.name, 'Nora');
});

test('no speechSynthesis hides the button with a note', () => {
  const none = speechOf({});
  assert.equal(none.ok, false);
  assert.match(none.note, /speech synthesis/);
  assert.equal(speechOf({ speechSynthesis: { speak() {} } }).ok, false, 'no utterance maker');
  const s = standIn();
  assert.equal(speechOf({ speechSynthesis: s.synth, SpeechSynthesisUtterance: s.Utterance }).ok, true);
});
