import assert from 'node:assert/strict';
import test from 'node:test';
import { browserSuiteCpuSets } from './cpu-affinity.mjs';

test('separates Convex and the browser on a four-core runner', () => {
  assert.deepEqual(
    browserSuiteCpuSets('0-3', cpu => String(cpu)),
    {
      layout: 'DISTINCT',
      backend: '0,1',
      browser: '2,3',
    }
  );
});

test('shares both physical cores between Convex and WebKit on a two-core runner', () => {
  const siblings = { 1: '1,5', 2: '2,6', 5: '1,5', 6: '2,6' };
  assert.deepEqual(
    browserSuiteCpuSets('1-2,5-6', cpu => siblings[cpu]),
    {
      layout: 'HYBRID',
      backend: '1,2,5,6',
      browser: '1,2,5,6',
    }
  );
});

test('only considers CPUs allowed by the container', () => {
  const siblings = { 2: '2,6', 3: '3,7', 4: '4,8', 5: '5,9' };
  assert.deepEqual(
    browserSuiteCpuSets('2-5', cpu => siblings[cpu]),
    {
      layout: 'DISTINCT',
      backend: '2,3',
      browser: '4,5',
    }
  );
});

test('leaves constrained or unknown topology on shared scheduling', () => {
  assert.equal(
    browserSuiteCpuSets('0-2', cpu => String(cpu)),
    null
  );
  assert.equal(
    browserSuiteCpuSets('0-3', () => '0-3'),
    null
  );
  assert.equal(
    browserSuiteCpuSets('0-3', () => undefined),
    null
  );
});
