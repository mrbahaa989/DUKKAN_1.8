import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { checkDatabase } = require('../src/domain/health-check.cjs');

test('database readiness succeeds only after PostgreSQL answers', async () => {
  let sql = '';
  const result = await checkDatabase({ query: async (value) => { sql = value; return { rows: [{ '?column?': 1 }] }; } });
  assert.equal(sql, 'select 1');
  assert.deepEqual(result, { ready: true, dependency: 'postgres' });
});

test('database readiness fails closed when PostgreSQL is unavailable', async () => {
  const result = await checkDatabase({ query: async () => { throw new Error('connection refused'); } });
  assert.deepEqual(result, { ready: false, dependency: 'postgres' });
});

test('database readiness fails closed when no pool is configured', async () => {
  assert.deepEqual(await checkDatabase(undefined), { ready: false, dependency: 'postgres' });
});
