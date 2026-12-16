import assert from 'node:assert/strict';
import test from 'node:test';
import {
  consumeEmergencyApproval,
  evaluatePromotion,
  pinActivation,
  rehearsalCases,
} from './protected-promotion.mjs';

test('activation requires ten distinct staging revisions and hosted rehearsal', () => {
  assert.deepEqual(pinActivation({}), {
    status: 'blocked',
    reason: 'activation-evidence',
  });
});

test('ordinary admission fails closed without active protection', () => {
  assert.deepEqual(evaluatePromotion({}), {
    status: 'blocked',
    reason: 'protection-inactive',
  });
});

test('an emergency fails closed without an active protected decision', async () => {
  const observe = async () => ({});
  const consume = () => assert.fail('Invalid approval reached the ledger');
  assert.equal(
    (await consumeEmergencyApproval({ observe, consume })).status,
    'blocked'
  );
});

const sha = value => value.toString(16).padStart(40, '0');
const policyDigest = 'a'.repeat(64);
const now = '2026-12-15T10:05:00Z';
const hooks = {
  deployment: 'disabled',
  publishing: 'disabled',
  storeSubmission: 'disabled',
};

function activationInput() {
  const qualification = {
    checkpoint: 'b'.repeat(64),
    operationalSince: '2026-12-01T00:00:00Z',
    currentRevision: sha(10),
    reports: Array.from({ length: 10 }, (_, index) => {
      const generation = index + 1;
      return {
        generation,
        runId: generation,
        revision: sha(generation),
        status: 'clean',
        trust: 'protected',
        kind: 'staging',
        runAttempt: 1,
        observedAt: `2026-12-${String(generation).padStart(2, '0')}T00:00:00Z`,
      };
    }),
  };
  const rehearsal = {
    target: 'merge-queue-rehearsal',
    protected: true,
    hooks,
    policyDigest,
    checkpoint: 'c'.repeat(64),
    cases: Object.fromEntries(
      Object.entries(rehearsalCases).map(([name, outcome], index) => [
        name,
        {
          outcome,
          check: `https://github.com/groupi-app/groupi/actions/runs/${index + 1}/job/${index + 2}`,
        },
      ])
    ),
  };
  return {
    qualification,
    rehearsal,
    policyDigest,
    approval: {
      authenticatedOwner: true,
      kind: 'main-protection-activation',
      policyDigest,
      qualificationCheckpoint: qualification.checkpoint,
      rehearsalCheckpoint: rehearsal.checkpoint,
    },
  };
}

test('only the tenth distinct revision authorizes activation with pinned hosted evidence', () => {
  const input = activationInput();
  const tenth = input.qualification.reports.pop();
  assert.equal(pinActivation(input).reason, 'staging-qualification-incomplete');
  input.qualification.reports.push({ ...tenth, revision: sha(9) });
  assert.equal(pinActivation(input).reason, 'staging-qualification-incomplete');
  input.qualification.reports[9] = tenth;
  assert.equal(pinActivation(input).status, 'activation-authorized');

  input.rehearsal.cases['forged-workflow'].check = 'offline';
  assert.equal(pinActivation(input).reason, 'hosted-rehearsal-incomplete');
});

