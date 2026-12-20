// SPDX-License-Identifier: Apache-2.0
// Runs only inside the isolated grammar worker.
import { isDeepStrictEqual } from 'node:util';
import { requireInvariant } from './url-mask-diagnostics.mjs';
import assert from 'node:assert/strict';
import { documentExits, postman, sharedImports, trace, traces } from './url-userinfo-baseline.mjs';
import { protection } from './url-mask-checks.mjs';
import { growthRatio } from './growth-ratio.mjs';
import { threadMicros } from './thread-cpu.mjs';

// Plant the query owner in source coordinates, separately from the
// password already covered by the parent. Neither parser supplies it.
export function example(value) {
  const prefix = 'https://u:p@h?%74oken=';
  const source = prefix + value;
  const owners = [[10, 11], [prefix.length, source.length]];
  const old = { shown: 'https://u:(hidden)@h?%74oken=' + value, hidden: [[10, 11]] };
  const target = { shown: 'https://u:(hidden)@h?%74oken=(hidden)', hidden: owners };
  return { source, target, old, parent: old, owners, separators: [], neighbours: [] };
}

export function activated(apis, sample) {
  const { source, target, old } = sample;
  const marker = '[redacted secret]';
  const observations = apis.map(api => traces({
    ...sharedImports(api, source, target.shown),
    ...documentExits(api, source, [], target.shown.replaceAll('(hidden)', marker)),
  }));
  const [original, parent, current] = observations;
  assert.notEqual(original, parent);
  assert.notEqual(parent, current);
  assert.deepEqual(parent, current);
  for (const [key, exit] of Object.entries(current)) {
    const prior = original[key];
    assert.equal(exit.source, prior.source);
    if (/\.(address|removed)$/.test(key)) {
      assert.deepEqual(exit, prior);
      assert.deepEqual(exit.hidden, [[0, source.length]]);
      continue;
    }
    // The job and Dockerfile command are free text. Keep both unchanged.
    const command = key === 'job' || key === 'dockerfile';
    const prefix = command ? 'curl ' : '';
    assert.equal(exit.source, prefix + source);
    assert.equal(exit.shown, command ? prefix + old.shown : exit.target);
    const before = [[prefix.length + 10, prefix.length + 11]];
    assert.deepEqual(prior.hidden, before);
    const fixture = command ? { ...sample, source: exit.source, owners: [] } : sample;
    protection(fixture, before, { hidden: exit.hidden, shown: exit.shown.replaceAll(marker, '(hidden)') });
  }
  return Object.keys(current).length;
}

