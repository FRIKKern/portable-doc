import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPage } from '../examples/react-app/src/render.mjs';

// The React example's page render, run against the workspace package so the example cannot rot.
// Importing it writes nothing: only `npm start` in examples/react-app writes out/.

test('the example renders the starter doc as a page', () => {
  const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
  const first = starter.blocks.find((b) => b.type === 'heading');
  assert.ok(first?.id, 'the starter opens with a heading that has its own id');
  const html = renderPage(starter);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<div class="bp-paper-surface">/);
  assert.ok(html.includes(`<h1 id="${first.id}">${first.text}</h1>`), 'the first heading with its id');
  assert.match(html, /<link rel="stylesheet" href="paper-surface\.css">/);
});
