import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

import {
  evaluateStagingQualification,
  validateStagingReport,
} from './staging-qualification.mjs';

const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

function readJson(path) {
  if (statSync(path).size > 1024 * 1024) throw new Error();
  return JSON.parse(readFileSync(path, 'utf8'));
}

function protectedHistory(config, commit, checkpoint) {
  if (
    config.repositoryId !== 645521167 ||
    !Number.isSafeInteger(config.workflowId) ||
    config.workflowId < 1 ||
    ![config.policy, config.tests, config.currentRevision].every(sha) ||
    !Number.isFinite(Date.parse(config.operationalSince))
  )
    throw new Error();
  const reader = new URL('./read-trusted-evidence.mjs', import.meta.url);
  const { records, manifests } = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(reader), commit, checkpoint],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 30000 }
    )
  );
  const reports = records.map(({ observation }) => {
    const input = manifests[observation.manifestDigest];
    if (
      observation.repositoryId !== config.repositoryId ||
      observation.workflowId !== config.workflowId ||
      observation.policy !== config.policy ||
      observation.tests !== config.tests ||
      input.tree !== observation.source ||
      input.runId !== observation.runId ||
      input.runAttempt !== observation.runAttempt ||
      input.observedAt !== observation.observedAt
    )
      throw new Error();
    const report = validateStagingReport(input, config.exceptions);
    return { ...report, trust: 'protected' };
  });
  return {
    evidenceCommit: commit,
    ...evaluateStagingQualification({
      reports,
      currentRevision: config.currentRevision,
      operationalSince: config.operationalSince,
    }),
  };
}

export function renderStagingReport(report, qualification, currentRevision) {
  const lines = [
    '## Staging qualification (advisory)',
    '',
    '- Source revision: `' + report.revision + '`.',
    '- Source tree: `' + report.tree + '`.',
    '- Staging head: ' +
      (report.revision === currentRevision
        ? 'matches'
        : 'different or unverified') +
      '.',
    report.trust === 'protected'
      ? '- Evidence: protected. Combined assessment: ' + report.status + '.'
      : '- Evidence: observational. The qualification assessment is unverified.',
    '- Qualification streak: ' +
      qualification.count +
      '/10. Production enforcement is inactive.',
    '- CI: ' +
      report.ci.status +
      (report.ci.runId
        ? ' ([CI run](https://github.com/groupi-app/groupi/actions/runs/' +
          report.ci.runId +
          '))'
        : '') +
      '.',
    '- [Browser workflow and receipts](https://github.com/groupi-app/groupi/actions/runs/' +
      report.runId +
      '), workflow attempt ' +
      report.runAttempt +
      '.',
    '- Hosted pair and alias: ' +
      (report.hosted.pairVerified ? 'verified' : 'unverified') +
      '. Configuration: ' +
      (report.hosted.configuration ? 'verified' : 'unverified') +
      '. Read-only smoke: ' +
      (report.hosted.smokePassed ? 'passed' : 'unverified') +
      '.',
    '- Deployed web and backend revisions: ' +
      (report.hosted.webRevision ?? 'unverified') +
      ' and ' +
      (report.hosted.backendRevision ?? 'unverified') +
      '.',
    '- Elapsed: ' +
      (report.elapsedSeconds === null
        ? 'unavailable'
        : report.elapsedSeconds + ' seconds') +
      ' (advisory target 25 minutes).',
    '- Visual comparison (advisory): ' + report.visual + '.',
  ];
  for (const [label, browsers] of [
    ['Required desktops', report.desktop],
    ['Mobile emulation (advisory)', report.mobile],
  ]) {
    lines.push('', '### ' + label, '');
    for (const { browser, attempts } of browsers) {
      lines.push(
        '- ' +
          browser +
          ': ' +
          (attempts.length
            ? attempts
                .map(
                  attempt =>
                    attempt.status +
                    ' (' +
                    Object.keys(attempt.cases).length +
                    ' cases; independent safety ' +
                    (attempt.safetyVerified ? 'verified' : 'unverified') +
                    '; cleanup ' +
                    (attempt.cleanupConfirmed ? 'verified' : 'unverified') +
                    ')'
                )
                .join(', ')
            : 'missing evidence') +
          '.'
      );
      for (const { findings } of attempts)
        for (const finding of findings)
          lines.push(
            '  - `' +
              finding.caseId +
              '`: ' +
              finding.kind +
              (finding.issue
                ? ' ([deferral #' +
                  finding.issue +
                  '](https://github.com/groupi-app/groupi/issues/' +
                  finding.issue +
                  '))'
                : '') +
              '.'
          );
    }
  }
  if (report.hosted.recovery)
    lines.push('', '- Recovery: ' + report.hosted.recovery + '.');
  lines.push(
    '',
    '[Rollout and recovery guide](https://github.com/groupi-app/groupi/blob/main/docs/staging-rollout.md) · [Evidence and protection prerequisites](https://github.com/groupi-app/groupi/blob/main/docs/trusted-github-verification-evidence.md)'
  );
  return lines.join('\n') + '\n';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const [mode, path, commit, checkpoint] = process.argv.slice(2);
    const input = readJson(path);
    let result;
    if (mode === 'protected')
      result = protectedHistory(input, commit, checkpoint);
    else if (mode === 'observational')
      result = {
        ...evaluateStagingQualification({ reports: [] }),
        latest: validateStagingReport(input),
      };
    else throw new Error();
    console.log(JSON.stringify(result));
  } catch {
    console.error('Unable to validate staging qualification evidence.');
    process.exitCode = 1;
  }
}
