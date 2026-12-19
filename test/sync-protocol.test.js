import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptSyncBatch, pullSyncEvents } from '../src/sync-protocol.js';

const deviceId = 'device_00000001';
const event = (overrides = {}) => ({
  id: '550e8400-e29b-41d4-a716-446655440000', deviceId, sequence: 1,
  entity: 'sale', operation: 'create', entityId: 'sale-local-1',
  payload: { total: 125, currency: 'EGP' }, createdAt: '2026-12-15T10:00:00.000Z', ...overrides,
});

test('sync protocol accepts a validated event and deduplicates retries', () => {
  const data = {};
  const first = acceptSyncBatch(data, deviceId, [event()]);
  assert.equal(first.status, 200);
  assert.equal(first.accepted[0].duplicate, false);
  assert.equal(data.syncEvents.length, 1);
  const retry = acceptSyncBatch(data, deviceId, [event()]);
  assert.equal(retry.status, 200);
  assert.equal(retry.accepted[0].duplicate, true);
  assert.equal(data.syncEvents.length, 1);
});

test('sync protocol rejects invalid events and duplicate sequences atomically', () => {
  const data = {};
  assert.equal(acceptSyncBatch(data, deviceId, [event({ sequence: 0 })]).status, 400);
  assert.equal(data.syncEvents.length, 0);
  assert.equal(acceptSyncBatch(data, deviceId, [event(), event({ id: '550e8400-e29b-41d4-a716-446655440001' })]).status, 409);
  assert.equal(data.syncEvents.length, 0);
});

test('sync pull uses monotonic cursors and validates limits', () => {
  const data = {};
  acceptSyncBatch(data, deviceId, [event()]);
  const page = pullSyncEvents(data, '0', '50');
  assert.equal(page.status, 200);
  assert.equal(page.events.length, 1);
  assert.equal(page.nextCursor, 1);
  assert.equal(pullSyncEvents(data, '-1', '50').status, 400);
});
