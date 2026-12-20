import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assessHistoricalPresence } from './historical-presence.mjs';

test('only exact fixture ownership of an extant orphan qualifies, and replay preserves other rows', () => {
  const baseline = [{ _id: 'old', personId: 'old-fixture' }];
  const fixture = { _id: 'new-fixture', personId: 'fixture' };
  const ambiguous = { _id: 'new-unknown', personId: 'unknown' };
  const missing = { _id: 'new-missing', personId: 'removed-fixture' };
  const active = { _id: 'new-active', personId: 'active-fixture' };
  const unrelated = { _id: 'unrelated', personId: 'fixture' };
  const observed = [...baseline, fixture, ambiguous, missing, active];
  const current = [...baseline, fixture, ambiguous, active, unrelated];
  const inputs = {
    baseline,
    observed,
    currentProfiles: [{ _id: active.personId }],
    trustedManifests: [fixture, missing, active, ...baseline].map(
      ({ personId }) => ({
        personId,
      })
    ),
  };
  const plan = assessHistoricalPresence({ ...inputs, current });
  assert.deepEqual(plan.report, {
    candidates: 4,
    attributable: 1,
    ambiguous: 2,
    alreadyAbsent: 1,
    missingOwnershipEvidence: 1,
    profilePresent: 1,
    rowMismatch: 0,
    currentRows: 5,
    projectedRows: 4,
  });
  assert.deepEqual(plan.dispositions, [
    { candidate: 1, status: 'ambiguous', reason: 'profilePresent' },
    { candidate: 2, status: 'attributable' },
    { candidate: 3, status: 'alreadyAbsent' },
    { candidate: 4, status: 'ambiguous', reason: 'missingOwnershipEvidence' },
  ]);
  assert.deepEqual(plan.targets, [fixture]);
  const projected = current.filter(row => !plan.targets.includes(row));
  assert.deepEqual(projected, [...baseline, ambiguous, active, unrelated]);
  const replay = assessHistoricalPresence({ ...inputs, current: projected });
  assert.deepEqual(replay.targets, []);
  assert.equal(replay.report.currentRows, 4);
  assert.equal(replay.report.projectedRows, 4);
  assert.equal(replay.report.alreadyAbsent, 2);
});
