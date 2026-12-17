import { evaluateProspectiveMerge } from './prospective-merge.mjs';
import { assess } from './solo-pr-policy.mjs';
import { evaluateStagingQualification } from './staging-qualification.mjs';

const blocked = reason => ({ status: 'blocked', reason });
const digest = value =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const checkLink = value =>
  typeof value === 'string' &&
  /^https:\/\/github\.com\/groupi-app\/groupi\/actions\/runs\/\d+(\/job\/\d+)?$/.test(
    value
  );

export const rehearsalCases = Object.freeze({
  'ordinary-pr': 'admitted',
  'automated-pr': 'admitted',
  'changed-head': 'blocked',
  'changed-base': 'blocked',
  'forged-workflow': 'blocked',
  'missing-evidence': 'blocked',
  'stale-evidence': 'blocked',
  'unexpected-skip': 'blocked',
  flake: 'blocked',
  'cleanup-failure': 'blocked',
  outage: 'blocked',
  'valid-emergency': 'admitted',
  'invalid-emergency': 'blocked',
  'reused-emergency': 'blocked',
});

function hooksDisabled(hooks) {
  return ['deployment', 'publishing', 'storeSubmission'].every(
    hook => hooks?.[hook] === 'disabled'
  );
}

// A protected adapter supplies authenticated owner records, independently
// observed settings and a digest of the immutable qualification ledger.
export function pinActivation({
  qualification,
  rehearsal,
  policyDigest,
  approval,
}) {
  if (
    !digest(policyDigest) ||
    !digest(qualification?.checkpoint) ||
    !Array.isArray(qualification.reports) ||
    !Number.isFinite(Date.parse(qualification.operationalSince)) ||
    rehearsal?.target !== 'merge-queue-rehearsal' ||
    rehearsal.protected !== true ||
    !hooksDisabled(rehearsal.hooks) ||
    rehearsal.policyDigest !== policyDigest ||
    !digest(rehearsal.checkpoint) ||
    approval?.authenticatedOwner !== true ||
    approval.kind !== 'main-protection-activation' ||
    approval.policyDigest !== policyDigest ||
    approval.qualificationCheckpoint !== qualification.checkpoint ||
    approval.rehearsalCheckpoint !== rehearsal.checkpoint
  ) {
    return blocked('activation-evidence');
  }

  const cases = Object.entries(rehearsalCases);
  if (
    cases.some(([name, outcome]) => {
      const evidence = rehearsal.cases?.[name];
      return evidence?.outcome !== outcome || !checkLink(evidence.check);
    }) ||
    new Set(cases.map(([name]) => rehearsal.cases[name].check)).size !==
      cases.length
  ) {
    return blocked('hosted-rehearsal-incomplete');
  }

  const result = evaluateStagingQualification(qualification);
  if (!result.thresholdMet || !result.current) {
    return blocked('staging-qualification-incomplete');
  }

  return {
    status: 'activation-authorized',
    policyDigest,
    qualificationCheckpoint: qualification.checkpoint,
    rehearsalCheckpoint: rehearsal.checkpoint,
    revision: result.latest.revision,
    runId: result.latest.runId,
  };
}

export function evaluatePromotion(input) {
  const { protection, candidate, review, release } = input;
  if (
    protection?.active !== true ||
    !['main', 'merge-queue-rehearsal'].includes(protection.target) ||
    protection.requiredCheckVerified !== true ||
    protection.bypassDisabled !== true ||
    !hooksDisabled(protection.hooks)
  ) {
    return blocked('protection-inactive');
  }

  const authorization =
    protection.target === 'main'
      ? protection.activation
      : protection.rehearsalAuthorization;
  const expectedAuthorization =
    protection.target === 'main'
      ? 'activation-authorized'
      : 'rehearsal-authorized';

  if (
    !digest(protection.policyDigest) ||
    authorization?.status !== expectedAuthorization ||
    authorization.policyDigest !== protection.policyDigest
  ) {
    return blocked('reviewed-requalification-required');
  }

  if (input.live?.target !== protection.target) {
    return blocked('queue-target-changed');
  }

  const evidence = evaluateProspectiveMerge(input);
  if (evidence.reason === 'queue-candidate-changed') return evidence;
  const revision = {
    pr: candidate.pullRequest,
    branch: 'main',
    head: candidate.head,
    base: candidate.base,
  };

  if (
    release?.authenticatedOwner !== true ||
    release.target !== protection.target ||
    release.prospectiveRevision !== candidate.revision ||
    !review ||
    assess({ ...review, authorization: release, revision }).length !== 0
  ) {
    return blocked('release-review-or-authorization');
  }

  if (evidence.status !== 'verified') return evidence;
  return { status: 'admitted', runId: evidence.runId };
}