export function policies([, parent, api]) {
  const value = 'https://u:Syn9@one?%74oken=xyz';
  const doc = { blocks: [{ type: 'code', value }] };
  for (const [allow, keep, expected] of [
    [[], [], 'https://u:[redacted secret]@one?%74oken=[redacted secret]'],
    [['Syn9'], [], 'https://u:Syn9@one?%74oken=[redacted secret]'],
    [['xyz'], [], 'https://u:[redacted secret]@one?%74oken=xyz'],
    [['Syn9', 'xyz'], [], value],
    [[], ['secret'], value],
  ]) {
    const result = api.redactDoc(doc, { allow, keep });
    assert.equal(result.doc.blocks[0].value, expected);
    assert.deepEqual(api.handler({ doc, allow, keep }, {}).structuredContent, result);
  }
  const local = { blocks: [{ href: 'https://u:p@localhost/x' }] };
  assert.equal(api.redactDoc(local).doc.blocks[0].href, '[redacted host]');
  assert.equal(api.redactDoc(local, { allowHosts: ['localhost'] }).doc.blocks[0].href, '[redacted secret]');
  // A full URL key and value receive identical treatment. An existing
  // key with that spelling still forces a collision suffix.
  const key = 'https://h?%74oken=x';
  const masked = 'https://h?%74oken=[redacted secret]';
  const keys = { blocks: [{ [key]: key, [masked]: 'keep' }] };
  const redacted = api.redactDoc(keys);
  assert.equal(redacted.doc.blocks[0][masked + ' 2'], masked);
  assert.deepEqual(redacted.findings, Array(2).fill({
    path: '/blocks/0/https:~1~1h?%74oken=[redacted secret] 2', kind: 'secret', length: 1,
  }));
  assert.deepEqual(api.handler({ doc: keys }, {}).structuredContent, redacted);

  // Preserve the parent's visible cut and cost even if a new mask is
  // shorter and could bring a later byte or row into view.
  const line = '* * * * * https://h?%74oken=' + 'x'.repeat(220) + '#AFTER';
  const input = line + '\n* * * * * next';
  for (const budget of [500, 600, 1000]) {
    const before = parent.fromCrontab(input, { budget });
    const after = api.fromCrontab(input, { budget });
    const rows = before.doc.blocks.find(b => b.type === 'table')?.rows;
    if (rows) rows[0][2][0].value = 'https://h?%74oken=(hidden)…';
    assert.deepEqual(after, before);
  }
  const nested = 'https://h?next='.repeat(33) + 'x';
  for (const fn of [api.urlPasswords, api.hideUrlPassword]) {
    for (const text of [nested, 'x'.repeat(2_000_001)])
      assert.throws(() => fn(text), { name: 'MaskingRefused', code: 'masking_limit', message: 'URL masking could not finish' });
  }
  const spec = { openapi: '3.0.0', info: { title: 'T', version: '1' }, servers: [{ url: nested }], paths: {} };
  for (const result of [
    api.fromCrontab('DB=' + nested), api.fromDockerfile('FROM scratch\nCMD ' + nested),
    api.fromDotenv('DB=' + nested, undefined, { name: '.env.example' }),
    api.fromMakefile('test: ## ' + nested + '\n\techo'),
    api.fromMakefile('# ' + nested + '\ntest:\n  echo', undefined, { just: true }),
    api.fromOpenApi(JSON.stringify(spec)),
  ]) assert.deepEqual(result, { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } });
  const refused = { blocks: [{ text: nested }] };
  assert.throws(() => api.redactDoc(refused), { code: 'bad_argument', message: 'URL masking could not finish' });
  assert.throws(() => api.handler({ doc: refused }, {}), e => e.code === -32602 && e.data.code === 'bad_argument');
}

export function growth(api) {
  const measure = n => {
    const text = 'https://h?' + '%74oken=abc&'.repeat(n);
    const expected = 'https://h?' + '%74oken=(hidden)&'.repeat(n);
    return threadMicros(() => {
      for (let i = 0; i < 4; i++) assert.equal(api.hideUrlPassword(text), expected);
    });
  };
  measure(256);
  const ratio = growthRatio(measure, 256, 1024);
  assert.ok(ratio > 0 && ratio <= 6);
}

// Legacy-only regions have no new owner. Test the exact previous
// output through the helpers and both document exits.
function unchanged(parent, api, source) {
  const before = parent.urlPasswords(source).map(({ start, end }) => [start, end]);
  const hidden = api.urlPasswords(source).map(({ start, end }) => [start, end]);
  const shown = api.hideUrlPassword(source);
  protection({ source, owners: [], separators: [], neighbours: [] }, before, { hidden, shown });
  assert.equal(shown, parent.hideUrlPassword(source));
  const doc = { blocks: [{ type: 'code', value: source }] };
  const expected = parent.redactDoc(doc);
  assert.deepEqual(api.redactDoc(doc), expected);
  assert.deepEqual(api.handler({ doc }, {}).structuredContent, expected);
}

export function regressions([, parent, api], i, p) {
  for (const source of [
    '[' + i + ',2]: /doc (https://h#token=' + p + ')',
    '["https://h#token=' + p + '"]: /doc',
    'https://h#token=' + p + (i % 2 ? ',' : '|') + 'https://docs.example/guide',
  ]) unchanged(parent, api, source);
  return 3;
}

