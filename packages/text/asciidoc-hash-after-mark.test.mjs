// toAsciiDoc and the doc's own # just after an underline or a strike: the mark is written single,
// [.underline]#a#, and a # straight after it made [.underline]#a##, which fromAsciiDoc reads as a mark
// with no end, so the whole span came back as its words. Each # of a run there is written &#35; now,
// and the mark and the # both read back: after its ; a doc's own * _ or # stays its words. A doc's ;
// after it is &#59;, as ;; before a space starts a description list. The last # just before a mark
// of ours is \\#, as main wrote it, and a mark just after a ; we wrote is written double.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromAsciiDoc } from './asciidoc-import.js';
import { toAsciiDoc } from './asciidoc.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const write = (...content) => toAsciiDoc({ blocks: [{ type: 'paragraph', content }] });
const back = (adoc) => fromAsciiDoc(adoc).doc.blocks[0].content;

test('a # just after an underline or a strike is &#35;, and both read back', () => {
  for (const [mark, role] of [['underline', 'underline'], ['strikethrough', 'line-through']]) {
    const out = write(t('x '), t('ab', [mark]), t('#y'));
    assert.equal(out, `x [.${role}]#ab#&#35;y\n`, mark);
    assert.deepEqual(back(out), [t('x '), { type: mark, children: [t('ab')] }, t('#y')], mark);
  }
});

test('a # that ends the line, or has a space after it, reads back outside the mark', () => {
  assert.deepEqual(back(write(t('ab', ['underline']), t('#'))), [{ type: 'underline', children: [t('ab')] }, t('#')]);
  assert.deepEqual(back(write(t('ab', ['strikethrough']), t('# y'))), [{ type: 'strikethrough', children: [t('ab')] }, t('# y')]);
});

test('a # just before a mark of ours is \\#, and both marks read back', () => {
  const out = write(t('x '), t('a', ['underline']), t('#'), t('b', ['strong']), t('^y'));
  assert.equal(out, 'x [.underline]#a#\\#*b*^y\n');
  assert.deepEqual(back(out), [t('x '), { type: 'underline', children: [t('a')] }, t('#'), { type: 'strong', children: [t('b')] }, t('^y')]);
});

test('a # after a double mark, or after a word, is written as before', () => {
  assert.equal(write(t('x'), t('ab', ['underline']), t('#y')), 'x[.underline]##ab###y\n');
  assert.equal(write(t('a#b')), 'a#b\n');
  assert.equal(write(t('ab', ['strong']), t('*y')), '*ab**y\n');
});

// A run of # after the mark, whether one text or split into several: every mark reads back.
const kinds = [['underline', 'underline'], ['strikethrough', 'line-through']];
const marked = (type, value) => (type === 'code' ? { type: 'code', value } : { type, children: [t(value)] });

test('underline or strike, then ###, then underline or strike: both marks read back', () => {
  for (const [first] of kinds) {
    for (const [second, role] of kinds) {
      const out = write(t('ab', [first]), t('###'), t('b', [second]));
      assert.match(out, new RegExp(`#&#35;&#35;\\\\#\\[\\.${role}\\]#b#\\n$`), `${first} ${second}`);
      assert.deepEqual(back(out), [marked(first, 'ab'), t('###'), marked(second, 'b')], `${first} ${second}`);
    }
  }
});

test('a run of # split into several texts, then bold, italic or code: every mark reads back', () => {
  for (const [first] of kinds) {
    for (const second of ['strong', 'em', 'code', 'underline']) {
      for (const run of [[t('##')], [t('###')], [t('#'), t('#')], [t('#'), t('##')], [t('##'), t('#')]]) {
        const hashes = run.map((r) => r.value).join('');
        const content = [t('x '), t('ab', [first]), ...run, t('b', [second]), t(' y')];
        assert.deepEqual(back(write(...content)), [t('x '), marked(first, 'ab'), t(hashes), marked(second, 'b'), t(' y')], `${first} ${hashes} ${second}`);
      }
    }
  }
});

