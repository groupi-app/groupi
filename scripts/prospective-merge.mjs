const maximumEvidenceAge = 7 * 24 * 60 * 60 * 1000;
const gitId = value =>
  typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const id = value => Number.isSafeInteger(value) && value > 0;
const digest = value =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const queueFields = ['head', 'base', 'revision', 'tree'];

const blocked = reason => ({ status: 'blocked', reason });
const refresh = reason => ({ status: 'verification-required', reason });

// Callers obtain live queue and staging facts independently of the candidate.
// History consists of immutable reports recovered from a protected checkpoint.
export function evaluateProspectiveMerge({
  candidate,
  live,
  history,
  staging,
  now,
}) {
  if (
    !id(candidate?.pullRequest) ||
    !queueFields.every(field => gitId(candidate[field])) ||
    live?.pullRequests?.length !== 1 ||
    live.pullRequests[0] !== candidate.pullRequest ||
    !queueFields.every(field => live[field] === candidate[field])
  ) {
    return blocked('queue-candidate-changed');
  }

  const evaluatedAt = Date.parse(now);
  if (
    !Number.isFinite(evaluatedAt) ||
    staging?.provenance !== 'verified' ||
    !digest(staging.context) ||
    !Array.isArray(staging.findings) ||
    !staging.findings.every(
      finding =>
        finding &&
        (finding.tree === null || gitId(finding.tree)) &&
        Date.parse(finding.observedAt) <= evaluatedAt
    ) ||
    !Array.isArray(history)
  ) {
    return blocked('unverified-provenance');
  }
  if (staging.status !== 'healthy') return blocked('staging-unavailable');

  const currentReports = history.filter(
    report =>
      report?.kind === 'staging' &&
      report.tree === candidate.tree &&
      report.context === staging.context &&
      Date.parse(report.observedAt) <= evaluatedAt
  );
  const eligibleReports = currentReports.filter(
    report =>
      report.status === 'clean' &&
      report.runAttempt === 1 &&
      id(report.runId) &&
      gitId(report.revision) &&
      evaluatedAt - Date.parse(report.observedAt) < maximumEvidenceAge &&
      (report.exceptionsExpireAt === null ||
        Date.parse(report.exceptionsExpireAt) > evaluatedAt)
  );
  const latest = eligibleReports.reduce(
    (selected, report) =>
      !selected ||
      Date.parse(selected.observedAt) < Date.parse(report.observedAt)
        ? report
        : selected,
    null
  );

  if (
    staging.findings.some(
      finding =>
        finding.tree === null ||
        (finding.tree === candidate.tree &&
          (!latest ||
            Date.parse(finding.observedAt) >= Date.parse(latest.observedAt)))
    )
  ) {
    return blocked('adverse-staging-finding');
  }
  if (
    currentReports.some(
      report =>
        report.status === 'reset' &&
        (!latest ||
          Date.parse(report.observedAt) >= Date.parse(latest.observedAt))
    )
  ) {
    return blocked('adverse-staging-report');
  }
  if (!latest)
    return {
      ...refresh('missing-or-stale-hosted-staging'),
      verificationRequest: {
        pullRequest: candidate.pullRequest,
        head: candidate.head,
        base: candidate.base,
        revision: candidate.revision,
        tree: candidate.tree,
        context: staging.context,
      },
    };
  return {
    status: 'verified',
    reason: 'equivalent-hosted-staging',
    runId: latest.runId,
  };
}
