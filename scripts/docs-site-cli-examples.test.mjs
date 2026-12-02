// SPDX-License-Identifier: Apache-2.0
// The Command line page shows, under each command, its first example as it ran when the site was
// built; each output shown equals a fresh run, so a changed command changes the site. A command
// whose example needs git shows no output and says why.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { MAX_LINES, NO_RUN, cut, exampleOf, insertRuns, runExample, shownRun } from './lib/docs-cli-examples.mjs';
import { loadCommands } from '../packages/cli/registry.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cli-examples-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const unescape = (html) => html.replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');

test('the Command line page shows each runnable example with the output a fresh run gives', async () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const html = fs.readFileSync(path.join(out, 'cli.html'), 'utf8');
  const commands = [...(await loadCommands()).values()];
  let ran = 0;
  for (const command of commands) {
    const part = new RegExp(`<div class="cli-run" id="run-${command.name}">([\\s\\S]*?)</div>`).exec(html)?.[1];
    assert.ok(part, `cli.html: nothing under ${command.name}`);
    const example = exampleOf(command);
    const shown = /<pre class="source cli-output"><code>([\s\S]*?)<\/code><\/pre>/.exec(part)?.[1];
    if (example.why) {
      assert.equal(shown, undefined, `${command.name}: shows output though ${example.why}`);
      assert.ok(part.includes('Usage only'), `${command.name}: does not say why it shows no output`);
      continue;
    }
    assert.ok(shown, `cli.html: no output block for ${command.name}`);
    const fresh = await runExample(example.argv);
    assert.ok(!fresh.output.includes('\u001b['), `${command.name}: its output holds terminal colours`);
    assert.equal(unescape(shown), shownRun(example.line, fresh), `${command.name}: the output shown is not what a fresh run gives`);
    ran++;
  }
  assert.ok(ran > 30, `only ${ran} commands ran their example`);
});

test('a command whose example needs git shows no output and says why', async () => {
  const commands = await loadCommands();
  for (const name of ['blame', 'history', 'hook']) {
    assert.ok(commands.has(name), `no ${name} command`);
    assert.match(NO_RUN[name], /git/);
    assert.deepEqual(exampleOf(commands.get(name)), { why: NO_RUN[name] });
  }
  const page = insertRuns('<h3 id="blame">Blame<a class="anchor" href="#blame" aria-label="Link to this section">#</a></h3>', [{ name: 'blame', title: 'Blame', html: '<div class="cli-run" id="run-blame"><p class="cli-no-run">Usage only</p></div>' }]);
  assert.match(page, /<\/h3><div class="cli-run" id="run-blame">/);
  assert.throws(() => insertRuns('<h3 id="x">Other<a class="anchor" href="#x">#</a></h3>', [{ name: 'blame', title: 'Blame', html: '' }]), /no "## Blame" heading/);
});

test('an example line is split as a shell would, and one that needs a shell is not run', () => {
  const command = (line) => ({ name: 'find', readme: `## Find\n\n\`\`\`console\n$ npx portable-doc ${line}\nout\n\`\`\`` });
  assert.deepEqual(exampleOf(command('find "fuel dock" docs')), { line: 'find "fuel dock" docs', argv: ['find', 'fuel dock', 'docs'] });
  assert.deepEqual(exampleOf(command("move-section guide.json '#install' install.json")).argv, ['move-section', 'guide.json', '#install', 'install.json']);
  assert.deepEqual(exampleOf(command('render notes.json | head')), { why: 'its example needs a shell' });
  assert.deepEqual(exampleOf({ name: 'find', readme: '## Find\n\nNo example.' }), { why: 'its README section shows no command line to run' });
});

test('output longer than the limit is cut with a note, and an exit code that is not 0 is shown', () => {
  const long = Array.from({ length: MAX_LINES + 4 }, (_, i) => `line ${i}`).join('\n');
  const lines = cut(long).split('\n');
  assert.equal(lines.length, MAX_LINES + 1);
  assert.equal(lines.at(-1), '… (4 more lines cut)');
  assert.equal(cut('short\nrun'), 'short\nrun');
  assert.equal(shownRun('validate broken.json', { output: 'broken.json: invalid', code: 1 }), '$ portable-doc validate broken.json\nbroken.json: invalid\n(exit 1)');
  assert.equal(shownRun('format --check content/', { output: '', code: 0 }), '$ portable-doc format --check content/\n(no output)');
});
