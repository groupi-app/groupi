import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function matchesRevision(evidence, revision) {
  return ['pr', 'branch', 'head', 'base'].every(
    key => evidence?.[key] === revision[key]
  );
}

export function assess(candidate) {
  const { revision, review, authorization, mode } = candidate;
  if (
    !Number.isSafeInteger(revision?.pr) ||
    revision.pr <= 0 ||
    !['main', 'test'].includes(revision.branch) ||
    ![revision.head, revision.base].every(
      sha => typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha)
    ) ||
    !['manual', 'auto'].includes(mode)
  ) {
    return ['Invalid pull request revision or merge mode'];
  }

  const blockers = [];
  if (
    !matchesRevision(review, revision) ||
    review.selfReviewed !== true ||
    review.aiReviewed !== true
  ) {
    blockers.push(
      'Self-review and AI-assisted review must cover this revision'
    );
  }
  if (candidate.findingsResolved !== true) {
    blockers.push('Review findings remain unresolved');
  }
  if (candidate.ciPassed !== true) {
    blockers.push('Applicable CI has not passed');
  }
  if (
    mode === 'auto' &&
    (revision.branch !== 'test' ||
      !matchesRevision(authorization, revision) ||
      authorization.kind !== 'test-auto')
  ) {
    blockers.push(
      'Auto-merge requires explicit authorization for this test revision'
    );
  }
  if (
    revision.branch === 'main' &&
    (!matchesRevision(authorization, revision) ||
      authorization.kind !== 'main-release')
  ) {
    blockers.push(
      'Main requires explicit release authorization for this revision'
    );
  }
  return blockers;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const blockers = assess(JSON.parse(readFileSync(0, 'utf8')));
    console.log(JSON.stringify({ eligible: blockers.length === 0, blockers }));
    process.exitCode = blockers.length > 0 ? 1 : 0;
  } catch {
    console.error('Supply a local policy evidence object as JSON on stdin.');
    process.exitCode = 2;
  }
}
