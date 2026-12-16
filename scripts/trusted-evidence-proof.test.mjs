import assert from 'node:assert/strict';
import test from 'node:test';
import { appendEvidence, recoverEvidence } from './trusted-evidence-proof.mjs';

const observation = {
  repositoryId: 123,
  workflowId: 88,
  runId: 456,
  runAttempt: 1,
  source: 'a'.repeat(40),
  policy: 'b'.repeat(40),
  tests: 'c'.repeat(40),
  observedAt: '2026-12-15T12:00:00Z',
  manifestDigest: 'd'.repeat(64),
};

test('trusted writer can retry an interrupted acknowledgement without counting twice', () => {
  const records = appendEvidence([], observation);
  const recovered = recoverEvidence(records, records[0].digest);
  assert.deepEqual(appendEvidence(recovered, observation), records);
});

test('recovery rejects forged, replayed, missing, and incomplete history', () => {
  const first = appendEvidence([], observation);
  const second = appendEvidence(first, { ...observation, runAttempt: 2 });
  const checkpoint = second[1].digest;
  const restored = JSON.parse(JSON.stringify(second));
  assert.deepEqual(recoverEvidence(restored, checkpoint), second);

  const forged = appendEvidence([], { ...observation, source: 'e'.repeat(40) });
  for (const records of [
    forged,
    first,
    [],
    [second[1]],
    [...second, second[0]],
  ]) {
    assert.throws(() => recoverEvidence(records, checkpoint));
  }
  assert.throws(() => recoverEvidence(second, undefined), /Missing evidence/);
  restored[0].observation.manifestDigest = 'e'.repeat(64);
  assert.throws(
    () => recoverEvidence(restored, checkpoint),
    /Invalid evidence history/
  );
});

test('an existing attempt cannot be replaced with a changed report', () => {
  const records = appendEvidence([], observation);
  assert.throws(
    () =>
      appendEvidence(records, {
        ...observation,
        manifestDigest: 'f'.repeat(64),
      }),
    /Conflicting evidence/
  );
});

test('partial observations cannot become records', () => {
  assert.throws(
    () => appendEvidence([], { ...observation, manifestDigest: undefined }),
    /Invalid evidence observation/
  );
});
