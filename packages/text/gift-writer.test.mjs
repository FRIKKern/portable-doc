// render --format gift writes a doc's quiz sections as Moodle GIFT questions: a heading that ends in "?"
// over a task list (multiple choice, or true/false), a definition list (matching) or one paragraph (short
// answer), named by the heading path, with a $CATEGORY: line when the parent section changes. Doc text
// goes through one escape, so GIFT's signs and HTML's < > stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/gift.js';

const gift = (doc) => writer.format.write(doc, {});
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const tasks = (...items) => ({ type: 'list', task: true, items: items.map(([text, checked]) => ({ content: [t(text)], checked })) });
const NOTICE = '// No questions: GIFT questions come from a heading that ends in "?" over a task list, a definition list (a bold term over its definition) or one paragraph\n';

const DOC = {
  title: 'Harbour quiz',
  blocks: [
    h(1, 'Harbour quiz'),
    p(t('Answer every question.')),
    h(2, 'Tides'),
    h(3, 'How often is high water?'),
    tasks(['Every 12 hours', true], ['Every hour', false], ['Once a week', false]),
    h(3, 'Which boats need a pilot?'),
    tasks(['Tankers', true], ['Dinghies', false], ['Ferries', true], ['Kayaks', false], ['Cargo ships', true]),
    p(t('Feedback: big hulls need local knowledge.')),
    h(2, 'Mooring'),
    h(3, 'A spring line runs fore and aft?'),
    tasks(['True', true], ['False', false]),
    h(3, 'Match the fittings?'),
    { type: 'list', items: [
      { content: [t('Bollard', ['bold'])], children: [p(t('A short post'))] },
      { content: [{ type: 'strong', children: [t('Cleat')] }], children: [p(t('A two-horned fitting'))] },
      { content: [t('Fender', ['bold'])], children: [p(t('A cushion'))] },
    ] },
    h(3, 'What do you tie to a bollard?'),
    p(t('A line')),
    p(t('Feedback: never the anchor chain.')),
    h(3, 'Notes?'),
    p(t('One')),
    p(t('Two, so no question.')),
  ],
};

const EXPECTED = `$CATEGORY: Harbour quiz/Tides

::Harbour quiz / Tides / How often is high water?::How often is high water?{
=Every 12 hours
~Every hour
~Once a week
}

::Harbour quiz / Tides / Which boats need a pilot?::Which boats need a pilot?{
~%33.33333%Tankers
~Dinghies
~%33.33333%Ferries
~Kayaks
~%33.33333%Cargo ships
####big hulls need local knowledge.
}

$CATEGORY: Harbour quiz/Mooring

::Harbour quiz / Mooring / A spring line runs fore and aft?::A spring line runs fore and aft?{T}

::Harbour quiz / Mooring / Match the fittings?::Match the fittings?{
=Bollard -> A short post
=Cleat -> A two-horned fitting
=Fender -> A cushion
}

::Harbour quiz / Mooring / What do you tie to a bollard?::What do you tie to a bollard?{=A line####never the anchor chain.}
`;

test('two sections of single choice, multi-answer, true/false, matching and short answer write the expected GIFT', () => {
  assert.equal(gift(DOC), EXPECTED);
  const weights = [...gift(DOC).matchAll(/~%([\d.]+)%/g)].map((m) => Number(m[1]));
  assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 100) < 0.001);
});

// Moodle's grade list (question_bank::fraction_options_full), as GIFT percentages: its import refuses any other grade.
const MOODLE_GRADES = [100, 90, 83.33333, 80, 75, 70, 66.66667, 60, 50, 40, 33.33333, 30, 25, 20, 16.66667, 14.28571, 12.5, 11.11111, 10, 5];

test("right answers of a multi-answer question each weigh a grade on Moodle's list, 100 split evenly", () => {
  for (const [n, share] of [[2, 50], [3, 33.33333], [4, 25], [5, 20], [6, 16.66667], [7, 14.28571], [8, 12.5], [9, 11.11111], [10, 10], [20, 5]]) {
    const items = Array.from({ length: n }, (_, i) => [`right ${i + 1}`, true]);
    const weights = [...gift([h(2, `Pick ${n}?`), tasks(...items, ['wrong', false])]).matchAll(/~%([^%]*)%/g)].map((m) => Number(m[1]));
    assert.deepEqual(weights, Array(n).fill(share), `${n} right answers`);
    assert.ok(MOODLE_GRADES.includes(share), `${share} is on Moodle's list`);
  }
});

test('a checked False writes {F}, and two right answers of three weigh 50 each', () => {
  assert.match(gift([h(2, 'Is the tide fixed?'), tasks(['True', false], ['False', true])]), /\{F\}\n$/);
  assert.match(gift([h(2, 'Pick two?'), tasks(['a', true], ['b', true], ['c', false])]), /\{\n~%50%a\n~%50%b\n~c\n\}\n$/);
});

test("GIFT's signs and HTML's < > in doc text stay escaped text", () => {
  const out = gift([h(2, 'Odd {signs}?'), tasks(['a ~ b = c # d { e } f : g \\ h', true], ['<script>x</script> & y', false])]);
  assert.equal(out, '::Odd \\{signs\\}?::Odd \\{signs\\}?{\n=a \\~ b \\= c \\# d \\{ e \\} f \\: g \\\\ h\n~&lt;script&gt;x&lt;/script&gt; &amp; y\n}\n');
  assert.doesNotMatch(out, /[<>]/);
});

test('a doc with no questions writes only a notice comment', () => {
  assert.equal(gift({ blocks: [h(2, 'Intro'), p(t('Tides turn twice a day.')), h(2, 'Why?'), tasks(['a', false])] }), NOTICE);
  assert.equal(gift({ blocks: [] }), NOTICE);
});

test('the output is the same over two runs', () => {
  assert.equal(gift(structuredClone(DOC)), gift(structuredClone(DOC)));
});
