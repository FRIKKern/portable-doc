import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readResource } from './resources.js';

const refused = (uri, check) => assert.throws(() => readResource(uri), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(JSON.stringify(uri)) && check(e.message));

test('a mistyped name under a known prefix names the closest resource', () => {
  for (const [uri, near] of [
    ['portable-doc://blocks/callot', 'portable-doc://blocks/callout'],
    ['portable-doc://codes/duplicate_block_ib', 'portable-doc://codes/duplicate_block_id'],
    ['portable-doc://templates/meting', 'portable-doc://templates/meeting'],
  ]) refused(uri, (m) => m.endsWith(`Did you mean ${near}?`));
});

test('an unknown prefix is matched against the resource forms', () => {
  refused('portable-doc://block/callout', (m) => m.endsWith('Did you mean portable-doc://blocks/callout?'));
  refused('portable-doc://schemas', (m) => m.endsWith('Did you mean portable-doc://schema?'));
});

test('with nothing close the message lists the forms and suggests nothing', () => {
  for (const uri of ['portable-doc://zzz', 'portable-doc://blocks/', 'portable-doc://templates/toString']) {
    refused(uri, (m) => !m.includes('Did you mean') && m.endsWith('portable-doc://blocks/<type>'));
  }
});
