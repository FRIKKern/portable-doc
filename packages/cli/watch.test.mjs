import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';
import { main } from './index.js';

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const clean = { blocks: [words('Boats leave at noon.')] };
const noAlt = { blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] };

/** Write `docs` (name to JSON value, or bytes) under `dir`. */
function put(dir, docs) {
  for (const [name, doc] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.isBuffer(doc) ? doc : JSON.stringify(doc));
  }
}

/** Run `fn` with `dir` as the working folder, where the portable-doc.json search starts. */
async function from(dir, fn) {
  const back = process.cwd();
  process.chdir(dir);
  try {
    return await fn();
  } finally {
    process.chdir(back);
  }
}

/** watch over a temp folder holding `docs`, with a fake watcher and a fake clock: no timers, no real file events. The folder is a git root and the working folder, so with `opts` {} its own portable-doc.json is read. With `sub`, that folder under it is the one watched. */
async function harness(docs, opts = { noConfig: true }, sub = '') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'watch-command-')));
  fs.mkdirSync(path.join(dir, '.git'));
  put(dir, docs);
  const out = [];
  const timers = new Map();
  let next = 1;
  const folder = path.join(dir, sub);
  const listeners = new Map(); // folder -> what watch gave fs.watch for it; the watched one's also hears the folders under it
  let closed = 0;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (at, options, fn) => {
    if (at === folder) assert.deepEqual(options, { recursive: true });
    else assert.ok(!options.recursive, `only the folder is watched whole, not ${at}`);
    listeners.set(at, fn);
    if (at === folder) watching();
    return { close: () => void closed++, on() {} };
  };
  /** The change event a write to `name`, from `dir`, causes in each folder that hears it. */
  const send = (kind, name) => {
    const rel = name === null ? null : path.relative(folder, path.join(dir, name));
    if (rel === null || !rel.startsWith('..')) listeners.get(folder)(kind, rel);
    else listeners.get(path.dirname(path.join(dir, name)))?.(kind, path.basename(name));
  };
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr() {} };
  const done = await from(dir, async () => {
    const running = watchFolder(folder, opts, io, { watch, clock, stopped });
    await Promise.race([ready, running]); // a usage error rejects before it watches
    return { running };
  });
  return {
    dir,
    out,
    /** Write a doc and send its change event, as an editor's save does. */
    save(name, doc) {
      put(dir, { [name]: doc });
      send('change', name);
    },
    event: (name) => send('rename', name),
    pending: () => timers.size,
    /** Let the 150 ms pass: run each waiting timer and its recheck. */
    async tick() {
      const due = [...timers.values()];
      timers.clear();
      await Promise.all(due.map((fn) => fn()));
    },
    async end() {
      stop();
      const code = await done.running;
      fs.rmSync(dir, { recursive: true });
      return { code, closed: closed === listeners.size };
    },
  };
}

test('watch checks the folder once, then prints a broken save, nothing for an unchanged save, and clean now for the fix', async () => {
  const w = await harness({ 'guide.json': clean, 'notes.json': clean });
  assert.deepEqual(w.out, ['total: 0 problems in 0 of 2 docs\n']);
  w.out.length = 0;
  const guide = path.join(w.dir, 'guide.json');

  // Two saves within the debounce count once.
  w.save('guide.json', noAlt);
  w.save('guide.json', noAlt);
  assert.equal(w.pending(), 1);
  await w.tick();
  assert.deepEqual(w.out, [`${guide}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\ntotal: 1 problem in 1 of 2 docs\n`]);
  w.out.length = 0;

  w.save('guide.json', noAlt);
  await w.tick();
  assert.deepEqual(w.out, [], 'an unchanged save prints nothing');

  w.save('guide.json', clean);
  await w.tick();
  assert.deepEqual(w.out, [`${guide}: clean now\ntotal: 0 problems in 0 of 2 docs\n`]);

  const { code, closed } = await w.end();
  assert.equal(code, 0);
  assert.ok(closed, 'the watcher is closed on stop');
});

