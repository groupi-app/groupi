import { posix } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { createReport } from './report.mjs';

const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const named = value => typeof value === 'string' && value.trim().length > 0;
const canonical = value =>
  named(value) &&
  value.startsWith('/') &&
  !value.endsWith('/') &&
  !value.includes('\0') &&
  posix.normalize(value) === value;

// Deliberately model only completed, merged work. Other previews stay manual.
function eligible({ plan, owner, fileId, canonicalPath, symlink, primary }) {
  const { identity: i, activity, pr } = plan;
  return (
    Number.isSafeInteger(owner) &&
    owner >= 0 &&
    named(fileId) &&
    symlink === false &&
    primary === false &&
    canonical(i.checkout) &&
    canonicalPath === i.checkout &&
    canonical(i.commonDir) &&
    named(i.host) &&
    hash(i.id) &&
    sha(i.head) &&
    sha(i.baseSha) &&
    named(i.branch) &&
    named(i.target) &&
    i.repository === 'groupi-app/groupi' &&
    plan.stage === 'worktree-plan' &&
    plan.schemaVersion === 1 &&
    plan.exitCode === 0 &&
    equal(plan.openGates, []) &&
    plan.authorized === false &&
    plan.review === 'review merged work' &&
    hash(plan.statusFingerprint) &&
    plan.pathStatus === 'present' &&
    plan.locked === false &&
    plan.pinned === false &&
    plan.dirty === false &&
    plan.unpublished === 0 &&
    equal(plan.risks, []) &&
    hash(plan.ignored?.fingerprint) &&
    equal(plan.ignored.categories, []) &&
    activity?.processStatus === 'idle' &&
    equal(activity.sessions, []) &&
    Number.isSafeInteger(activity.inactiveDays) &&
    activity.inactiveDays >= 7 &&
    Array.isArray(activity.tasks) &&
    activity.tasks.length === 1 &&
    activity.tasks[0]?.status === 'completed' &&
    named(activity.tasks[0].taskId) &&
    activity.tasks[0].target === i.target &&
    pr?.status === 'merged' &&
    sha(pr.mergeCommit) &&
    Number.isSafeInteger(pr.number) &&
    pr.number > 0 &&
    [
      activity.lastActivityAt,
      activity.commitAt,
      activity.tasks[0].updatedAt,
      pr.mergedAt,
      pr.updatedAt,
    ].every(
      date => Date.parse(plan.observedAt) - Date.parse(date) >= 7 * 86400000
    )
  );
}

// A fresh plan changes only its reporting envelope.
function evidence({ plan, ...facts }) {
  const copy = { ...plan };
  for (const key of ['runId', 'observedAt', 'finishedAt']) delete copy[key];
  return { ...facts, plan: copy };
}

// Fixture data only. No CLI, live adapter, persistent approvals or command dispatch.
// Any live executor requires independent security review. Destructive integration
// tests require separate explicit approval for each disposable target.
// Each request pairs a proposal snapshot with a simulated human decision.
// git.registrations models independently refreshed observations at time now.
// Carry the returned git state forward for retries, refreshing registrations
// after reconciliation. failureAt is the zero-based simulated command index.
export function simulateCleanup({
  enabled = false,
  now,
  git: initial,
  requests,
  failureAt,
  reconciled = false,
}) {
  const git = globalThis.structuredClone(initial);
  const commands = [];
  const checks = [];
  const interrupted = git.interrupted;
  const pending =
    interrupted &&
    ((interrupted.reconciled !== true && reconciled !== true) ||
      !requests.length ||
      requests.some(
        r =>
          !(Date.parse(r.snapshot?.plan?.observedAt) > interrupted.at) ||
          interrupted.runIds.includes(r.snapshot?.plan?.runId)
      ));

  for (const { snapshot, approval } of requests) {
    const { identity, operation } = snapshot?.plan ?? {};
    const id = identity?.id ?? 'unknown';
    if (checks.some(c => c.status !== 'ready') || pending) {
      checks.push({
        id,
        status: 'blocked',
        required: true,
        reason: 'Stopped. Reconcile and refresh approvals before retrying.',
      });
      continue;
    }
    if (!identity || snapshot.plan.pathStatus === 'missing') {
      checks.push({
        id,
        status: 'blocked',
        required: true,
        reason: 'Missing target or registration requires manual review',
      });
      continue;
    }
    const index = git.registrations.findIndex(
      r => r?.plan?.identity?.checkout === identity.checkout
    );
    const observed = Date.parse(snapshot.plan.observedAt);
    if (
      enabled !== true ||
      approval?.approved !== true ||
      !equal(snapshot, approval.snapshot) ||
      !Number.isSafeInteger(now) ||
      !(observed <= now && now - observed <= 60000) ||
      !equal(operation, ['git', 'worktree', 'remove', '--', identity.checkout])
    ) {
      checks.push({
        id,
        status: 'blocked',
        required: true,
        reason: 'Simulation disabled or exact fresh approval missing',
      });
      continue;
    }
    const current = git.registrations[index];
    if (
      !current ||
      git.registrations.filter(
        r => r?.plan?.identity?.checkout === identity.checkout
      ).length !== 1 ||
      !eligible(snapshot) ||
      !named(snapshot.plan.runId) ||
      !named(current.plan.runId) ||
      current.plan.runId === snapshot.plan.runId ||
      Date.parse(current.plan.observedAt) !== now ||
      !equal(evidence(snapshot), evidence(current))
    ) {
      checks.push({
        id,
        status: 'blocked',
        required: true,
        reason:
          'Uncertain or changed snapshot. Reconcile and request new approval.',
      });
      continue;
    }
    commands.push(operation);
    if (failureAt === commands.length - 1) {
      git.interrupted = {
        at: now,
        runIds: requests.map(r => r.snapshot?.plan?.runId),
      };
      checks.push({
        id,
        status: 'failed',
        required: true,
        reason: 'Simulated Git failure. Reconcile before retrying.',
      });
      continue;
    }
    git.registrations.splice(index, 1);
    checks.push({
      id,
      status: 'ready',
      required: true,
      reason: 'Simulated removal',
    });
  }
  if (interrupted && !pending && checks.every(c => c.status === 'ready')) {
    // Keep the failure timestamp and revoked IDs even after a subset succeeds.
    interrupted.reconciled = true;
  }
  return createReport({ stage: 'cleanup-simulation', git, commands, checks });
}
