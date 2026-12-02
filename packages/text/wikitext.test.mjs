import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toWikitext } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const link = (href) => [{ type: 'link', attrs: { href } }];

test('a doc writes MediaWiki wikitext, with each run wikitext reads as markup in <nowiki>', () => {
  const doc = {
    title: 'Runbook',
    blocks: [
      { type: 'heading', level: 2, content: [t('Deploy')] },
      { type: 'paragraph', content: [t('Read the '), t('guide', ['bold']), t(' and the '), t('notes', ['italic']), t(' on '), t('the site', link('https://example.com/docs')), t(', then '), { type: 'wikilink', target: 'Release plan', alias: 'the plan' }, t('.[1]')] },
      { type: 'paragraph', content: [t("Type ''quotes'' and [[brackets]] as they are.[2]")] },
      { type: 'heading', level: 3, content: [t('Steps')] },
      { type: 'list', items: [{ content: [t('Build')], children: [{ type: 'list', ordered: true, items: [[t('Test')], [t('Tag')]] }] }, [t('Ship')]] },
      { type: 'table', head: [[t('Step')], [t('Time')]], rows: [[[t('Build')], [t('2 min')]]] },
      { type: 'code', lang: 'python', value: 'print("ship")\n' },
      { type: 'callout', tone: 'warning', content: [t('Never ship on Friday.')] },
      { type: 'figure', caption: 'The pipeline', child: { type: 'image', src: 'pipeline.png', alt: 'Build, test, ship' } },
      { type: 'footnote', notes: [{ text: 'Kept in the wiki.' }, { text: 'As typed.' }] },
    ],
  };
  assert.equal(
    toWikitext(doc),
    `'''Runbook'''

== Deploy ==

Read the '''guide''' and the ''notes'' on [https://example.com/docs the site], then [[Release plan|the plan]].<ref name="fn1">Kept in the wiki.</ref>

Type <nowiki>''</nowiki>quotes<nowiki>''</nowiki> and <nowiki>[[</nowiki>brackets<nowiki>]]</nowiki> as they are.<ref name="fn2">As typed.</ref>

=== Steps ===

* Build
*# Test
*# Tag
* Ship

{| class="wikitable"
! Step
! Time
|-
| Build
| 2 min
|}

<syntaxhighlight lang="python">
print("ship")
</syntaxhighlight>

<div class="pd-callout pd-callout-warning">
'''Warning'''

Never ship on Friday.
</div>

[[File:pipeline.png|thumb|alt=Build, test, ship|The pipeline]]

<references />
`,
  );
});

test('the options: no title line, a page prefix for links to other docs, a template for callouts', () => {
  const doc = { title: 'Runbook', blocks: [{ type: 'paragraph', content: [t('See '), t('setup', link('../guides/setup.json#install')), t(' and '), t('top', link('#deploy'))] }, { type: 'callout', tone: 'info', title: 'Mind', content: [t('x')] }] };
  assert.equal(toWikitext(doc, { title: false, pagePrefix: 'Docs/', template: 'Note' }), "See [[Docs/setup#install|setup]] and [[#deploy|top]]\n\n{{Note|1=\n'''Mind'''\n\nx\n}}\n");
});

test('a line start, a quote run between marks, a checklist, a right-aligned column, an unknown language and math', () => {
  const blocks = [
    { type: 'paragraph', content: [t('# not a heading')] },
    { type: 'paragraph', content: [t('bold', ['bold']), t('it', ['italic']), t("'s")] },
    { type: 'list', task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')] }] },
    { type: 'table', cols: [{}, { type: 'num' }], head: [[t('a|b')], [t('n')]], rows: [[[t('x')], [t('7')]]] },
    { type: 'code', lang: 'nolang', value: 'x' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
  ];
  assert.equal(
    toWikitext(blocks),
    `<nowiki>#</nowiki> not a heading\n\n'''bold'''<nowiki/>''it''&#39;s\n\n* ☑ done\n* ☐ todo\n\n{| class="wikitable"\n! a<nowiki>|</nowiki>b\n! style="text-align:right" | n\n|-\n| x\n| style="text-align:right" | 7\n|}\n\n<syntaxhighlight>\nx\n</syntaxhighlight>\n\n<math display="block">E = mc^2</math>\n\n----\n`,
  );
});