test('watch prints the problems found at start, and a new clean doc prints nothing', async () => {
  const w = await harness({ 'a.json': noAlt });
  assert.deepEqual(w.out, [`${path.join(w.dir, 'a.json')}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\ntotal: 1 problem in 1 of 1 doc\n`]);
  w.out.length = 0;
  w.save('b.json', clean);
  await w.tick();
  assert.deepEqual(w.out, []);
  assert.equal((await w.end()).code, 0);
});

test('watch leaves editor temp files, dot folders, non-docs and the config out', async () => {
  const w = await harness({ 'a.json': clean });
  for (const name of ['.#a.json', '#a.json#', 'a.json~', 'a.json.swp', '4913', path.join('.git', 'x.json'), path.join('node_modules', 'x.json'), 'portable-doc.json', 'notes.md']) w.event(name);
  w.event(null);
  assert.equal(w.pending(), 0);
  w.event(path.join('sub', 'b.json'));
  assert.equal(w.pending(), 1);
  assert.equal((await w.end()).code, 0);
});

test('watch takes one folder and not stdin', async () => {
  const io = { stdout() {}, stderr() {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['watch', '-'], io), 2);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'watch-file-')), 'a.json');
  fs.writeFileSync(file, JSON.stringify(clean));
  assert.equal(await main(['watch', file], io), 2);
  fs.rmSync(path.dirname(file), { recursive: true });
});

// watch reads portable-doc.json as check does: for the same settings, the same problems.

/** What check --json prints for the docs under `dir` (its folder `sub`), run from `dir` with `args`. */
async function checkRows(dir, args = [], sub = '') {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), stdinIsTTY: true, stdoutIsTTY: false };
  const status = await from(dir, () => main(['check', path.join(dir, sub), '--json', ...args], io));
  assert.ok(status === 0 || status === 1, stderr);
  return JSON.parse(stdout);
}
const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort();
/** The problem rows watch --json printed. */
const watched = (out) => out.map((t) => JSON.parse(t)).flatMap((l) => l.problems);

const tagged = (tag) => ({ meta: { tags: [tag] }, blocks: [words('Boats leave at noon.')] });
const linked = (href) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Read the ' }, { type: 'link', href, children: [{ type: 'text', value: 'harbour guide' }] }, { type: 'text', value: '.' }] }] });
const cited = (key) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Tides turn at one ' }, { type: 'code', value: `[@${key}]` }, { type: 'text', value: '.' }] }] });
/** The first bytes of a PNG: its signature and an IHDR chunk with the width and height. */
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

test('watch names a tag outside lint.tags as one problem, and says clean now only once it is mended', async () => {
  const w = await harness({ 'portable-doc.json': { lint: { tags: ['ops'] } }, 'guide.json': tagged('ops') }, {});
  assert.deepEqual(w.out, ['total: 0 problems in 0 of 1 doc\n']);
  w.out.length = 0;
  const guide = path.join(w.dir, 'guide.json');

  w.save('guide.json', tagged('billing'));
  await w.tick();
  assert.equal(w.out.length, 1, 'the save prints');
  const [problem, total, ...rest] = w.out[0].split('\n');
  assert.ok(problem.startsWith(`${guide}: lint tag-unknown at /meta/tags/0: the tag billing is not in lint.tags`), problem);
  assert.equal(total, 'total: 1 problem in 1 of 1 doc');
  assert.deepEqual(rest, ['']);
  w.out.length = 0;

  w.save('guide.json', tagged('ops'));
  await w.tick();
  assert.deepEqual(w.out, [`${guide}: clean now\ntotal: 0 problems in 0 of 1 doc\n`]);
  assert.equal((await w.end()).code, 0);
});

