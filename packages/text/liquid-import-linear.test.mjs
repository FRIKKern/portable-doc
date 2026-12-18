// liquid-import.js stays linear: a tag's arguments are cut from its closing %} by hand, not by a lazy
// match against a trailing run of spaces (the square of that run), and whether the last line written
// has words is read once per line, not once per tag after a long line of spaces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { LIQUID_TAG_KEPT_AS_TEXT, liquidToMarkdown } from './liquid-import.js';

const kept = (name) => ({ code: LIQUID_TAG_KEPT_AS_TEXT, path: '/blocks', line: 1, lines: 1, name });

test('a tag\'s arguments end before the spaces and the - ahead of its %}', () => {
  assert.deepEqual(liquidToMarkdown('{% highlight -%}\nx\n{% endhighlight %}'), { markdown: '```\nx\n```\n', from: [1, 2, 3, 3], notices: [] });
  assert.deepEqual(liquidToMarkdown('{% highlight ruby  \t -%}\nx\n{% endhighlight %}'), { markdown: '```ruby\nx\n```\n', from: [1, 2, 3, 3], notices: [] });
  assert.deepEqual(liquidToMarkdown('{% hint style="warning"  \t -%}\nx\n{%- endhint %}'), { markdown: '!!! warning\n    x\n', from: [1, 2, 3], notices: [] });
  assert.deepEqual(liquidToMarkdown('{%- tab   "npm"   -%}\nx\n{% endtab %}'), { markdown: '=== "npm"\n    x\n', from: [1, 2, 3], notices: [] });
  assert.deepEqual(liquidToMarkdown('{%a-%}{%a -%}{%a - -%}{% %}'), { markdown: '{%a-%}{%a -%}{%a - -%}{% %}', from: [1], notices: [kept('a-'), kept('a')] });
});

test('a long run of spaces in a tag costs a pass, not its square', () => {
  const line = `{%a${' '.repeat(1000)}b%}`;
  const md = Array(1000).fill(line).join('\n');
  const result = underBudget(250, () => liquidToMarkdown(md));
  assert.equal(result.markdown, md);
  assert.deepEqual(result.from, Array.from({ length: 1000 }, (_, k) => k + 1));
  assert.deepEqual(result.notices, [kept('a')]);
});

test('tags after a long line of spaces read that line once', () => {
  const spaces = ' '.repeat(400000);
  const md = `${spaces}\n${'{% tabs %}{% endtabs %}'.repeat(4000)}`;
  assert.deepEqual(underBudget(250, () => liquidToMarkdown(md)), { markdown: spaces, from: [1], notices: [] });
  const words = `${spaces}x\n${'{% tabs %}{% endtabs %}'.repeat(4000)}`;
  assert.deepEqual(underBudget(250, () => liquidToMarkdown(words)), { markdown: `${spaces}x\n`, from: [1, 2], notices: [] });
});
