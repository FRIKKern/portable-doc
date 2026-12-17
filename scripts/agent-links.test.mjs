import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';

// check-docs checks the file but drops the fragment. Both shortcuts must reach their section.
const md = new MarkdownIt({ html: true });
const parse = (file) => md.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), {});
const links = parse('AGENTS.md').flatMap((block) => block.children ?? [])
  .filter((token) => token.type === 'link_open').map((token) => token.attrGet('href'));
const guide = parse('CONTRIBUTING.md');
const headings = guide.filter((token, i) => guide[i - 1]?.type === 'heading_open').map((token) => token.content);

for (const title of ['Adding an import format', 'Adding a writer']) {
  test(`AGENTS.md links to the CONTRIBUTING section “${title}”`, () => {
    const target = `CONTRIBUTING.md#${title.toLowerCase().replaceAll(' ', '-')}`;
    assert.ok(links.includes(target), `Fix: link AGENTS.md to ${target}`);
    assert.ok(headings.includes(title), `Fix: restore the heading “${title}” in CONTRIBUTING.md or update the shortcut and its test`);
  });
}
