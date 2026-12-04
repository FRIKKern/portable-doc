// Throwaway: proves a red shard turns the job named check red. Reverted by the next commit.
import { test } from 'node:test';
test('red on purpose', () => {
  throw new Error('a deliberately red shard (Fix: revert this commit)');
});