// A doc's own ; just after that #, in the same text or the next: one ; only, so no ;; that a reader
// takes for a description list's term, and the mark before it reads back.
test('underline or strike, then #; and words: the mark and the words read back', () => {
  for (const [first, role] of kinds) {
    for (const rest of ['#; a#b#', '#; x', '#;', '#; #`#']) {
      const out = write(t('ab', [first]), t(rest));
      assert.doesNotMatch(out, /;;/, `${first} ${rest}`);
      assert.ok(out.startsWith(`[.${role}]#ab#&#35;&#59;`), `${first} ${rest}: ${out}`);
      assert.deepEqual(back(out), [marked(first, 'ab'), t(rest)], `${first} ${rest}`);
    }
    for (const run of [[t('#'), t('; x')], [t('#'), t(';'), t(' x')], [t('#;'), t(' x')]]) {
      const out = write(t('ab', [first]), ...run);
      assert.doesNotMatch(out, /;;/, `${first} split`);
      assert.deepEqual(back(out), [marked(first, 'ab'), t('#; x')], `${first} split`);
    }
  }
});

test('underline or strike, then #;, then a mark: every mark reads back', () => {
  for (const [first] of kinds) {
    for (const second of ['strong', 'em', 'code', 'underline', 'strikethrough']) {
      for (const run of [[t('#;')], [t('#'), t(';')], [t('#; ')]]) {
        const words = run.map((r) => r.value).join('');
        const content = [t('x '), t('ab', [first]), ...run, t('b', [second]), t(' y')];
        assert.deepEqual(back(write(...content)), [t('x '), marked(first, 'ab'), t(words), marked(second, 'b'), t(' y')], `${first} ${JSON.stringify(words)} ${second}`);
      }
    }
  }
});

test('a ; just after the references a run of # is written as is &#59;, so no ;; ends a word', () => {
  for (const [first] of kinds) {
    for (const [second] of kinds) {
      for (const run of ['###;\t', '###; ', '###;; ', '##;\t']) {
        for (const tail of [[], [t('#')], [t('#;')]]) {
          const content = [t('ab', [first]), t(run), t('c', [second]), ...tail];
          const out = write(...content);
          assert.doesNotMatch(out, /;;\s/, `${first} ${JSON.stringify(run)} ${second}`);
          assert.deepEqual(back(out), [marked(first, 'ab'), t(run), marked(second, 'c'), ...tail], `${first} ${JSON.stringify(run)} ${second}`);
        }
      }
    }
  }
});

test('inline code just after those references stays single, as it opens after a ; as it is', () => {
  const content = [t('"1`'), t('a@b', ['code']), t('##'), t('a###)^b', ['code']), t(';;+')];
  const out = write(...content);
  assert.equal(out, '"1``++a@b++`&#35;&#35;`++a###)^b++`;;+\n');
  assert.deepEqual(back(out), [t('"1`'), marked('code', 'a@b'), t('##'), marked('code', 'a###)^b'), t(';;+')]);
});

// A doc's own * _ ` ^ ~ or # after the run, a mark of ours later in the line: the ; of the last
// &#35; keeps that character its words, as main wrote it, whether the run is one text or several.
test('underline or strike, then ##*a, then bold b: every mark and word reads back', () => {
  for (const [first] of kinds) {
    for (const [hashes, mark, second] of [['##', '*', 'strong'], ['#', '*', 'strong'], ['##', '_', 'em'], ['#', '_', 'em'], ['##', '`', 'code'], ['##', '^', 'strong'], ['##', '~', 'em'], ['##', '#', 'underline']]) {
      const words = `${hashes}${mark}a`;
      const runs = [[t(words)], [t(hashes), t(`${mark}a`)], [t(hashes.slice(0, 1)), t(words.slice(1))]];
      for (const run of runs) {
        const content = [t('ab', [first]), ...run, t('b', [second]), t('x#')];
        assert.deepEqual(back(write(...content)), [marked(first, 'ab'), t(words), marked(second, 'b'), t('x#')], `${first} ${JSON.stringify(run.map((r) => r.value))} ${second}`);
      }
    }
  }
});

test('the review case writes each # as &#35;, so the * after them is no opener', () => {
  assert.equal(write(t('ab', ['underline']), t('##*a'), t('b', ['strong']), t('x#')), '[.underline]#ab#&#35;&#35;*a**b**x#\n');
});