export function containers([, parent, api], p = 'x') {
  for (const source of [
    '{"url":"https://h?token=' + p + '","ok":1}',
    '[1,{"url":"https://h#token=' + p + '"},"PUBLIC"]',
    JSON.stringify({ nested: JSON.stringify({ url: 'https://h#token=' + p, ok: 1 }), ok: 2 }),
    '{"url":"https://h#token=' + p + '","url":"PUBLIC","ok":1}',
    'prefix {"url":"https://h#token=' + p + '","ok":1} suffix',
    '[x]: https://h#token=' + p + ' (PUBLIC)',
    '[x]: <https://h#token=' + p + '> "PUBLIC"',
    '[x]: /doc (https://h#token=y)', '[1,2]: /doc (https://h#token=y)',
    '["https://h#token=x"]: /doc', '{"ok":1} [docs](/guide)', '[docs](/guide) {"ok":1}',
    'https://h#token=x|https://docs.example/guide', 'https://h#token=x,https://docs.example/guide',
    '[x]: https://h/' + '('.repeat(32) + 'x' + ')'.repeat(32) + '#token=x',
  ]) unchanged(parent, api, source);
  for (const prefix of ['[x](', '![alt](']) {
    const head = prefix + 'https://h?%74oken=';
    const source = head + p + ')';
    assert.deepEqual(api.urlPasswords(source), [{ start: head.length, end: head.length + p.length }]);
    assert.equal(api.hideUrlPassword(source), head + '(hidden))');
    const doc = { blocks: [{ text: source }] };
    const result = api.redactDoc(doc);
    assert.equal(result.doc.blocks[0].text, head + '[redacted secret])');
    assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
  }
  const deep = 'https://h/' + '('.repeat(33) + p + ')'.repeat(33) + '#token=x';
  for (const text of [
    '<https://h/[x](?token=a>',
    'a \\[x\\](https://h?token=abc b <!-- [x]( -->',
    '[x](https://h?token=x%29',
    '[x](https://h#token=x',
    '{"ok":1} [x](https://h?%74oken=x',
    '[x](https://h?%74oken=x [docs](/guide)',
    '[x](https://h?%74oken=x\n',
    '[x](https://h#token=x\n',
    'intro\n\n[x](https://h#token=x',
    '[x](https://h#token=x <template>',
    '[docs](/guide) `[x](https://h?%74oken=x`',
    '[docs](https://h/a(bd#token=x) tail',
    '[docs](https://h "https://h#token=x) tail',
    '[x](' + deep + ')', '[x]: ' + deep,
  ]) unchanged(parent, api, text);
}

// These fixtures own only the query value. In particular a secret query
// cannot grant an address, a link node, a mark or any part of the label.
export function addresses([parent, , api], i, body) {
  const marker = '[redacted secret]';
  const label = { type: 'text', value: 'visible' };
  const mark = href => i % 2 ? { type: 'link', attrs: { href } } : { type: 'link', href };
  const shapes = [
    src => [{ type: 'image', src, alt: 'OK' }],
    poster => [{ type: 'video', poster }],
    url => [{ type: 'embed', url }],
    href => [{ type: 'button', href }],
    href => [{ ...label, marks: [mark(href)] }],
    href => [{ type: 'link', href, children: [label] }],
  ];
  let count = 0, changed = 0;
  for (const password of ['', 'u:p@']) {
    for (const field of ['?%74oken=', '?x=1&%74oken=', '#%74oken=']) {
      const head = 'https://' + password + 'h' + field;
      const tail = i % 2 ? '&public=ok' : '';
      const source = head + body + tail;
      const grant = !field.startsWith('#');
      const next = grant ? head + marker + tail : source;
      for (const [shape, blocks] of shapes.entries()) {
        const doc = { blocks: blocks(source) };
        const prior = parent.redactDoc(doc);
        const result = api.redactDoc(doc);
        assert.notEqual(result, prior);
        assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
        if (password) {
          const old = shape === 4 ? [{ ...label, marks: [] }] : shape === 5 ? [label] : blocks(marker);
          assert.deepEqual(prior.doc.blocks, old);
          assert.deepEqual(result, prior);
        } else {
          assert.deepEqual(prior.doc, doc);
          requireInvariant(isDeepStrictEqual(result.doc.blocks, blocks(next)), 'I2');
          assert.deepEqual(result.findings.map(f => [f.kind, f.length]), grant ? [['secret', body.length]] : []);
          if (grant) changed++;
        }
        count++;
      }
    }
  }
  assert.equal(changed, 12);
  return count;
}

