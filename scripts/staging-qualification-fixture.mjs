import { createHash } from 'node:crypto';
import { appendEvidence } from './trusted-evidence-proof.mjs';
export const revision = generation => generation.toString(16).padStart(40, '0');

export const outcome = (generation, status = 'clean', extras = {}) => ({
  generation,
  trust: 'protected',
  revision: revision(generation),
  runId: generation,
  runAttempt: 1,
  observedAt: '2026-12-15T16:00:00Z',
  kind: 'staging',
  status,
  ...extras,
});
export function completeInput(input = outcome(10)) {
  const tree = revision(20);
  const check = runId => ({
    status: 'success',
    revision: input.revision,
    runId,
    runAttempt: 1,
    event: 'push',
    branch: 'test',
  });
  const browserNames = ['chromium', 'firefox', 'webkit'];
  const allBrowsers = [...browserNames, 'mobile-safari', 'mobile-chrome'];
  const checkedAt = '2026-12-15T15:54:59Z';
  const caseId = 'a'.repeat(64);
  const webDeploymentId = 'dpl_preview';
  const backendRevision = input.revision;
  const convexUrl = 'https://zany-rooster-824.convex.cloud';
  const binding = {
    checkedAt,
    generation: input.generation,
    webDeploymentId,
    backendRevision,
  };
  const fixture = {
    ...input,
    tree,
    ci: {
      ...check(20),
      rehearsal: check(21),
      cli: ['windows', 'linux', 'macos'].flatMap(os =>
        [22, 24].map(node => ({ ...check(22), os, node }))
      ),
    },
    visual: 'passed',
    inventory: Object.fromEntries(allBrowsers.map(name => [name, [caseId]])),
    browsers: Object.fromEntries(
      allBrowsers.map(name => [
        name,
        [
          {
            ordinal: 1,
            jobSucceeded: true,
            cleanupConfirmed: true,
            isolationConfirmed: true,
            captureConfirmed: true,
            receipt: {
              revision: input.revision,
              browser: name,
              scenario: 'normal',
              status: 'passed',
              phase: 'complete',
              mode: 'suite',
              attempt: 'groupi-proof-' + 'a'.repeat(20),
              inventory: {
                status: 'passed',
                expectedCases: [caseId],
                cases: { [caseId]: ['passed'] },
              },
              releaseEligible: false,
              diagnosticOnly: name.startsWith('mobile-'),
              injected: false,
              isolated: true,
              captureVerified: true,
              fixtureRetired: true,
              discarded: true,
              elapsedSeconds: 300,
              startupSeconds: 100,
              preparationSeconds: 50,
              diskAvailableKiB: 1000,
            },
          },
        ],
      ])
    ),
    hosted: {
      rollout: {
        status: 'verified',
        candidateRevision: input.revision,
        pair: {
          status: 'verified',
          checkedAt,
          alias: 'https://test.groupi.gg',
          web: {
            deploymentId: webDeploymentId,
            projectId: 'prj_fixture',
            deploymentHost: 'groupi-preview.vercel.app',
            branch: 'test',
            environment: 'preview',
            convexUrl,
            convexSiteUrl: 'https://zany-rooster-824.convex.site',
            commit: input.revision,
            fingerprint: tree,
          },
          backend: {
            deploymentId: 'zany-rooster-824',
            environment: 'staging',
            origin: convexUrl,
            commit: input.revision,
            fingerprint: tree,
          },
        },
      },
      monitor: {
        ...binding,
        checkedAt: '2026-12-15T15:59:59Z',
        status: 'healthy',
        attempts: ['healthy'],
      },
      smoke: {
        ...binding,
        status: 'passed',
        failures: [],
        checks: browserNames.flatMap(engine =>
          ['alias', 'immutable'].map(target => ({
            engine,
            target,
            status: 'passed',
          }))
        ),
      },
    },
  };
  Object.assign(fixture.hosted.rollout.pair, {
    kind: 'automatic',
    acceptedAt: Date.parse(checkedAt),
    followUpAt: Date.parse(checkedAt) + 300000,
    followUpEvidence: {
      ...fixture.hosted.smoke,
      checkedAt: '2026-12-15T15:59:59Z',
    },
  });
  return fixture;
}

export function history(inputs, extras = {}) {
  const config = {
    repositoryId: 645521167,
    workflowId: 88,
    policy: revision(80),
    tests: revision(81),
    exceptions: { exceptions: [], productCases: [], safetyCases: [] },
    currentRevision: revision(10),
    operationalSince: '2026-12-15T15:00:00Z',
    ...extras,
    reports: [],
    manifests: {},
    expectedAttempts: [],
  };
  for (const input of inputs) {
    const { runId, runAttempt, revision, tree, generation, kind, observedAt } =
      input;
    const bytes = JSON.stringify({ ...input, exceptions: config.exceptions });
    const manifestDigest = createHash('sha256').update(bytes).digest('hex');
    config.manifests[manifestDigest] = bytes;
    const { repositoryId, workflowId, policy, tests } = config;
    config.reports = appendEvidence(config.reports, {
      repositoryId,
      workflowId,
      policy,
      tests,
      runId,
      runAttempt,
      source: tree,
      observedAt,
      manifestDigest,
    });
    if (config.expectedAttempts.length < config.reports.length)
      config.expectedAttempts.push({
        runId,
        runAttempt,
        revision,
        tree,
        generation,
        kind,
      });
  }
  config.checkpoint = config.reports.at(-1)?.digest;
  return config;
}