test('watch names a doc that grew over the budget', async () => {
  const w = await harness({ 'portable-doc.json': { budget: { docWords: 3 } }, 'guide.json': { blocks: [words('Boats leave.')] } }, {});
  assert.deepEqual(w.out, ['total: 0 problems in 0 of 1 doc\n']);
  w.out.length = 0;
  w.save('guide.json', clean);
  await w.tick();
  assert.deepEqual(w.out, [`${path.join(w.dir, 'guide.json')}: budget doc-words at (root): the doc has 4 words, over the budget of 3 (docWords)\ntotal: 1 problem in 1 of 1 doc\n`]);
  assert.equal((await w.end()).code, 0);
});

test('watch without such settings, or with --no-config, finds what it found before', async () => {
  const docs = { 'tagged.json': tagged('billing'), 'guide.json': noAlt };
  for (const [config, opts] of [[{}, {}], [{ lint: { tags: ['ops'] }, budget: { docWords: 3 } }, { noConfig: true }]]) {
    const w = await harness({ ...docs, 'portable-doc.json': config }, opts);
    assert.deepEqual(w.out, [`${path.join(w.dir, 'guide.json')}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\ntotal: 1 problem in 1 of 2 docs\n`]);
    assert.equal((await w.end()).code, 0);
  }
});

// Each setting, docs that show it, and the rules check then finds.
const SETTINGS = [
  ['lint.tags', { lint: { tags: ['ops'] } }, { 'a.json': tagged('billing') }, ['tag-unknown']],
  ['lint.domains', { lint: { domains: ['example.com'] } }, { 'a.json': linked('https://example.org/guide') }, ['link-domain']],
  ['lint.allowHosts', { lint: { allowHosts: ['build.internal'] } }, { 'a.json': linked('https://build.internal/') }, []],
  ['lint.dateFormat', { lint: { dateFormat: 'iso' } }, { 'a.json': { blocks: [words('The ferry sails on 25/12/2026 at noon.')] } }, ['date-format']],
  ['lint.bannedWords, an error', { lint: { bannedWords: [{ word: 'Project Falcon' }] } }, { 'a.json': { blocks: [words('Project Falcon sails at noon.')] } }, ['banned-words']],
  ['budget', { budget: { docWords: 3 } }, { 'a.json': clean }, ['doc-words']],
  ['references', { references: 'refs.json' }, { 'refs.json': { blocks: [{ ...words('Smith on tides.'), id: 'smith' }] }, 'a.json': cited('jones'), 'b.json': cited('smith') }, ['missing']],
  ['kinds', { kinds: { rfc: { match: 'rfcs/**', sections: [{ heading: 'Problem' }] } } }, { 'rfcs/a.json': clean }, ['missing-section']],
  ['vars', { vars: { product: 'Acme' } }, { 'a.json': { blocks: [words('Boats leave {{harbour}} at noon.')] } }, ['unknown-var']],
  ['approvals', { approvals: { required: ['legal/**'] } }, { 'legal/a.json': clean }, ['unapproved']],
  ['a local image off its size', {}, { 'harbour.png': png(400, 300), 'a.json': { blocks: [{ type: 'image', src: './harbour.png', alt: 'The harbour at dawn', width: 400, height: 400 }] } }, ['image-ratio']],
  ["a subfolder's own portable-doc.json", { budget: { docWords: 100 } }, { 'a.json': clean, 'api/portable-doc.json': { budget: { docWords: 3 }, exclude: ['old/**'] }, 'api/b.json': clean, 'api/old/c.json': clean }, ['doc-words']],
];

for (const [name, config, docs, rules] of SETTINGS) {
  test(`watch finds the problems check finds: ${name}`, async () => {
    const w = await harness({ 'portable-doc.json': config, ...docs }, { json: true });
    const expected = await checkRows(w.dir);
    assert.deepEqual(expected.map((r) => r.rule), rules, 'check finds what the doc was made to show');
    assert.deepEqual(sorted(watched(w.out)), sorted(expected));
    assert.equal((await w.end()).code, 0);
  });
}