export function addressControls([, parent, api]) {
  const src = 'https://h?%74oken=x';
  const doc = { blocks: [{ type: 'image', src, alt: 'OK' }] };
  const result = api.redactDoc(doc);
  assert.deepEqual(result.doc.blocks, [{ type: 'image', src: 'https://h?%74oken=[redacted secret]', alt: 'OK' }]);
  assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
  for (const options of [{ allow: ['x'] }, { keep: ['secret'] }])
    assert.deepEqual(api.redactDoc(doc, options), parent.redactDoc(doc, options));
  const raw = { blocks: [{ type: 'image', src: 'https://h?token=x', alt: 'OK' }] };
  assert.equal(api.redactDoc(raw).doc.blocks[0].src, '[redacted secret]');
  const allowed = { blocks: [{ type: 'image', src: 'https://u:p@h?%74oken=x', alt: 'OK' }] };
  assert.equal(api.redactDoc(allowed, { allow: ['p'] }).doc.blocks[0].src, 'https://u:p@h?%74oken=[redacted secret]');
  const code = '[docs](/guide) `[x](https://h?%74oken=x`';
  for (const text of [code, '[x](https://h?%74oken=x\n', '[x](https://h#token=x\n',
    'intro\n\n[x](https://h#token=x', '[x](https://h#token=x <template>',
    '[x](https://h/' + '('.repeat(33) + 'x' + ')'.repeat(33) + '#token=x)\n'])
    unchanged(parent, api, text);
}

// Plant the value between fixed neighbours before either implementation
// runs. Compare the entire rendered leaf through both document adapters.
export function textExits([parent, , api], body) {
  for (const [head, tail] of [
    ['https://h?%74oken=', ''], ['https://h?x=1&%74oken=', '&public=ok'],
    ['[x](https://h?%74oken=', ')'], ['![img](https://h?%74oken=', ' "title")'],
  ]) {
    const source = head + body + tail;
    const doc = { blocks: [{ type: 'code', value: source }] };
    assert.deepEqual(parent.redactDoc(doc).doc, doc);
    const result = api.redactDoc(doc);
    const expected = head + '[redacted secret]' + tail;
    requireInvariant(result.doc.blocks[0].value === expected, 'I2');
    assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
    assert.deepEqual(api.urlPasswords(source), [{ start: head.length, end: head.length + body.length }]);
    assert.equal(api.hideUrlPassword(source), head + '(hidden)' + tail);
  }
  const part = '[x](https://h?%74oken=' + body;
  for (const text of [part + '\n', '`' + part + '`', '[docs](/guide) `' + part + '`',
    '<!-- ' + part + ' -->', '{"ok":1} ' + part + ')', '[r]: https://h?%74oken=' + body,
    'https://h#%74oken=' + body, 'https://h?%74oken=' + body + '|https://docs.example/guide'])
    unchanged(parent, api, text);
  return 12;
}

// Fixed owners come from the fixture, before either helper sees the
// argument. Check every repeated occurrence and systemd's visible count.
export function shellFields([, parent, api], body) {
  const head = 'https://h?%74oken=';
  const url = head + body, masked = head + '(hidden)';
  const literal = (source, shown) => {
    const before = trace(source, source);
    const after = trace(source, shown);
    const owners = [[head.length, url.length]];
    protection({ source, owners, neighbours: [[0, head.length]], separators: [] }, before.hidden, after);
    assert.equal(shown, masked);
  };
  assert.equal(parent.urlCredentials(url), url);
  literal(url, api.urlCredentials(url));
  assert.deepEqual(parent.hideValueSecrets(url), { text: url, hidden: 0 });
  const value = api.hideValueSecrets(url);
  literal(url, value.text);
  assert.equal(value.hidden, 1);
  for (const [prefix, suffix] of [
    ['curl ', ''], ['curl --url ', ''],
    ['curl "', '"'], ["curl '", "'"],
  ]) {
    const source = prefix + url + suffix;
    const owners = [[prefix.length + head.length, prefix.length + url.length]];
    const before = parent.hideShellSecrets(source);
    assert.deepEqual(before, { text: source, hidden: 0 });
    const after = api.hideShellSecrets(source);
    protection({ source, owners, neighbours: [], separators: [] }, [], trace(source, after.text));
    assert.deepEqual(after, { text: prefix + masked + suffix, hidden: 1 });
  }
  const twice = 'curl ' + url + ' ' + url;
  assert.deepEqual(api.hideShellSecrets(twice), { text: 'curl ' + masked + ' ' + masked, hidden: 2 });
  const unit = '[Unit]\nDocumentation=' + url + '\n[Service]\nExecStart=curl ' + url + '\nEnvironment=DB=' + url + '\nOptions=' + url;
  for (const [reader, expected] of [[parent, url], [api, masked]]) {
    const { doc: { blocks }, notices } = reader.fromSystemd(unit);
    const link = blocks[1].rows[0][1][0];
    assert.equal(link.href, url);
    assert.equal(link.children[0].value, url);
    assert.equal(blocks[3].rows[0][1][0].value, url);
    assert.equal(blocks[5].value, 'ExecStart=curl ' + expected);
    assert.equal(blocks[7].rows[0][1][0].value, url);
    assert.deepEqual(notices.map(n => [n.code, n.fix.split(' ')[0]]),
      reader === parent ? [] : [['systemd_values_hidden', '1']]);
  }
  return 12;
}

