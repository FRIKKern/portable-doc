// explain names a card's or callout's slot as the block does ("body, block 2"), not by the schema's
// field "slots" › field "body", so a person finds the part of the rendered card or callout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain } from './explain.js';

const para = { type: 'paragraph', content: [{ type: 'text', value: 'Mind the tide.' }] };
const callout = { type: 'callout', tone: 'info', slots: { body: [para, { type: 'bannr' }] } };
const card = { type: 'card', title: 'Fuel', slots: { action: [{ type: 'action', href: 'https://example.com/fuel', label: 'Open' }], body: [{ type: 'callout', slots: { body: [para] } }] } };
const doc = { blocks: [card, para, para, callout, { type: 'list', slots: { body: [para] } }] };
const told = (path, given = doc) => explain([{ code: 'unknown_block_type', path }], given)[0];

test('a callout body path names the slot: body, block 2', () => {
  const { where, text } = told('/blocks/3/slots/body/1/type');
  assert.equal(where, 'block 4 (callout) › body, block 2 (bannr) › field "type"');
  assert.ok(text.startsWith('block 4 (callout) › body, block 2 (bannr) › field "type": '), text);
});

test('a card action slot path names the slot: action, block 1', () => {
  assert.equal(told('/blocks/0/slots/action/0').where, 'block 1 (card) › action, block 1 (action)');
});

test('a slot inside a slot names both, and a path ending at the slot names it alone', () => {
  assert.equal(told('/blocks/0/slots/body/0/slots/body/0').where, 'block 1 (card) › body, block 1 (callout) › body, block 1 (paragraph)');
  assert.equal(told('/blocks/3/slots/body').where, 'block 4 (callout) › body');
});

test('without a doc a slot path still names the slot', () => {
  assert.equal(explain([{ code: 'unknown_block_type', path: '/blocks/3/slots/body/1/type' }])[0].where, 'block 4 › body, block 2 › field "type"');
});

test('a field outside slots, slots alone, and slots on another block type read as before', () => {
  assert.equal(told('/blocks/0/title').where, 'block 1 (card) › field "title"');
  assert.equal(told('/blocks/3/slots').where, 'block 4 (callout) › field "slots"');
  assert.equal(told('/blocks/4/slots/body/0').where, 'block 5 (list) › field "slots" › field "body" › block 1 (paragraph)');
});
