import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAdvisoryReport } from './observe-staging-qualification.mjs';

const revision = 'a'.repeat(40);
const caseId = 'b'.repeat(64);

test('shows an honest receipt and missing independent safety evidence separately', () => {
  const report = renderAdvisoryReport({
    revision,
    tree: revision,
    currentRevision: revision,
    browserRun: { id: 22 },
    publicIdentity: {
      webRevision: revision,
      backendRevision: 'untrusted [link]',
    },
    browsers: {
      chromium: [
        {
          jobConclusion: 'failure',
          receipt: {
            revision,
            browser: 'chromium',
            scenario: 'normal',
            status: 'failed',
            phase: 'browser',
            mode: 'suite',
            attempt: 'groupi-proof-' + 'c'.repeat(20),
            releaseEligible: false,
            inventory: {
              status: 'failed',
              expectedCases: [caseId],
              cases: { [caseId]: ['failed'] },
            },
            diagnosticOnly: false,
            injected: false,
            isolated: true,
            captureVerified: true,
            fixtureRetired: true,
            discarded: true,
            elapsedSeconds: 24,
            startupSeconds: 4,
            preparationSeconds: 4,
            diskAvailableKiB: 20,
          },
        },
      ],
      firefox: [{ reason: 'expired' }],
    },
  });
  assert.match(report, /Unqualified/);
  assert.match(report, /product failure/);
  assert.match(report, /fixture retired, stack discarded/);
  assert.match(report, /Independent .* remain unverified/);
  assert.match(report, /receipt expired/);
  assert.doesNotMatch(report, /untrusted \[link\]|assessment: reset/);
});
