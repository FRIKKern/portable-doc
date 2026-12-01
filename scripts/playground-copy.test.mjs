// The playground's Copy button: what it puts on the clipboard for each output tab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyOf } from './playground/outputs.js';

const view = { html: '<p>Hi</p>', markdown: '# Hi\n', text: 'Hi\n' };

test('copyOf gives each tab its own text', () => {
  assert.deepEqual(copyOf('markdown', view, '{}'), { label: 'Markdown', text: '# Hi\n' });
  assert.deepEqual(copyOf('text', view, '{}'), { label: 'text', text: 'Hi\n' });
  assert.deepEqual(copyOf('html', view, '{}'), { label: 'HTML', text: '<p>Hi</p>' });
  assert.deepEqual(copyOf('render', view, '{"blocks":[]}'), { label: 'JSON', text: '{"blocks":[]}\n' });
  assert.deepEqual(copyOf('render', view, '{"blocks":[]}\n'), { label: 'JSON', text: '{"blocks":[]}\n' });
  const empty = { html: '', markdown: '', text: '' };
  assert.equal(copyOf('markdown', empty, '{}'), null);
  assert.equal(copyOf('text', empty, '{}'), null);
  assert.equal(copyOf('html', empty, '{}'), null);
  assert.equal(copyOf('render', empty, '  '), null);
  assert.equal(copyOf('changes', view, '{}'), null);
  assert.equal(copyOf('blocks', view, '{}'), null);
});