export function shellControls([, parent, api]) {
  const head = 'https://h?%74oken=';
  const url = head + 'xyz', masked = head + '(hidden)';
  for (const [source, text, hidden] of [
    ['curl ' + head + 'x"y"z', 'curl ' + masked + '"(hidden)"(hidden)', 1],
    ['curl --token ' + url, 'curl --token (hidden)', 1],
    ['curl --header "Authorization: Basic abc" ' + url, 'curl --header Authorization: Basic (hidden) ' + masked, 2],
  ]) assert.deepEqual(api.hideShellSecrets(source), { text, hidden });
  for (const source of [
    'echo hi&# see https://h?sig=x here', 'true&&sh -c https://h?sig=x', 'env -iS https://h?sig=x',
    ...['sh', 'bash', 'env', 'xargs', 'sudo', 'exec', 'echo', 'printf', 'curlx', '-curl'].map(cmd => cmd + ' ' + url),
    ...[...'&;|#\x60$()<>{}\n'].map(c => 'curl a' + c + 'b ' + url),
  ]) assert.deepEqual(api.hideShellSecrets(source), parent.hideShellSecrets(source));
  for (const key of ['ExecStart', 'ExecStartPre', 'ExecStartPost', 'ExecReload', 'ExecStop', 'ExecStopPost']) {
    const line = key + '=-@:+!/usr/bin/curl ' + url;
    const result = api.fromSystemd('[Service]\n' + line);
    assert.ok(result.doc.blocks.some(b => b.value === line.replace(url, masked)));
  }
  for (const name of ['curl', 'wget', 'http', 'git']) {
    const prefix = 'VAR=value ' + name + ' ';
    assert.deepEqual(api.hideShellSecrets(prefix + url), { text: prefix + masked, hidden: 1 });
  }
  // Physical lines are checked before systemd strips whitespace. CR is
  // allowed only as the first half of an actual CRLF terminator.
  const target = 'https://h?sig=x';
  for (const line of [
    'ExecStart=\rcurl https://h?sig=x',
    'ExecStart=curl https://h?sig=x\r\r\n',
    'ExecStart=\u2028curl https://h?sig=x',
    'ExecStart=\u00a0curl https://h?sig=x',
    'ExecStart=curl https://h?sig=x\r',
  ]) {
    const source = '[Service]\n' + line;
    assert.deepEqual(api.fromSystemd(source), parent.fromSystemd(source));
  }
  for (const eol of ['', '\n', '\r\n']) {
    const source = '[Service]\r\nExecStart=\tcurl\t' + target + eol;
    const result = api.fromSystemd(source);
    assert.ok(result.doc.blocks.some(b => b.value === 'ExecStart=curl\thttps://h?sig=(hidden)'));
  }
  // Exercise every disallowed UTF-16 unit, including surrogate halves,
  // in an unrelated argument so URL parsing cannot hide a missing gate.
  for (let i = 0; i <= 0xffff; i++) {
    if (i === 9 || (i >= 32 && i <= 126)) continue;
    const command = 'curl --data a' + String.fromCharCode(i) + 'b ' + target;
    assert.deepEqual(api.hideShellSecrets(command), { text: command, hidden: 0 });
  }
  const ambiguous = "sh -c 'curl https://h?sig=x --token \"abc\\'";
  const service = '[Service]\nExecStart=' + ambiguous;
  const previous = parent.fromSystemd(service);
  assert.ok(previous.doc.blocks.some(block => block.value?.includes('--token (hidden)')));
  assert.deepEqual(api.fromSystemd(service), previous);
  for (const source of [
    "sh -c DB=https://h?sig=x' curl -u u:p'", 'sh -c DB=https://h?sig=x" curl -u u:p"',
  ]) {
    const expected = parent.hideShellSecrets(source);
    assert.equal(expected.hidden, 1);
    assert.deepEqual(api.hideShellSecrets(source), expected);
  }
  shellBoundary([null, parent, api], 'x');
  for (const line of ['curl --url=' + url, 'DB=' + url, 'sh -c "curl ' + url + ' ' + url + '"',
    'env -S "curl ' + url + ' ' + url + '"', 'sh -c "curl https://u:p@h ' + url + '"',
    'sh -c "curl https://u:p@h?%74oken=xyz"', 'sh -c ' + url, 'env -S ' + url,
    'curl ' + url + ' "unterminated', 'curl ' + url + ' "trailing\\']) {
    assert.deepEqual(api.hideShellSecrets(line), parent.hideShellSecrets(line));
  }
  for (const text of ['u:p@h;v:q@j', 'u:p@h|v:q@j', 'Server=h;Password=abc;',
    'curl ' + url + '|https://public/x', 'curl "' + url, 'curl --proxy u:p@h']) {
    for (const key of ['urlCredentials', 'hideShellSecrets', 'hideValueSecrets'])
      assert.deepEqual(api[key](text), parent[key](text));
  }
  for (const text of ['https://h?next='.repeat(33) + 'x', 'x'.repeat(2_000_001)]) {
    for (const key of ['urlCredentials', 'hideShellSecrets', 'hideValueSecrets'])
      assert.throws(() => api[key](key === 'hideShellSecrets' ? 'curl ' + text : text), { name: 'MaskingRefused', code: 'masking_limit', message: 'URL masking could not finish' });
  }
  // Only the optional URL pass is bounded here. Compare whole imports,
  // including the old credential masks and notice counts, with pre-#3687.
  const large = 'x'.repeat(2_000_001);
  for (const setting of [
    'ExecSearchPath=echo --token abc ' + large,
    'Environment=MSG=https://u:p@h/' + large,
    'Documentation=https://u:p@h/' + large,
    'WorkingDirectory=https://u:p@h/' + large,
    ...[large, 'https://h?next='.repeat(33) + 'x', 'https://h?next='.repeat(5) + 'x'.repeat(1_900_000)]
      .map(value => 'ExecStart=curl --token abc ' + url + ' ' + value),
  ]) {
    const source = '[Service]\n' + setting;
    const expected = parent.fromSystemd(source);
    assert.ok(expected.doc && expected.notices.length === 1);
    assert.deepEqual(api.fromSystemd(source), expected);
  }
  const measure = n => {
    const command = ('curl ' + url + ' ').repeat(n);
    const expected = ('curl ' + masked + ' ').repeat(n);
    return threadMicros(() => {
      for (let i = 0; i < 4; i++) assert.equal(api.hideShellSecrets(command).text, expected);
    });
  };
  measure(256);
  const ratio = growthRatio(measure, 256, 1024);
  assert.ok(ratio > 0 && ratio <= 6);
}

