// SPDX-License-Identifier: Apache-2.0
// fromPyRequirements shows a password in an address hidden in its doc and its notices, and what it hid itself stays
// hidden: the masking reads the finished doc only (masked-doc.js). A file with no password in an address reads as it
// did. URL masking that cannot finish is a usage failure, never a throw (decision 0022). Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPyRequirements } from './pyrequirements-import.js';
import { hideUrlPassword } from './url-secret.js';

// Each place an address can be written, with § where it goes.
const PLACES = [
  'pkg @ §', '§', '-e §', '--editable §', 'pkg==1 # see § there', 'pkg @ § # note', '# §\npkg==1', '# Head\n# see § there\npkg==1', '# only § words', 'pkg==1\n    # via §', 'pkg==1\n    # via\n    #   other\n    #   -r §',
  '-r §', '--requirement=§', '-c §', '--constraint §', 'pkg==1 ; extra == "§"', 'pkg[a,§]==1',
];
const at = (place, address) => fromPyRequirements(place.replaceAll('§', () => address), undefined, { title: 'requirements.txt' });
const HALVES = ['Synth9pwQ', 'Zeta7kvRm'];
const [A, B] = HALVES;

test('a password in an address is hidden in every place, with the signs such an address can hold', () => {
  const addresses = [`https://ghp_${A}${B}@h.example.test/x`, `https://a.example.test/x|https://bob:${A}${B}@h.example.test/x`, `git+https://bob:${A}${B}@h.example.test/x.git@v1#egg=x`, `https://bob:${A}${'a'.repeat(300)}${B}@h.example.test/x`];
  for (const sign of ['', '/', '?', '#', '%', '@', '//', ':', '{', '}', '$', '&', ';', '+', '=']) {
    for (const host of ['h.example.test/x', 'h.example.test:8443/x', '[::1]:8080/x']) addresses.push(`https://bob:${A}${sign}${B}@${host}`);
    if (!/[&;#]/.test(sign)) addresses.push(`https://h.example.test/x?token=${A}${sign}${B}&b=2`, `https://h.example.test/x?a=1&sig=${A}${sign}${B}`);
  }
  let tried = 0;
  for (const place of PLACES) {
    assert.ok(JSON.stringify(at(place, 'https://reach.example.test/x')).includes('reach.example.test'), `not reached: ${place}`);
    for (const address of addresses) {
      // What the shared masking does not find in the address alone is not this test's.
      if (HALVES.some((half) => hideUrlPassword(address).includes(half))) continue;
      tried++;
      const result = at(place, address);
      assert.ok(validate(result.doc).ok, `${place}\n${address}`);
      for (const half of HALVES) assert.ok(!JSON.stringify(result).includes(half), `${place}\n${address}`);
    }
  }
  assert.ok(tried > 40 * PLACES.length, `${tried} tried`);
});

test('a comment, a file name and the words around an address are hidden alike', () => {
  const [address, shown] = [`https://bob:${A}@h.example.test/x?token=${B}`, 'https://bob:(hidden)@h.example.test/x?token=(hidden)'];
  const row = (place) => at(place, address).doc.blocks[1].rows[0];
  assert.equal(row('pkg==1 # see § there')[5][0].value, `see ${shown} there`);
  assert.equal(row('pkg==1\n    # via §')[4][0].value, shown);
  assert.equal(row('pkg @ §')[1][0].value, 'https://(hidden)@h.example.test/x?token=(hidden)');
  assert.deepEqual(at('-r §', address).doc.blocks.at(-1).items[0].content, [{ type: 'text', value: 'Requirements from ' }, { type: 'code', value: shown }, { type: 'text', value: ' (not read)' }]);
});

test('a name, a host and a list are read from the address without its password', () => {
  const doc = (text) => fromPyRequirements(text).doc;
  for (const sign of ['', '/', '?', '#', '@', ';', ',', '//']) {
    const [host, path] = [`https://bob:${A}${sign}${B}@h.example.test`, `https://bob:${A}${sign}${B}@h.example.test/pkg-1.0.whl`];
    for (const [text, name] of [[host, 'h.example.test'], [`-e git+${host}`, 'h.example.test'], [path, 'pkg'], [`${path}#egg=other`, 'other'], [`pkg @ ${path}`, 'pkg']]) assert.equal(doc(text).blocks[1].rows[0][0][0].value, name, text);
    const [row] = doc(`pkg @ ${path} ; python_version > "3"`).blocks[1].rows;
    assert.deepEqual([row[1][0].value, row[3][0].value], ['https://(hidden)@h.example.test/pkg-1.0.whl', 'python_version > "3"']);
    for (const option of ['-i ', '--index-url=', '--extra-index-url ', '--find-links ']) {
      const said = JSON.stringify(doc(`${option}${host}/simple`));
      assert.ok(said.includes('h.example.test"') && !said.includes('bob') && !HALVES.some((half) => said.includes(half)), said);
    }
    assert.equal(doc(`pkg==1\n    # via ${path}, other`).blocks[1].rows[0][4][0].value, 'https://bob:(hidden)@h.example.test/pkg-1.0.whl, other');
  }
  assert.equal(doc(`https://ghp_${A}${B}1@h.example.test`).blocks[1].rows[0][0][0].value, 'h.example.test');
});

test('what the reader hides stays hidden beside any address', () => {
  const lines = (address) => [
    `pkg @ https://bob:VALUE@h.example.test/x # ${address}`, `-e git+https://bob:VALUE@h.example.test/x.git # ${address}`, '-i https://bob:VALUE@h.example.test/simple', `--extra-index-url https://VALUE@h.example.test/simple # ${address}`,
    '--find-links https://bob:VALUE@h.example.test/x', `https://bob:VALUE@h.example.test/x.whl\n    # via ${address}`, 'pkg==1 --hash=sha256:VALUE', `# ${address}\npkg @ https://VALUE@h.example.test/x`,
  ];
  let files = 0;
  for (const address of ['https://h.example.test/x', 'https://h.example.test/x?token=Tok1', 'https://h.example.test/x?pass=1', 'https://bob:Tok1@h.example.test/x', 'https://${HOST}/x?key=${KEY}', "https://h.example.test/x?token=Tok1'"]) {
    for (const first of lines(address)) {
      for (const second of lines(address)) {
        for (const file of [`${first}\n${second}\n`, `# ${address}\n${first}\n\n${second}`, `pkg==1 # ${address}\n${first}\n${second}`]) {
          files++;
          assert.ok(!JSON.stringify(fromPyRequirements(file)).includes('VALUE'), file);
        }
      }
    }
  }
  assert.ok(files > 1000, `${files} files`);
});

test('common lines with no password are shown as written', () => {
  for (const text of [
    'https://h.example.test:8443/a?b=1&c=2#top', 'http://localhost:3000/@scope', 'http://[::1]:8080/@scope/name', 'git+https://h.example.test/x.git@v1.2#egg=x', 'git+ssh://git@h.example.test/x.git@main', 'https://${HOST}/x?token=${TOKEN_2}',
    'alice@example.com', '@named', './local/pkg', '../other.whl', 'https://h.example.test/x?package=@org/name', 'key=value',
  ]) {
    for (const place of PLACES) assert.ok(!JSON.stringify(at(place, text)).includes('(hidden)'), `${place}\n${text}`);
  }
  assert.ok(!JSON.stringify(at('pkg==1 # see § there', 'https://${USER}:${PASS}@h.example.test/x')).includes('(hidden)'));
});

test('a long address and many addresses are read in linear time', () => {
  for (const text of [`https://bob:${'x'.repeat(1_000_000)}@h.example.test`, 'https://a:b@h/x?token=q '.repeat(40_000), 'https://a:b@h/x?token=q|'.repeat(40_000)]) underBudget(500, () => at('pkg==1 # §', text));
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  assert.deepEqual(at('pkg==1 # §', `https://a:b@h/${'a'.repeat(2_000_001)}`), { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } });
});
