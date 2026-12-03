import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { byDomain, domainOf } from './links-domains.js';

// A fetch that counts what it is asked and answers 404 for any address ending in /gone, 200 for the rest.
function stubbed() {
  const asked = [];
  const fetch = async (url) => (asked.push(String(url)), new Response(null, { status: /\/gone$/.test(url) ? 404 : 200 }));
  return { asked, fetch };
}

async function call(args, fetch, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false, fetch };
  r.status = await main(args, io);
  return r;
}

const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

// docs.example.com: 5 links to 3 addresses (/a, /gone, /c; a #fragment and the host's case fold away) in 2 docs.
const A = { blocks: [linked('https://docs.example.com/a'), linked('https://docs.example.com/a#part'), linked('https://docs.example.com/gone'), linked('https://www.example.org/'), linked('./b.json')] };
const B = { blocks: [linked('https://Docs.Example.com/c'), linked('https://docs.example.com/a'), linked('http://example.org/x'), linked('mailto:team@example.com')] };

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-by-domain-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(A));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(B));
  return dir;
}

test('links --by-domain counts links, addresses and docs per host, most links first, and asks nothing', async () => {
  const dir = folder();
  const web = stubbed();
  const text = await call(['links', '--by-domain', dir], web.fetch);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, ['docs.example.com  5 links, 3 addresses, 2 docs\n', 'example.org  1 link, 1 address, 1 doc\n', 'www.example.org  1 link, 1 address, 1 doc\n'].join(''));

  const folded = await call(['links', '--by-domain', '--fold-www', dir], web.fetch);
  assert.equal(folded.stdout, 'docs.example.com  5 links, 3 addresses, 2 docs\nexample.org  2 links, 2 addresses, 2 docs\n');

  const json = await call(['links', '--by-domain', '--fold-www', '--json', dir], web.fetch);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { domain: 'docs.example.com', links: 5, addresses: 3, docs: 2 },
    { domain: 'example.org', links: 2, addresses: 2, docs: 2 },
  ]);

  const top = await call(['links', '--by-domain', '--top', '1', dir], web.fetch);
  assert.equal(top.stdout, 'docs.example.com  5 links, 3 addresses, 2 docs\n');
  assert.deepEqual(web.asked, []);
  fs.rmSync(dir, { recursive: true });
});

test('links --check --external --by-domain adds each domain dead addresses', async () => {
  const dir = folder();
  const web = stubbed();
  const text = await call(['links', '--check', '--external', '--by-domain', '--fold-www', dir], web.fetch);
  assert.equal(text.status, 1, text.stderr);
  assert.match(text.stdout, /: dead https:\/\/docs\.example\.com\/gone at \/blocks\/2 \(404\)\n/);
  assert.ok(text.stdout.endsWith('docs.example.com  5 links, 3 addresses, 2 docs, 1 dead\nexample.org  2 links, 2 addresses, 2 docs, 0 dead\n'), text.stdout);
  assert.ok(web.asked.length > 0);

  const json = await call(['links', '--check', '--external', '--by-domain', '--json', dir], stubbed().fetch);
  assert.equal(json.status, 1, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).domains, [
    { domain: 'docs.example.com', links: 5, addresses: 3, docs: 2, dead: 1 },
    { domain: 'example.org', links: 1, addresses: 1, docs: 1, dead: 0 },
    { domain: 'www.example.org', links: 1, addresses: 1, docs: 1, dead: 0 },
  ]);
  fs.rmSync(dir, { recursive: true });
});

test('links --by-domain: no web links, and the flags it does not go with', async () => {
  const none = await call(['links', '--by-domain'], undefined, JSON.stringify({ blocks: [linked('./b.json')] }));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, 'no web links\n');
  for (const [args, said] of [
    [['--by-domain', '--check'], /--by-domain with --check needs --external/],
    [['--by-domain', '--by-address'], /--by-domain and --by-address cannot be used together/],
    [['--by-domain', '--csv'], /--by-domain and --csv cannot be used together/],
    [['--fold-www'], /--fold-www works only with --by-domain/],
    [['--top', '2'], /--top works only with --by-domain/],
    [['--by-domain', '--top', '0'], /--top takes a whole number from 1/],
  ]) {
    const r = await call(['links', ...args, 'a.json']);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, said);
  }
});

test('domainOf folds case and, when asked, a leading www.; byDomain skips links that are not on the web', () => {
  assert.equal(domainOf('https://WWW.Example.org/a'), 'www.example.org');
  assert.equal(domainOf('https://WWW.Example.org/a', true), 'example.org');
  assert.deepEqual(byDomain([{ file: 'a', href: 'mailto:x@example.com' }, { file: 'a', href: '/img.png' }]), []);
});