// Planted owners are empty for scripts, comments, heredocs and free text.
// Compare counts separately so losing a previously hidden word fails too.
export function shellBoundary([, parent, api], body) {
  const url = 'https://h?sig=' + body;
  let reached = 0;
  for (const source of [
    '"cu\\rl" ' + url, 'curl "https://h?si\\g=' + body + '"',
    'curl \r ' + url, 'curl \u2028 ' + url, 'curl \u00a0 ' + url, 'curl \u007f ' + url,
    'echo hi&# see ' + url + ' here', 'true&&sh -c ' + url, 'env -iS ' + url,
    "sh -c 'echo hi;# see " + url + " here'",
    "echo sh -c 'see " + url + " here'",
    "sh -c 'echo hi' -c 'see " + url + " here'",
    "env -S 'echo " + url + "'",
    'cat <<EOF\n' + url + '\nEOF', 'echo hi # see ' + url + ' here',
    'curl --token xyz # ' + url, 'sh -c "curl -u u:p ' + url + '"',
  ]) {
    const before = parent.hideShellSecrets(source);
    const after = api.hideShellSecrets(source);
    requireInvariant(after.text === before.text, before.hidden && !after.hidden ? 'I1' : 'I2');
    assert.equal(after.hidden, before.hidden);
    reached++;
  }
  for (const line of [
    'ExecStart=curl \\\n  ' + url, 'ExecStart=curl \\\r\n  ' + url,
    'ExecStart=curl \\\n# note\n  ' + url, 'ExecStart=curl ' + url + '\\',
    'ExecStart=\rcurl ' + url, 'ExecStart=curl ' + url + '\r\r\n',
    'ExecStart=\u2028curl ' + url, 'ExecStart=\u00a0curl ' + url,
    'ExecStart=curl ' + url + '\r', '\ufeffExecStart=curl ' + url,
    'ExecSearchPath=/bin ' + url, 'ExecSearchPath=curl ' + url, 'Environment="MSG=see ' + url + ' here"', 'Description=' + url]) {
    const source = '[Service]\n' + line;
    const before = parent.fromSystemd(source);
    assert.ok(before.doc);
    assert.deepEqual(api.fromSystemd(source), before);
    reached++;
  }
  const head = 'curl --url https://h?sig=';
  const source = head + body;
  const before = parent.hideShellSecrets(source);
  assert.deepEqual(before, { text: source, hidden: 0 });
  const after = api.hideShellSecrets(source);
  protection({ source, owners: [[head.length, source.length]], neighbours: [], separators: [] },
    [], trace(source, after.text));
  assert.deepEqual(after, { text: head + '(hidden)', hidden: 1 });
  // A previous mask in the first argument and a separate new one.
  const mixed = 'curl -u u:p ' + url;
  assert.deepEqual(api.hideShellSecrets(mixed), {
    text: 'curl -u u:(hidden) https://h?sig=(hidden)', hidden: 2,
  });
  return reached + 2;
}