test("watch leaves a saved doc out when its subfolder's own portable-doc.json excludes it", async () => {
  const w = await harness({ 'a.json': clean, 'api/portable-doc.json': { exclude: ['old/**'] }, 'api/old/c.json': clean }, {});
  assert.deepEqual(w.out, ['total: 0 problems in 0 of 1 doc\n']);
  w.out.length = 0;
  w.save(path.join('api', 'old', 'c.json'), noAlt);
  await w.tick();
  assert.deepEqual(w.out, []);
  assert.equal((await w.end()).code, 0);
});

test('watch --skip takes the checks check --skip takes', async () => {
  const docs = { 'portable-doc.json': { budget: { docWords: 3 }, vars: { product: 'Acme' } }, 'a.json': { blocks: [words('Boats leave {{harbour}} at noon.')] } };
  const w = await harness(docs, { json: true, skip: 'vars' });
  assert.deepEqual(sorted(watched(w.out)), sorted(await checkRows(w.dir, ['--skip', 'vars'])));
  assert.deepEqual(watched(w.out).map((r) => r.rule), ['doc-words']);
  assert.equal((await w.end()).code, 0);
});

// The references doc is a doc people write in, not a setting: watch follows it while it runs.

const sources = (...ids) => ({ blocks: ids.map((id) => ({ ...words(`${id} on tides.`), id })) });
/** The problems of every doc as watch --json last gave them. */
function standing(out) {
  const docs = new Map();
  for (const l of out.map((t) => JSON.parse(t))) {
    if (l.event === 'removed') docs.delete(l.file);
    else docs.set(l.file, l.problems);
  }
  return [...docs.values()].flat();
}
/** Let watch catch up, then hold what it says of every doc against check. */
async function agrees(w, rules, message, sub) {
  await w.tick();
  const expected = await checkRows(w.dir, [], sub);
  assert.deepEqual(expected.map((r) => r.rule), rules, `${message}: check finds what the docs were made to show`);
  assert.deepEqual(sorted(standing(w.out)), sorted(expected), message);
}

// Where the references doc lies: a doc in the watched folder, one there no check reads, and one outside it.
for (const refs of ['docs/refs.json', 'docs/.sources/refs.json', 'sources/refs.json']) {
  test(`watch follows a source added to and taken out of ${refs}`, async () => {
    const w = await harness({ 'portable-doc.json': { references: refs }, [refs]: sources('smith'), 'docs/a.json': cited('jones'), 'docs/b.json': cited('smith'), 'docs/c.json': clean }, { json: true }, 'docs');
    await agrees(w, ['missing'], 'at the start', 'docs');

    w.save(refs, sources('smith', 'jones'));
    await agrees(w, [], 'a source added: the doc already shown with a problem is clean', 'docs');
    w.save('docs/d.json', cited('jones'));
    await agrees(w, [], 'a doc saved after cites the new source', 'docs');

    w.out.length = 0;
    w.save(refs, sources('jones'));
    await w.tick();
    assert.deepEqual(w.out.map((t) => JSON.parse(t)).map((l) => [l.event, path.basename(l.file), l.problems.map((p) => p.message)]), [['changed', 'b.json', ['[@smith] is not in the references']]], 'a source taken out: only the doc citing it is named');
    assert.deepEqual(await w.end(), { code: 0, closed: true });
  });
}

test('watch keeps the last sources while the references doc is half written or gone, then takes the new ones', async () => {
  const w = await harness({ 'portable-doc.json': { references: 'sources/refs.json' }, 'sources/refs.json': sources('smith'), 'docs/a.json': cited('jones'), 'docs/b.json': cited('smith') }, {}, 'docs');
  const a = path.join(w.dir, 'docs', 'a.json');
  const missing = `${a}: links missing at /blocks/0: [@jones] is not in the references\n`;
  assert.deepEqual(w.out, [`${missing}total: 1 problem in 1 of 2 docs\n`]);
  w.out.length = 0;

  for (const half of ['', '{"blocks":[{"type":"paragraph","id":"jo']) {
    w.save('sources/refs.json', Buffer.from(half));
    w.save('docs/b.json', cited('smith'));
    await w.tick();
    assert.deepEqual(w.out, [], 'half written: nothing changes');
  }
  fs.rmSync(path.join(w.dir, 'sources', 'refs.json'));
  w.event('sources/refs.json');
  w.save('docs/b.json', cited('smith'));
  await w.tick();
  assert.deepEqual(w.out, [], 'gone for a moment: nothing changes');

  w.save('sources/refs.json', sources('smith', 'jones'));
  await w.tick();
  assert.deepEqual(w.out, [`${a}: clean now\ntotal: 0 problems in 0 of 2 docs\n`], 'whole again: the new source counts, though no doc was saved');
  assert.equal((await w.end()).code, 0);
});

