import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toAsciiDoc } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

const DOC = {
  title: 'Install guide',
  meta: { lang: 'en' },
  blocks: [
    { type: 'heading', level: 1, id: 'setup', content: [t('Set up')] },
    { type: 'paragraph', content: [t('Run '), t('make', ['code']), t(' as '), t('root', ['bold']), t(' first[1].')] },
    { type: 'list', items: [{ content: [t('Clone')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('Fetch')], [t('Pull')]] }] }, [t('Build')]] },
    { type: 'heading', level: 2, id: 'run', content: [t('Run it')] },
    { type: 'code', lang: 'python', value: 'print("a")\n----\nprint("b")\n' },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a*b')], [t('2')]]] },
    { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')] },
    { type: 'footnote', notes: [{ text: 'As root, or with sudo.' }] },
  ],
};

const ADOC = `= Install guide
:lang: en

[[setup]]
== Set up

Run \`\`make\`\` as **root** firstfootnote:[As root, or with sudo.].

* Clone
[start=3]
.. Fetch
.. Pull
* Build

[[run]]
=== Run it

[source,python]
-----
print("a")
----
print("b")
-----

[cols="1,1",options="header"]
|===
|Name |Size

|a&#42;b |2
|===

.Mind
[WARNING]
====
Back up first.
====
`;

test('toAsciiDoc writes the title, headings with ids, a nested list from 3, code holding ----, a table with a head row, a titled warning and a footnote at its marker', () => {
  assert.equal(toAsciiDoc(DOC), ADOC);
});

test('toAsciiDoc writes markup characters as references, and a line that would open a block or an admonition safe', () => {
  const doc = [{ type: 'paragraph', content: [t('* a [b] {c} -- d')] }, { type: 'paragraph', text: 'NOTE: hi\n. dot' }];
  assert.equal(toAsciiDoc(doc), '&#42; a &#91;b&#93; &#123;c&#125; -&#45; d\n\nNOTE&#58; hi\n&#46; dot\n');
});