function promotionInput() {
  const candidate = {
    pullRequest: 42,
    head: sha(11),
    base: sha(12),
    revision: sha(13),
    tree: sha(14),
  };
  const revision = {
    pr: 42,
    branch: 'main',
    head: candidate.head,
    base: candidate.base,
  };
  const context = 'd'.repeat(64);
  return {
    candidate,
    now,
    live: { ...candidate, pullRequests: [42], target: 'main' },
    history: [
      {
        kind: 'staging',
        tree: candidate.tree,
        context,
        observedAt: '2026-12-14T10:05:00Z',
        exceptionsExpireAt: null,
        runAttempt: 1,
        runId: 11,
        revision: sha(15),
        status: 'clean',
      },
    ],
    protection: {
      active: true,
      requiredCheckVerified: true,
      bypassDisabled: true,
      target: 'main',
      policyDigest,
      activation: pinActivation(activationInput()),
      hooks,
    },
    review: {
      review: { ...revision, selfReviewed: true, aiReviewed: true },
      findingsResolved: true,
      ciPassed: true,
      mode: 'manual',
    },
    staging: {
      context,
      status: 'healthy',
      provenance: 'verified',
      findings: [],
    },
    release: {
      ...revision,
      kind: 'main-release',
      target: 'main',
      prospectiveRevision: candidate.revision,
      authenticatedOwner: true,
    },
  };
}

test('a bot version PR must earn the same admission as an ordinary PR', () => {
  const input = promotionInput();
  assert.deepEqual(evaluatePromotion(input), { status: 'admitted', runId: 11 });
  assert.deepEqual(
    evaluatePromotion({
      ...input,
      candidate: { ...input.candidate, author: 'changesets[bot]' },
    }),
    { status: 'admitted', runId: 11 }
  );
  input.release.authenticatedOwner = false;
  assert.equal(
    evaluatePromotion(input).reason,
    'release-review-or-authorization'
  );
});

for (const field of ['head', 'base', 'revision']) {
  test(`a changed live ${field} invalidates admission`, () => {
    const input = promotionInput();
    input.live[field] = sha(16);
    assert.equal(evaluatePromotion(input).reason, 'queue-candidate-changed');
  });
}

test('missing and expired evidence request fresh verification', () => {
  const input = promotionInput();
  input.history[0].observedAt = '2026-12-08T10:05:00Z';
  assert.equal(evaluatePromotion(input).status, 'verification-required');
  input.history = [];
  assert.equal(evaluatePromotion(input).status, 'verification-required');
});

test('forged workflow provenance blocks admission despite a claimed clean result', () => {
  const input = promotionInput();
  input.staging.provenance = 'unverified';
  assert.equal(evaluatePromotion(input).reason, 'unverified-provenance');
});

for (const failure of ['unexpected-skip', 'flake', 'cleanup-failure']) {
  test(`${failure} blocks admission, then a fresh clean fix can proceed`, () => {
    const input = promotionInput();
    input.history.push({
      ...input.history[0],
      status: 'reset',
      observedAt: input.now,
      failure,
    });
    assert.equal(evaluatePromotion(input).reason, 'adverse-staging-report');
    input.history.push({
      ...input.history[0],
      runId: 12,
      observedAt: '2026-12-15T10:06:00Z',
    });
    input.now = '2026-12-15T10:07:00Z';
    assert.deepEqual(evaluatePromotion(input), {
      status: 'admitted',
      runId: 12,
    });
  });
}

test('material verification changes block admission until reviewed requalification', () => {
  const input = promotionInput();
  input.protection.policyDigest = 'f'.repeat(64);
  assert.equal(
    evaluatePromotion(input).reason,
    'reviewed-requalification-required'
  );
});

function emergencyInput() {
  const input = promotionInput();
  input.staging.status = 'unavailable';
  input.incident = {
    id: 'incident-42',
    occurrence: 'first-outage',
    observationDigest: 'e'.repeat(64),
    verifiedInfrastructureOnly: true,
    isolationVerified: true,
    cleanupVerified: true,
    failures: [{ kind: 'infrastructure', check: 'Hosted staging readiness' }],
  };
  input.emergencyApproval = {
    authenticatedOwner: true,
    kind: 'promotion-emergency',
    id: 'approval-42',
    reason: 'Provider unavailable',
    unavailableChecks: ['Hosted staging readiness'],
    incident: input.incident.id,
    occurrence: input.incident.occurrence,
    observationDigest: input.incident.observationDigest,
    target: 'main',
    policyDigest,
    head: input.candidate.head,
    base: input.candidate.base,
    revision: input.candidate.revision,
    approvedAt: '2026-12-15T10:00:00Z',
    followUp: 'https://github.com/groupi-app/groupi/issues/42',
  };
  return input;
}

