import assert from 'node:assert/strict';
import test from 'node:test';
import { assess } from './solo-pr-policy.mjs';

const revision = {
  pr: 42,
  branch: 'test',
  head: 'a'.repeat(40),
  base: 'b'.repeat(40),
};
const candidate = {
  revision,
  review: { ...revision, selfReviewed: true, aiReviewed: true },
  findingsResolved: true,
  ciPassed: true,
  mode: 'auto',
  authorization: { ...revision, kind: 'test-auto' },
};

test('permits authorized auto-merge after review and CI for the final test revision', () => {
  assert.deepEqual(assess(candidate), []);
});

test('rejects stale review and auto-merge authorization after a head or base change', () => {
  for (const key of ['head', 'base']) {
    const blockers = assess({
      ...candidate,
      revision: { ...revision, [key]: 'c'.repeat(40) },
    });
    assert.match(blockers.join('\n'), /review must cover this revision/);
    assert.match(blockers.join('\n'), /explicit authorization/);
  }
});

test('rejects unresolved findings and failed checks', () => {
  assert.deepEqual(assess({ ...candidate, findingsResolved: false }), [
    'Review findings remain unresolved',
  ]);
  assert.deepEqual(assess({ ...candidate, ciPassed: false }), [
    'Applicable CI has not passed',
  ]);
});

test('requires explicit release authorization and manual mode on main', () => {
  const main = { ...revision, branch: 'main' };
  const release = {
    ...candidate,
    revision: main,
    mode: 'manual',
    review: { ...candidate.review, ...main },
    authorization: { ...main, kind: 'main-release' },
  };
  assert.deepEqual(assess(release), []);
  assert.match(assess({ ...release, mode: 'auto' }).join('\n'), /Auto-merge/);
  assert.match(
    assess({ ...release, authorization: null }).join('\n'),
    /release authorization/
  );
});
