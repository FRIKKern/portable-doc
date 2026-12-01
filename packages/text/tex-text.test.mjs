import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';
import { MACROS } from './tex-text.js';

const plain = (tex) => toPlainText([{ type: 'equation', tex }]);

test('plain text writes an equation with symbols, scripts and fractions', () => {
  assert.equal(plain('E = mc^2'), 'E = mc²\n');
  assert.equal(plain('\\frac{a+b}{2}'), '(a+b)/2\n');
  assert.equal(plain('\\frac{\\pi}{2}'), 'π/2\n');
  assert.equal(plain('x_{i}^{2}'), 'xᵢ²\n');
  assert.equal(plain('x^{n+1}'), 'xⁿ⁺¹\n');
  // A script Unicode has no characters for keeps its mark, in brackets when it is longer than one.
  assert.equal(plain('x^{y+1} + e^z'), 'x^(y+1) + e^z\n');
  assert.equal(plain('\\alpha \\leq \\pi'), 'α ≤ π\n');
  assert.equal(plain('\\sqrt{x+1} \\times \\infty'), '√(x+1) × ∞\n');
});

test('an unknown macro stays as written, never guessed', () => {
  assert.equal(plain('\\unknown{x}'), '\\unknown x\n');
  // \le is not in the renderer's table (\leq is), so it is not guessed either.
  assert.equal(plain('a \\le b'), 'a \\le b\n');
  assert.equal(plain('a}b'), 'a}b\n');
});

test('10,000 nested braces or fractions render without throwing', () => {
  const braces = plain(`${'{'.repeat(10000)}x${'}'.repeat(10000)}`);
  assert.ok(braces.includes('x'));
  assert.doesNotThrow(() => plain('\\frac'.repeat(10000)));
  assert.doesNotThrow(() => plain('x^'.repeat(10000)));
});

test("the macro table equals the renderer's in packages/react/src/blocks/math.ts", () => {
  const src = fs.readFileSync(new URL('../react/src/blocks/math.ts', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('const MACROS'), src.indexOf('\n}', src.indexOf('const MACROS')));
  const theirs = Object.fromEntries([...block.matchAll(/'\\\\([a-zA-Z]+)': '([^']*)'/g)].map((m) => [`\\${m[1]}`, m[2]]));
  assert.ok(Object.keys(theirs).length > 40);
  assert.deepEqual(MACROS, theirs);
});

test('Markdown keeps the TeX as written', () => {
  assert.equal(toMarkdown([{ type: 'equation', tex: 'E = mc^2' }]), '$`E = mc^2`$\n');
  assert.equal(toMarkdown([{ type: 'equation', tex: '\\frac{\\alpha}{2}', display: true }]), '```math\n\\frac{\\alpha}{2}\n```\n');
});