test("watch follows the references doc a subfolder's own portable-doc.json names", async () => {
  const w = await harness({ 'portable-doc.json': { references: 'refs.json' }, 'refs.json': sources('smith'), 'a.json': cited('jones'), 'api/portable-doc.json': { references: 'refs.json' }, 'api/refs.json': sources('smith'), 'api/b.json': cited('jones') }, { json: true });
  await agrees(w, ['missing', 'missing'], 'at the start');
  w.save('api/refs.json', sources('jones'));
  await agrees(w, ['missing'], "only the subfolder's doc has the new source");
  assert.equal((await w.end()).code, 0);
});

test('watch --fix checks the docs citing a changed source again without rewriting them', async () => {
  const w = await harness({ 'portable-doc.json': { references: 'refs.json' }, 'refs.json': sources('smith'), 'a.json': cited('jones') }, { fix: true });
  const a = path.join(w.dir, 'a.json');
  const bytes = fs.readFileSync(a, 'utf8');
  w.out.length = 0;
  w.save('refs.json', sources('jones'));
  await w.tick();
  assert.ok(w.out.includes(`${a}: clean now\ntotal: 0 problems in 0 of 2 docs\n`), w.out.join(''));
  assert.equal(fs.readFileSync(a, 'utf8'), bytes, 'only a saved doc is tidied');
  assert.equal((await w.end()).code, 0);
});

test('watch shows the problems of a doc in a new folder whose portable-doc.json is half written, and reads it again at the next save', async () => {
  for (const next of ['new/a.json', 'new/portable-doc.json', 'b.json']) {
    const w = await harness({ 'portable-doc.json': { lint: { maxWords: 200 } }, 'b.json': clean }, {});
    w.out.length = 0;
    const a = path.join(w.dir, 'new', 'a.json');
    w.save('new/portable-doc.json', Buffer.from('{"lint":{"ign'));
    w.save('new/a.json', noAlt);
    await w.tick();
    assert.deepEqual(w.out, [`${a}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\ntotal: 1 problem in 1 of 2 docs\n`], 'its problems show');
    w.out.length = 0;

    const own = { lint: { ignore: ['image-alt'] } };
    if (next !== 'new/portable-doc.json') put(w.dir, { 'new/portable-doc.json': own });
    w.save(next, { 'new/a.json': noAlt, 'new/portable-doc.json': own, 'b.json': clean }[next]);
    await w.tick();
    assert.deepEqual(w.out, [`${a}: clean now\ntotal: 0 problems in 0 of 2 docs\n`], `read again when ${next} is saved`);
    assert.equal((await w.end()).code, 0);
  }
});

// --fix skips the save its own write causes, but not when the sources or the settings changed in the same moment.

/** After the race: the change events that --fix's writes to `names` cause print nothing, write nothing and leave nothing waiting. */
async function settles(w, names) {
  await w.tick();
  const bytes = () => names.map((name) => fs.readFileSync(path.join(w.dir, name), 'utf8'));
  const before = bytes();
  w.out.length = 0;
  for (let i = 0; i < 2; i++) {
    for (const name of names) w.event(name);
    await w.tick();
  }
  assert.deepEqual(w.out, [], 'its own writes print nothing more');
  assert.deepEqual(bytes(), before, 'nor are the docs written again');
  assert.equal(w.pending(), 0);
}

