import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { waitForAppState } from './wait-for-app-state.mjs';

// The page boundary executes the real supplied predicate, including its argument.
const page = { evaluate: (predicate, argument) => predicate(argument) };

test('awaits false-to-true state without overlapping asynchronous probes', { timeout: 1000 }, async () => {
  let attempts = 0;
  let active = 0;
  let peakActive = 0;
  const result = await waitForAppState(page, async expected => {
    active += 1;
    peakActive = Math.max(peakActive, active);
    await delay(5);
    active -= 1;
    return ++attempts === expected;
  }, 3, { timeout: 200, polling: 1, label: 'route ready' });
  assert.equal(result, true);
  assert.equal(attempts, 3);
  assert.equal(peakActive, 1);
});

test('rejects never-true state at a labeled deadline', { timeout: 1000 }, async () => {
  await assert.rejects(waitForAppState(page, async () => false, undefined,
    { timeout: 25, polling: 2, label: 'provider ready' }), /provider ready.*25ms/);
});

test('propagates the original asynchronous predicate error', { timeout: 1000 }, async () => {
  const failure = new Error('probe failed');
  await assert.rejects(waitForAppState(page, async () => { throw failure; }, undefined,
    { timeout: 100, label: 'provider ready' }), error => error === failure);
});

test('bounds a pending probe and does not start another probe', { timeout: 1000 }, async () => {
  let attempts = 0;
  await assert.rejects(waitForAppState(page, () => {
    attempts += 1;
    return new Promise(() => {});
  }, undefined, { timeout: 25, polling: 1, label: 'pending IPC' }), /pending IPC.*25ms/);
  assert.equal(attempts, 1);
});