// The fixture joins strings around planted owners. Neither the tokenizer
// nor a redacted output supplies these offsets. All values are synthetic.
export function jsonCases([previous, api], draw, readJsonTokens) {
  const word = draw.password.join(''), query = encodeURIComponent(word);
  const escaped = '\\u0078' + word + '\\n\\"\\\\\\ud83e\\udd5d';
  const address = 'https:\\/\\/h?%74oken=';
  let reached = 0;
  for (const [left, body, right] of [
    ['{"to\\u006ben":"', escaped, '","public":"ok"}'],
    [' \t[false,{"password":"', escaped, '"},1.0e-2,null]\n'],
    ['{"a":["https:\\/\\/u\\u003a', word, '\\u0040h/x"],"public":1}'],
    ['{"url":"' + address, query, '&public=x"}'],
    ['["' + address, '\\u0078' + query, '","ok"]'],
    ['"' + address, query, '"'],
  ]) {
    const source = left + body + right;
    const owners = [[left.length, left.length + body.length]];
    const sample = { source, owners, neighbours: [], separators: [] };
    const expected = left + '(hidden)' + right;
    assert.deepEqual(readJsonTokens(source).map(t => t.layers[0][0]), owners);
    const old = previous.urlPasswords(source).map(({ start, end }) => [start, end]);
    const current = api.urlPasswords(source).map(({ start, end }) => [start, end]);
    const shown = api.hideUrlPassword(source);
    protection(sample, old, { hidden: current, shown });
    assert.equal(shown, expected);
    const doc = { blocks: [{ type: 'code', value: source }] };
    const result = api.redactDoc(doc);
    assert.equal(result.doc.blocks[0].value, left + '[redacted secret]' + right);
    assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
    for (const exit of [api => api.urlCredentials(source), api => api.hideValueSecrets(source).text,
      api => postman(api, source, true), api => exampleBody(api, source)]) {
      const prior = trace(source, exit(previous));
      const live = trace(source, exit(api));
      protection(sample, prior.hidden, live);
      assert.equal(live.shown, expected);
    }
    reached++;
  }

  const object = '{"url":"' + address + query + '"}';
  for (const source of [
    object.slice(0, -1), 'prefix ' + object, object + ' suffix', '[' + object + ',]',
    '{"url":"' + address + query + '","\\u0075rl":"ok"}',
    '[' + object + ',{"a":1,"a":2}]', '{"note":"see ' + address + query + '"}',
    '{"secret":[true,3,"public"],"sibling":"ok"}', '{"url":"bad\\q"}',
    JSON.stringify({ nested: object }),
  ]) {
    assert.deepEqual(readJsonTokens(source), []);
    unchanged(previous, api, source);
    assert.equal(postman(api, source, true), postman(previous, source, true));
    assert.equal(exampleBody(api, source), exampleBody(previous, source));
    for (const helper of ['urlCredentials', 'hideShellSecrets', 'hideValueSecrets'])
      assert.deepEqual(api[helper](source), previous[helper](source));
    reached++;
  }
  return reached;
}

