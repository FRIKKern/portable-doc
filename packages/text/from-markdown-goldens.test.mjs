import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fromMarkdown } from './index.js';

// goldens/from-markdown/*.json are Barkpark's pinned Markdown imports, each { markdown, blocks }. The sync
// writes them (decisions 0003 and 0012); this test only reads them. Each fixture's markdown goes through
// fromMarkdown, and the result, as JSON writes it, must equal the fixture's blocks.
const DIR = new URL('../../goldens/from-markdown/', import.meta.url);

// The fixture count when this test was written. The folder may grow; fewer means fixtures went missing,
// and a test with nothing to compare must fail (QUALITY.md Z8).
const AT_LEAST = 14;

// Fixtures whose blocks today's fromMarkdown does not give, each with why. The goldens are never edited
// here, so the fix is Barkpark's. Matched both ways: an unlisted difference fails, and so does a listed
// fixture that now matches (or is gone), so the list can only shrink.
const BARKPARK = 'Barkpark case under #27283';
const EXPECTED_DIFFERENT = {
  // `say <b>hi</b> there`: the golden keeps only the visible text, one text run "say hi there";
  // fromMarkdown reads the <b> as a strong mark, giving "say ", strong "hi", " there".
  'html-visible-text-only.json': BARKPARK,
};

test('fromMarkdown gives the blocks of every goldens/from-markdown fixture', (t) => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
  assert.ok(files.length >= AT_LEAST, `goldens/from-markdown/ holds ${files.length} fixtures, fewer than the ${AT_LEAST} it held`);
  const differ = {};
  let compared = 0;
  for (const file of files) {
    const { markdown, blocks } = JSON.parse(fs.readFileSync(new URL(file, DIR), 'utf8'));
    assert.equal(typeof markdown, 'string', `${file} has no markdown string`);
    assert.ok(Array.isArray(blocks), `${file} has no blocks array`);
    const got = JSON.parse(JSON.stringify(fromMarkdown(markdown)));
    compared++;
    try {
      assert.deepStrictEqual(got, blocks);
      t.diagnostic(`${file}: same`);
    } catch (e) {
      differ[file] = `${e.message}\n  got: ${JSON.stringify(got)}`;
      t.diagnostic(`${file}: differs\n${differ[file]}`);
    }
  }
  assert.ok(compared >= AT_LEAST, `compared ${compared} fixtures, fewer than ${AT_LEAST}`);
  const unlisted = Object.keys(differ).filter((f) => !Object.hasOwn(EXPECTED_DIFFERENT, f));
  const stale = Object.keys(EXPECTED_DIFFERENT).filter((f) => !Object.hasOwn(differ, f));
  assert.deepEqual(unlisted, [], `fromMarkdown does not give these fixtures' blocks:\n\n${unlisted.map((f) => `${f}\n${differ[f]}`).join('\n\n')}`);
  assert.deepEqual(stale, [], `listed in EXPECTED_DIFFERENT, but fromMarkdown now gives their blocks (or the fixture is gone); take them off the list: ${stale.join(', ')}`);
});
