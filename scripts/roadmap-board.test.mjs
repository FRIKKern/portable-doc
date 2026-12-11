// The roadmap takes each milestone's status from the milestone's own issue, never from whichever of its steps the
// board lists last. Synthetic issues only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOAL, milestoneRows, row } from './lib/board.mjs';

let n = 0;
const issue = (title, { parent = GOAL.issue, state = 'open', label } = {}) => ({
  title,
  parent,
  state,
  state_reason: state === 'closed' ? 'completed' : null,
  labels: label ? [{ name: `status:${label}` }] : [],
  closed_at: state === 'closed' ? '2026-12-01T00:00:00Z' : null,
  html_url: `https://example.com/issues/${++n}`,
});

test('only the goal\'s direct R-numbered sub-issue is the milestone; its steps and follow-ups share the id but are not', () => {
  assert.equal(row(issue('R3 No surprise breaks: every app pins a version')).milestone, true);
  assert.equal(row(issue('R3.2 Prepare the release workflow', { parent: 24892 })).milestone, false);
  assert.equal(row(issue('R4 follow-up: duplicate JSON keys', { parent: 24893 })).milestone, false);
  assert.equal(row(issue('R5: split Canvas table child nodes', { parent: 24895 })).milestone, false);
  assert.equal(row(issue('R3.1 a step hung straight under the goal')).milestone, false);
  assert.equal(row(issue('M8 Publish + pin')).id, 'other');
  assert.equal(row(issue('R3.2 a step', { parent: 24892 })).id, 'R3');
});

test('an open milestone whose last-listed step is done stays open; a done milestone with an open follow-up stays done', () => {
  const board = [
    issue('R2 Safe editing: proven in all apps', { state: 'closed' }),
    issue('R3 No surprise breaks: every app pins a version', { label: 'in_progress' }),
    issue('R7 Public: docs site and playground'),
    issue('R2.3 follow-up: truth test reads attributes', { parent: 24891 }),
    issue('R3.1 Ship the complete editor tarball', { parent: 24892, state: 'closed' }),
    issue('R3.2 Prepare the release workflow', { parent: 24892, state: 'closed' }),
    issue('R7.1 one docs-site page per block type', { parent: 24896, state: 'closed' }),
  ].map(row);
  const byId = milestoneRows(board);
  assert.deepEqual(Object.fromEntries(Object.entries(byId).map(([id, t]) => [id, t.status])), { R2: 'done', R3: 'in_progress', R7: 'open' });
});

test('two milestone issues for one id are refused by name, not picked between', () => {
  const board = [issue('R4 AI-proof docs: one'), issue('R4 AI-proof docs: two')].map(row);
  assert.throws(() => milestoneRows(board), /two milestone issues for R4: https:\/\/example\.com\/issues\/\d+ and https:\/\/example\.com\/issues\/\d+/);
});