for (const [refs, sub] of [['docs/refs.json', 'docs'], ['sources/refs.json', 'docs']]) {
  for (const [what, from, to, start, end] of [
    ['added to', ['smith'], ['smith', 'jones'], ['missing'], []],
    ['taken out of', ['smith', 'jones'], ['smith'], [], ['missing']],
  ]) {
    test(`watch --fix follows a source ${what} ${refs} just as its own write to a doc comes back`, async () => {
      const w = await harness({ 'portable-doc.json': { references: refs }, [refs]: sources(...from), 'docs/a.json': clean, 'docs/b.json': cited('smith') }, { fix: true, json: true }, sub);
      w.save('docs/a.json', cited('jones'));
      await agrees(w, start, 'a.json saved and tidied', sub);
      assert.deepEqual(w.out.map((t) => JSON.parse(t)).at(-1).fixed, ['layout']);
      w.out.splice(0, w.out.length, ...w.out.slice(-1));

      w.event('docs/a.json'); // --fix's own write, heard before the sources
      w.save(refs, sources(...to));
      await w.tick();
      const ours = w.out.slice(1).map((t) => JSON.parse(t)).filter((l) => path.basename(l.file) === 'a.json');
      assert.deepEqual(ours.map((l) => [l.event, l.problems.map((p) => p.rule), l.fixed]), [['changed', end, []]], 'a.json is named once, and not as fixed again');
      assert.deepEqual((await checkRows(w.dir, [], sub)).map((r) => r.rule), end, 'as check has it');
      await settles(w, ['docs/a.json']);
      assert.equal((await w.end()).code, 0);
    });
  }
}

// The new folder's settings, whole at last: they take a problem away, bring one, or leave the doc out.
for (const [what, own, doc, before, after] of [
  ['take a problem away', { lint: { ignore: ['image-alt'] } }, noAlt, 1, (a) => `${a}: clean now\ntotal: 0 problems in 0 of 2 docs\n`],
  ['bring a problem', { budget: { docWords: 3 } }, clean, 0, (a) => `${a}: budget doc-words at (root): the doc has 4 words, over the budget of 3 (docWords)\ntotal: 1 problem in 1 of 2 docs\n`],
  ['leave the doc out', { exclude: ['a.json'] }, noAlt, 1, (a) => `${a}: gone\ntotal: 0 problems in 0 of 1 doc\n`],
]) {
  test(`watch --fix reads a new folder's half-written portable-doc.json again just as its own write to a doc there comes back: settings that ${what}`, async () => {
    const w = await harness({ 'portable-doc.json': { budget: { docWords: 200 } }, 'b.json': clean }, { fix: true });
    const a = path.join(w.dir, 'new', 'a.json');
    w.save('new/portable-doc.json', Buffer.from('{"lint":{"ign'));
    w.save('new/a.json', doc);
    await w.tick();
    assert.equal(w.out[1], `${a}: fixed layout\n`);
    assert.equal(w.out.length, 2 + before, w.out.join(''));
    w.out.length = 0;

    w.event('new/a.json'); // --fix's own write, heard before the settings
    w.save('new/portable-doc.json', own);
    await w.tick();
    assert.deepEqual(w.out, [after(a)], 'told once');
    await settles(w, ['new/a.json']);
    assert.equal((await w.end()).code, 0);
  });
}

test('watch --fix names a tidied doc and its problem once, and skips its own write when neither sources nor settings changed', async () => {
  const w = await harness({ 'portable-doc.json': { references: 'refs.json' }, 'refs.json': sources('smith'), 'a.json': clean }, { fix: true });
  const a = path.join(w.dir, 'a.json');
  w.out.length = 0;
  w.save('a.json', cited('jones'));
  await w.tick();
  assert.deepEqual(w.out, [`${a}: fixed layout\n`, `${a}: links missing at /blocks/0: [@jones] is not in the references\ntotal: 1 problem in 1 of 2 docs\n`]);
  await settles(w, ['a.json']);
  assert.equal((await w.end()).code, 0);
});
