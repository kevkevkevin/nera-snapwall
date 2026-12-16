import test from 'node:test';
import assert from 'node:assert/strict';
import { createWallState } from '../src/wall-state.js';

const photos = (...ids) => ids.map(id => ({ id, url: `/photo/${id}` }));
const ids = rows => rows.map(photo => photo.id);

test('wall opens on the latest large photo with a bounded overlapping history', () => {
  const state = createWallState(); state.reconcile(photos('f', 'e', 'd', 'c', 'b', 'a'), 0);
  assert.equal(state.mode, 'stack');
  assert.deepEqual(ids(state.history), ['f', 'e', 'd', 'c']);
  assert.equal(state.pendingCount, 0);
});

test('burst submissions land oldest to newest and finish with the latest on top', () => {
  const state = createWallState(); state.reconcile(photos('c', 'b', 'a'), 0);
  state.reconcile(photos('f', 'e', 'd', 'c', 'b', 'a'), 0);
  assert.equal(state.pendingCount, 3);
  assert.equal(state.takeNext().id, 'd');
  assert.equal(state.takeNext().id, 'e');
  assert.equal(state.takeNext().id, 'f');
  assert.deepEqual(ids(state.history), ['f', 'e', 'd', 'c']);
  assert.equal(state.takeNext(), null);
});

test('polling with renewed image URLs keeps the stack order and does not repeat arrivals', () => {
  const state = createWallState(); state.reconcile(photos('b', 'a'), 0);
  state.reconcile(photos('c', 'b', 'a'), 0); state.takeNext();
  state.reconcile(photos('c', 'b', 'a').map(photo => ({ ...photo, url: `${photo.url}?renewed` })), 0);
  assert.deepEqual(ids(state.history), ['c', 'b', 'a']);
  assert.equal(state.history[0].url, '/photo/c?renewed');
  assert.equal(state.pendingCount, 0);
});

test('play works below ten photos and pause immediately selects the latest snapped photo', () => {
  const state = createWallState(); state.reconcile(photos('a'), 0);
  state.setMode('carousel');
  assert.equal(state.mode, 'carousel');
  state.reconcile(photos('c', 'b', 'a'), 0);
  assert.equal(state.pendingCount, 0);
  assert.equal(state.takeNext(), null);
  state.setMode('stack');
  assert.equal(state.mode, 'stack');
  assert.deepEqual(ids(state.history), ['c', 'b', 'a']);
});

test('switching views discards an old arrival queue while preserving every carousel photo', () => {
  const state = createWallState(); state.reconcile(photos('a'), 0);
  state.reconcile(photos('d', 'c', 'b', 'a'), 0); state.takeNext();
  state.setMode('carousel');
  assert.equal(state.pendingCount, 0);
  assert.deepEqual(ids(state.photos), ['d', 'c', 'b', 'a']);
  state.setMode('stack');
  assert.equal(state.history[0].id, 'd');
});

test('deleted images leave stack and queue; reset clears history and recognizes fresh arrivals', () => {
  const state = createWallState(); state.reconcile(photos('b', 'a'), 0);
  state.reconcile(photos('d', 'c', 'b', 'a'), 0); state.takeNext();
  state.reconcile(photos('d', 'b', 'a'), 0);
  assert.ok(!ids(state.history).includes('c'));
  assert.equal(state.takeNext().id, 'd');
  assert.deepEqual(state.reconcile([], 1), { reset: true });
  assert.equal(state.history.length, 0); assert.equal(state.pendingCount, 0);
  state.reconcile(photos('new'), 1);
  assert.equal(state.takeNext().id, 'new');
});