test('an infrastructure outage blocks normal admission and allows a fresh approval once', async () => {
  const input = emergencyInput();
  const spent = new Set();
  const consume = async ({ occurrence }) => {
    if (spent.has(occurrence)) return false;
    spent.add(occurrence);
    return true;
  };
  const options = { observe: async () => input, consume };
  assert.equal(evaluatePromotion(input).reason, 'staging-unavailable');
  const decisions = await Promise.all([
    consumeEmergencyApproval(options),
    consumeEmergencyApproval(options),
  ]);
  assert.deepEqual(decisions.map(result => result.status).sort(), [
    'blocked',
    'emergency-admitted',
  ]);
  input.emergencyApproval.id = 'another-approval';
  assert.equal(
    (await consumeEmergencyApproval(options)).reason,
    'emergency-already-consumed'
  );
});

for (const kind of [
  'product',
  'security',
  'authorization',
  'isolation',
  'cleanup',
]) {
  test(`an emergency never bypasses ${kind} failures`, async () => {
    const input = emergencyInput();
    input.incident.failures.push({ kind, check: 'Required check' });
    const result = await consumeEmergencyApproval({
      observe: async () => input,
      consume: () => assert.fail('Ineligible emergency reached the ledger'),
    });
    assert.equal(result.reason, 'emergency-ineligible');
  });
}

test('outages cannot hide newer adverse staging evidence', async () => {
  const input = emergencyInput();
  input.history.push({
    ...input.history[0],
    status: 'reset',
    observedAt: input.now,
  });
  assert.equal(evaluatePromotion(input).reason, 'adverse-staging-report');
  assert.equal(
    (
      await consumeEmergencyApproval({
        observe: async () => input,
        consume: () => assert.fail('Ineligible emergency reached the ledger'),
      })
    ).reason,
    'emergency-ineligible'
  );
});

for (const change of [
  { authenticatedOwner: false },
  { approvedAt: '2026-12-15T09:50:00Z' },
  { revision: sha(17) },
  { unavailableChecks: [] },
  { followUp: '' },
]) {
  test(`invalid emergency authorization is rejected ${JSON.stringify(change)}`, async () => {
    const input = emergencyInput();
    Object.assign(input.emergencyApproval, change);
    assert.equal(
      (
        await consumeEmergencyApproval({
          observe: async () => input,
          consume: () =>
            assert.fail('Invalid authorization reached the ledger'),
        })
      ).reason,
      'emergency-ineligible'
    );
  });
}

for (const [name, change] of [
  [
    'prospective revision',
    input => {
      input.live.revision = sha(17);
    },
  ],
  [
    'incident results',
    input => {
      input.incident.observationDigest = 'f'.repeat(64);
    },
  ],
]) {
  test(`the final recheck rejects a changed ${name} after reservation`, async () => {
    const input = emergencyInput();
    const result = await consumeEmergencyApproval({
      observe: async () => input,
      consume: async () => {
        change(input);
        return true;
      },
    });
    assert.equal(result.reason, 'emergency-state-changed');
  });
}

test('a protected rehearsal can run before main activation and cannot authorize main', () => {
  const input = promotionInput();
  input.protection.target = 'merge-queue-rehearsal';
  input.live.target = 'merge-queue-rehearsal';
  input.release.target = 'merge-queue-rehearsal';
  delete input.protection.activation;
  input.protection.rehearsalAuthorization = {
    status: 'rehearsal-authorized',
    policyDigest,
  };
  assert.equal(evaluatePromotion(input).status, 'admitted');
  input.protection.target = 'main';
  assert.equal(
    evaluatePromotion(input).reason,
    'reviewed-requalification-required'
  );
});
