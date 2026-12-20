import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  renderAdvisoryReport,
  selectSourceRuns,
} from './observe-staging-qualification.mjs';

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

test('recognizes a handled Docker failure from the job marker and keeps it advisory', () => {
  const attempt = {
    jobConclusion: 'success',
    jobSteps: [
      {
        name: 'Record hosted Docker runner unavailable',
        conclusion: 'success',
      },
    ],
    receipt: {
      revision,
      browser: 'chromium',
      scenario: 'normal',
      status: 'runner-unavailable',
      phase: 'runner-probe',
      mode: 'suite',
      attempt: 'groupi-proof-' + '0'.repeat(20),
      releaseEligible: false,
      inventory: { status: 'incomplete', expectedCases: [], cases: {} },
      diagnosticOnly: true,
      injected: false,
      isolated: false,
      captureVerified: false,
      fixtureRetired: false,
      discarded: true,
      elapsedSeconds: 0,
      startupSeconds: 0,
      preparationSeconds: 0,
      diskAvailableKiB: 0,
    },
  };
  const input = {
    revision,
    tree: revision,
    currentRevision: revision,
    browserRun: { id: 22 },
    browsers: { chromium: [attempt] },
  };
  assert.match(renderAdvisoryReport(input), /runner unavailable/);
  attempt.jobSteps[0].conclusion = 'skipped';
  assert.doesNotMatch(renderAdvisoryReport(input), /runner unavailable/);
});

test('visual completion refreshes the advisory after the isolated suite completes', () => {
  const workflow = readFileSync(
    new URL('../.github/workflows/staging-qualification.yml', import.meta.url),
    'utf8'
  );
  assert.match(workflow, /^\s+- Advisory browser layout$/m);

  const suite = { id: 1, path: '.github/workflows/isolated-browser-suite.yml' };
  const ci = { id: 2, path: '.github/workflows/test.yml' };
  const visual = {
    id: 3,
    path: '.github/workflows/isolated-browser-visual.yml',
  };
  const run = producer => ({
    id: producer.id + 10,
    workflow_id: producer.id,
    path: producer.path,
    repository: { id: 645521167 },
    head_repository: { id: 645521167 },
    event: 'push',
    head_branch: 'test',
    head_sha: revision,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'failure',
  });
  const browserRun = run(suite);
  const trigger = run(visual);
  const resolve = candidate =>
    selectSourceRuns({
      trigger: candidate,
      revision,
      suite,
      ciWorkflow: ci,
      readVisualWorkflow: () => visual,
      listRuns: producer =>
        producer === suite
          ? [browserRun]
          : producer === visual
            ? [trigger]
            : [],
    });

  assert.equal(resolve(trigger).visual, 'failed');
  browserRun.status = 'in_progress';
  assert.equal(resolve(trigger), undefined);
  assert.throws(() => resolve({ ...trigger, event: 'workflow_dispatch' }));
});
