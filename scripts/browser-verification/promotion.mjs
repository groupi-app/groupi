import { qualifyingStreak, reportStatus, shaPattern } from './observation.mjs';

const maxEvidenceAge = 7 * 24 * 60 * 60 * 1000;

function cleanResult(report, today) {
  return (
    report?.status === 'clean' &&
    typeof report.cleanup?.evidenceId === 'string' &&
    Array.isArray(report.browsers) &&
    reportStatus(report) === 'clean' &&
    report.browsers.every(
      browser =>
        browser.cases?.length &&
        browser.cases.some(entry => entry.status === 'expected') &&
        browser.cases.every(entry =>
          entry.status === 'skipped'
            ? entry.exception?.reviewDate >= today
            : entry.status === 'expected' &&
              entry.attempts?.length === 1 &&
              entry.attempts[0] === 'passed'
        )
    )
  );
}

export function decidePromotion({ history, anchor, tree, now }) {
  if (!anchor) return { status: 'observation' };
  const activation = history.findIndex(report => report.id === anchor);
  const checkpoint = history[activation];
  if (
    checkpoint?.kind !== 'staging' ||
    checkpoint.status !== 'clean' ||
    qualifyingStreak(history.slice(0, activation + 1)) < 10
  )
    return { status: 'activation-unqualified' };

  const staging = history.findLast(report => report.kind === 'staging');
  if (['infrastructure', 'canceled', 'pending'].includes(staging?.status))
    return { status: 'staging-unresolved' };
  if (!shaPattern.test(tree ?? '')) return { status: 'candidate-invalid' };

  const report = history.findLast(
    report => report.sourceTree === tree || !report.sourceTree
  );
  if (!report) return { status: 'candidate-missing' };
  if (
    report.sourceTree !== tree ||
    !cleanResult(report, new Date(now).toISOString().slice(0, 10))
  )
    return { status: 'candidate-unresolved' };
  const confirmedAt = report.cleanup.confirmedAt;
  if (
    !Number.isSafeInteger(confirmedAt) ||
    confirmedAt > now ||
    now - confirmedAt >= maxEvidenceAge
  )
    return { status: 'candidate-stale' };
  return { status: 'verified', evidence: report.id };
}

const incidentLink =
  /^https:\/\/github\.com\/groupi-app\/groupi\/issues\/[1-9]\d*$/;

export function recordEmergency({ sha, status, authorization, history }) {
  if (status !== 'infrastructure')
    throw new Error('Only an infrastructure incident can be recorded.');
  if (!shaPattern.test(sha ?? '') || sha !== authorization?.sha)
    throw new Error('Authorization must bind the exact commit.');
  const { approval, reason, unavailableChecks, followUp } = authorization;
  const [issue, comment, extra] = (approval ?? '').split('#');
  if (
    !incidentLink.test(issue) ||
    !/^issuecomment-[1-9]\d*$/.test(comment ?? '') ||
    extra !== undefined ||
    typeof reason !== 'string' ||
    !reason.trim() ||
    !Array.isArray(unavailableChecks) ||
    !unavailableChecks.length ||
    unavailableChecks.some(
      check => typeof check !== 'string' || !check.trim()
    ) ||
    !incidentLink.test(followUp ?? '')
  )
    throw new Error(
      'Record an approval comment, reason, checks and follow-up issue.'
    );
  if (history.some(receipt => receipt.approval === approval))
    throw new Error('This authorization was already used.');
  return { approval, sha, reason, unavailableChecks, followUp };
}