function exampleBody(api, body) {
  const item = [{ request: 'h', response: [{ body }] }];
  return api.fromPostman(JSON.stringify({ info: { name: 'Synthetic' }, item })).doc.blocks[3].value;
}

export function jsonControls(previous, api, readJsonTokens) {
  const input = '{"token":"xyz","ok":1}';
  assert.throws(() => jsonCases([api, { ...api, hideUrlPassword: s => s }], { password: ['x'] }, readJsonTokens));
  assert.throws(() => jsonCases([api, api], { password: ['x'] }, source =>
    [{ layers: [[[0, source.length]]] }]));
  assert.equal(api.hideUrlPassword(input), '{"token":"(hidden)","ok":1}');
  assert.equal(api.hideUrlPassword('{"tokenFile":"x","sig":"y"}'), '{"tokenFile":"x","sig":"(hidden)"}');
  assert.equal(api.hideUrlPassword('{"token":"x","a":{"token":"x"}}'), '{"token":"(hidden)","a":{"token":"(hidden)"}}');
  const url = '"https://h?%74oken=x"';
  assert.equal(api.hideUrlPassword('['.repeat(32) + url + ']'.repeat(32)),
    '['.repeat(32) + '"https://h?%74oken=(hidden)"' + ']'.repeat(32));
  // Optional JSON limits must not lose an import or retain partial grants.
  const large = '{"a":"' + 'y'.repeat(2_000_000) + '"}';
  const deep = '{"a":'.repeat(33) + '1' + '}'.repeat(33);
  const work = '[' + url + ',"' + 'https://h?next='.repeat(5) + 'x'.repeat(1_900_000) + '"]';
  for (const source of [large, deep, work, '['.repeat(33) + url + ']'.repeat(33)]) {
    assert.deepEqual(readJsonTokens(source), []);
    const item = [{ request: 'h', response: [{ body: source }] }];
    const collection = JSON.stringify({ info: {}, item });
    const expected = previous.fromPostman(collection);
    assert.ok(expected.doc);
    assert.deepEqual(api.fromPostman(collection), expected);
  }
  unchanged(previous, api, deep);
  // The same large text still exceeds the shared redactor's global cap.
  const doc = { blocks: [{ type: 'code', value: large }] };
  for (const reader of [previous, api]) {
    assert.throws(() => reader.redactDoc(doc), { code: 'bad_argument', message: 'URL masking could not finish' });
    assert.throws(() => reader.handler({ doc }, {}), e => e.code === -32602 && e.data.code === 'bad_argument');
  }
  // No grants survive a duplicate decoded name or an unpaired surrogate
  // elsewhere in the document, even after a provisional positive.
  for (const suffix of ['"a":1,"\\u0061":2', '"bad":"\\ud800"', '"bad":"\\udc00"']) {
    const text = '{"url":"https://h?%74oken=x",' + suffix + '}';
    assert.deepEqual(readJsonTokens(text), []);
    assert.equal(api.hideUrlPassword(text), text);
  }
  const twin = '"https:\\/\\/u:\\ud83e\\udd5d\\u0040h?%74oken=\\u0078"';
  const masked = '"https:\\/\\/u:(hidden)\\u0040h?%74oken=(hidden)"';
  assert.equal(api.hideUrlPassword('[' + twin + ',' + twin + ']'), '[' + masked + ',' + masked + ']');
  assert.equal(exampleBody(api, twin), masked);
  for (let width = 1; width < 8; width++) {
    const left = '{"pad":"', right = '","url":"https://';
    const start = left + 'x'.repeat(4096 - width - left.length - right.length) + right;
    const source = start + 'u:p@h?%74oken=abc"}';
    assert.equal(exampleBody(api, source), start + '(hidden)'.slice(0, width) + '\n...');
  }
  const prefix = '{"url":"https://h?%74oken=';
  const saved = prefix + 'x'.repeat(4100) + '","ok":"OMITTED"}';
  assert.equal(exampleBody(api, saved), prefix + '(hidden)\n...');
  const measure = n => {
    const source = '[' + (input + ',').repeat(n) + '0]';
    const expected = '[' + '{"token":"(hidden)","ok":1},'.repeat(n) + '0]';
    return threadMicros(() => {
      for (let i = 0; i < 4; i++) assert.equal(api.hideUrlPassword(source), expected);
    });
  };
  measure(256);
  const ratio = growthRatio(measure, 256, 1024);
  assert.ok(ratio > 0 && ratio <= 6);
}
