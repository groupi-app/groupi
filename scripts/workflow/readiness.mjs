import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { git } from './base.mjs';
import { diagnose } from './doctor.mjs';

import process from 'node:process';
import { impact } from './impact.mjs';
import { createReport } from './report.mjs';

export function readiness(
  { target = 'test', kickoff, task, issue, inspect, online, pr },
  verify,
  observe
) {
  const {
    affected,
    risk,
    comparison,
    paths,
    checks: planChecks,
  } = impact({
    cwd: process.cwd(),
    target,
  });
  const web = affected.includes('web') || affected.includes('portal');
  const mobile = affected.includes('mobile');
  const scenarios = ['success', 'failure'];
  if (web || mobile || affected.includes('convex'))
    scenarios.push('permissions', 'backend');
  if (web) scenarios.push('preview', 'signed-in');
  if (mobile) scenarios.push('native');
  if (web || mobile) scenarios.push('accessibility');
  if (['high', 'critical'].includes(risk)) scenarios.push('integration');
  if (risk === 'critical') scenarios.push('execution-approval');
  const scope = { target, comparison, risk, affected, scenarios };

  const cwd = process.cwd();
  const args = { task, target };
  const doctor = diagnose(cwd, ['--pr']);
  const { identity } = doctor;
  if (
    ![issue, pr].every(n => n === undefined || /^[1-9]\d{0,8}$/.test(n)) ||
    Boolean(pr) !== Boolean(online) ||
    !['test', 'main', 'develop'].includes(target)
  )
    return createReport({
      stage: 'pr',
      checks: [
        gate('arguments', false, 'Use --issue N and pair --online with --pr N'),
      ],
    });
  if (kickoff)
    return createReport({
      ...scope,
      identity,
      taskId: task,
      stage: 'kickoff',
      checks: planChecks.filter(c => c.required),
    });
  const local = verify({ ...args, stage: inspect ? 'results' : 'standard' });
  const release = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, 'changeset-check.mjs'),
      '--json',
      '--approvals',
      '--target',
      target,
    ],
    { encoding: 'utf8' }
  );
  const notes = JSON.parse(release.stdout);
  const change = notes.comparisons[0];
  const [behind, ahead] = comparison
    ? git(
        cwd,
        'rev-list',
        '--left-right',
        '--count',
        comparison.base + '...' + identity.head
      )
        .trim()
        .split(/\s+/)
        .map(Number)
    : [null, null];
  const conflicts = !!git(cwd, 'ls-files', '-u');
  const clean = !git(cwd, 'status', '--porcelain', '--untracked-files=all');
  const remote = online ? refresh(pr) : null;
  const matches =
    !!remote &&
    remote.number === Number(pr) &&
    remote.isCrossRepository === false &&
    remote.headRefName === identity.branch &&
    remote.headRefOid === identity.head &&
    remote.baseRefName === target &&
    remote.baseRefOid === comparison?.base;
  // Only a trusted caller may provide live observations. No CLI or state-file overrides.
  const challenge = {
    ...identity,
    base: comparison?.base,
    target,
    taskId: local.taskId,
    fingerprint: local.fingerprint,
    nonce: randomUUID(),
  };
  const receipt = online && observe ? observe({ ...challenge }) : null;
  const current = verify({ ...args, stage: 'results' });
  const locallyVerified =
    local.stage === 'standard' &&
    local.target === target &&
    !local.suite &&
    !local.exitCode &&
    current.runId === local.runId &&
    ['check', 'workspace'].every(id =>
      local.checks.some(c => c.id === id && c.status === 'ready')
    );
  const implemented = !!(
    identity.branch &&
    ahead &&
    comparison.head === identity.head &&
    comparison.base === change?.base &&
    change.head === identity.head &&
    identity.branch !== target &&
    clean &&
    !conflicts
  );
  const evidence =
    implemented &&
    locallyVerified &&
    receipt &&
    Object.entries(challenge).every(([k, v]) => v != null && receipt[k] === v)
      ? receipt
      : {};
  const pair =
    evidence.backendRevision === identity.head &&
    evidence.schemaCompatible === true;
  const isolated =
    pair &&
    evidence.frontendRevision === identity.head &&
    evidence.isolated === true &&
    evidence.authorizedIdentity === true &&
    evidence.authorizedMutations === true &&
    evidence.capturedDelivery === true &&
    evidence.cleanupVerified === true;
  const proof = {
    success: evidence.success === true,
    failure: evidence.failure === true,
    permissions:
      evidence.permissions === true &&
      evidence.authorizedIdentity === true &&
      evidence.authorizedMutations === true,
    backend: pair,
    preview:
      evidence.frontendRevision === identity.head &&
      evidence.previewExercised === true,
    'signed-in': isolated && evidence.authenticatedNavigation === true,
    native:
      pair &&
      evidence.nativeBuild === identity.head &&
      evidence.deviceExercised === true,
    accessibility: evidence.accessibilityObserved === true,
    integration: evidence.integration === true,
    'execution-approval': evidence.executionApproved === true,
  };
  const acceptance = scenarios.map(id =>
    gate(
      id,
      proof[id],
      'Obtain authorized ' + id + ' evidence for this revision'
    )
  );
  const checks = [
    ...acceptance.filter(
      c => risk !== 'minimal' || !['success', 'failure'].includes(c.id)
    ),
    ...local.checks,
    ...doctor.checks.map(c => ({ ...c, id: 'pr.' + c.id })),
    ...notes.checks,
    gate(
      'changeset-approval',
      ['matched', 'not-applicable'].includes(change?.approval),
      'Confirm the exact changeset batch and source scope'
    ),
    gate('standard', locallyVerified, 'Run pnpm verify on current inputs'),
    gate(
      'branch-state',
      implemented,
      'Check branch, commit scope and resolve conflicts'
    ),
    gate(
      'base',
      behind === 0,
      'Review divergence and arrange authorized synchronization'
    ),
    gate(
      'github',
      matches,
      'Refresh with --online --pr N and confirm the same branch, head and target'
    ),
    gate('open', matches && remote.state === 'OPEN', 'Confirm an open PR'),
  ];
  const reviewReady = !createReport({ checks }).exitCode;
  const ci = remote?.statusCheckRollup;
  checks.push(
    gate(
      'mergeability',
      matches && remote.mergeable === 'MERGEABLE',
      'Confirm mergeability on GitHub'
    ),
    gate(
      'review',
      matches &&
        remote.isDraft === false &&
        remote.reviewDecision === 'APPROVED',
      'Confirm review approval and draft status'
    ),
    gate(
      'ci',
      matches &&
        remote.mergeStateStatus === 'CLEAN' &&
        Array.isArray(ci) &&
        ci.length > 0 &&
        ci.every(c =>
          c.status === 'COMPLETED'
            ? c.conclusion === 'SUCCESS'
            : c.state === 'SUCCESS'
        ),
      'Verify required checks and branch protections'
    )
  );
  const github = {
    pr,
    matches,
    mergeability: matches ? remote.mergeable : 'UNKNOWN',
  };

  const report = createReport({
    ...scope,
    stage: 'pr',
    github,
    identity: { ...identity, base: comparison?.base },
    fingerprint: local.fingerprint,
    taskId: local.taskId,
    standard: local.stage === 'standard' ? local.runId : null,
    evidence: local.evidence ?? local.runId,
    checks,
    ahead,
    behind,
    conflicts: conflicts || (matches && remote.mergeable === 'CONFLICTING'),
    clean,
    contracts: paths.filter(p =>
      /schema|contract|\/api\/|sdk|_generated/i.test(p)
    ),
    approval: change?.approval,
    changesets: change?.notes.map(n => ({
      file: n.file,
      releases: n.releases,
    })),
  });
  const progress = {
    implemented,
    locallyVerified,
    draftReady: implemented,
    reviewReady,
    mergeReady: report.exitCode === 0,
    merged: matches && remote.state === 'MERGED',
    deployed: !!identity.head && evidence.deployedRevision === identity.head,
    accepted:
      implemented &&
      locallyVerified &&
      acceptance.every(c => c.status === 'ready'),
  };
  const nextAction =
    checks.find(c => report.openGates.includes(c.id))?.nextAction ??
    (report.exitCode
      ? 'Review outstanding checks'
      : 'Obtain explicit merge authorization');
  const draft = `## Description
${identity.head} into ${target} · ${affected.join(', ') || 'repository'} · ${risk} risk

## Related Issue
${issue ? '[#' + issue + '](https://github.com/groupi-app/groupi/issues/' + issue + ')' : 'Add issue link'}

## Checklist
- [${locallyVerified ? 'x' : ' '}] Standard checks passed
- [${change?.approval === 'matched' ? 'x' : ' '}] Changeset batch matched
- [ ] Review scope, documentation and remaining gates before publication

## Testing Instructions
Check out ${identity.head} and run pnpm verify --target ${target}.
Standard verification ${locallyVerified ? 'passed' : 'incomplete'}.
Exercise ${scenarios.join(', ')}.

## Screenshots
${web || mobile ? 'Attach reviewed visuals before publishing.' : 'No UI changes identified.'}

## Additional Notes
Release impact — ${change?.affected.join(', ') || change?.exemptionReason || 'Review changesets'}
Outstanding gates — ${report.openGates.join(', ') || 'none'}
Next — ${nextAction}`;
  return { ...report, progress, nextAction, draft };
}

function gate(id, pass, action) {
  return {
    id,
    status: pass ? 'ready' : 'unverified',
    required: true,
    reason: pass ? 'Verified' : action,
    nextAction: pass ? undefined : action,
  };
}

function refresh(pr) {
  const response = spawnSync(
    'gh',
    [
      'pr',
      'view',
      pr,
      '--repo',
      'github.com/groupi-app/groupi',
      '--json',
      'number,headRefName,headRefOid,baseRefName,baseRefOid,isCrossRepository,mergeable,state,mergeStateStatus,reviewDecision,isDraft,statusCheckRollup',
    ],
    {
      encoding: 'utf8',
      timeout: 15000,
      env: { ...process.env, GH_PROMPT_DISABLED: '1' },
    }
  );
  try {
    return response.status === 0 ? JSON.parse(response.stdout) : null;
  } catch {
    return null;
  }
}