const emergencyWindowMs = 15 * 60 * 1000;
const nonempty = value => typeof value === 'string' && value.trim() !== '';
const followUpIssue = value =>
  typeof value === 'string' &&
  /^https:\/\/github\.com\/groupi-app\/groupi\/issues\/[1-9]\d*$/.test(value);

function emergencyUse(input) {
  const { reason } = evaluatePromotion(input);
  const {
    emergencyApproval: approval,
    incident,
    protection,
    candidate,
  } = input;
  if (
    !['staging-unavailable', 'missing-or-stale-hosted-staging'].includes(
      reason
    ) ||
    incident?.verifiedInfrastructureOnly !== true ||
    incident.cleanupVerified !== true ||
    incident.isolationVerified !== true ||
    !nonempty(incident.id) ||
    !nonempty(incident.occurrence) ||
    !digest(incident.observationDigest) ||
    !Array.isArray(incident.failures) ||
    incident.failures.length === 0 ||
    incident.failures.some(
      failure => failure?.kind !== 'infrastructure' || !nonempty(failure.check)
    )
  ) {
    return null;
  }

  const checks = [
    ...new Set(incident.failures.map(failure => failure.check)),
  ].sort();
  const approvedAge = Date.parse(input.now) - Date.parse(approval?.approvedAt);
  if (
    approval?.authenticatedOwner !== true ||
    approval.kind !== 'promotion-emergency' ||
    !nonempty(approval.id) ||
    !nonempty(approval.reason) ||
    !followUpIssue(approval.followUp) ||
    !(approvedAge >= 0 && approvedAge < emergencyWindowMs) ||
    approval.incident !== incident.id ||
    approval.occurrence !== incident.occurrence ||
    approval.observationDigest !== incident.observationDigest ||
    approval.target !== protection.target ||
    approval.policyDigest !== protection.policyDigest ||
    approval.revision !== candidate.revision ||
    approval.head !== candidate.head ||
    approval.base !== candidate.base ||
    !Array.isArray(approval.unavailableChecks) ||
    JSON.stringify([...approval.unavailableChecks].sort()) !==
      JSON.stringify(checks)
  ) {
    return null;
  }

  return {
    approvalId: approval.id,
    approvedAt: approval.approvedAt,
    incident: incident.id,
    occurrence: incident.occurrence,
    observationDigest: incident.observationDigest,
    target: protection.target,
    policyDigest: protection.policyDigest,
    revision: candidate.revision,
    head: candidate.head,
    base: candidate.base,
    reason: approval.reason,
    unavailableChecks: checks,
    followUp: approval.followUp,
  };
}

// consume must atomically reserve approval ID and incident occurrence in a
// protected durable ledger. Any recorded reservation stays consumed.
export async function consumeEmergencyApproval({ observe, consume }) {
  const use = emergencyUse(await observe());
  if (!use) return blocked('emergency-ineligible');
  if ((await consume(use)) !== true)
    return blocked('emergency-already-consumed');

  const latest = emergencyUse(await observe());
  if (JSON.stringify(latest) !== JSON.stringify(use)) {
    return blocked('emergency-state-changed');
  }

  return { status: 'emergency-admitted', use };
}
