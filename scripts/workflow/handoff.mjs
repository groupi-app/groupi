import console from 'node:console';
import process from 'node:process';
import { createHash, randomUUID } from 'node:crypto';
import { text } from 'node:stream/consumers';
import { hostname } from 'node:os';
import { parseArgs } from 'node:util';
import { git, shaPattern } from './base.mjs';
import { readiness } from './readiness.mjs';
import { verify } from './verify.mjs';
import { createReport, printReport } from './report.mjs';
import { readState, writeState, withLock, listState } from './state.mjs';

function requireValid(ok) {
  if (!ok) throw Error();
}
const id = value =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
function fields(value, keys) {
  requireValid(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every(k => keys.includes(k))
  );
}
const safe = value =>
  typeof value === 'string' &&
  !/gh[pousr]_|github_pat_|bearer|password|api[_-]?key|secret|token|private key|xox[baprs]-|\bsk-|[a-z0-9]{40,}/i.test(
    value
  );
const summary = value =>
  safe(value) && /^[a-z0-9#][a-z0-9., /_#()-]{0,159}$/i.test(value);
const summaries = items =>
  Array.isArray(items) && items.length <= 40 && items.every(summary);
const number = value => Number.isSafeInteger(value) && value > 0;
function validate(input) {
  fields(input, [
    'owner',
    'issue',
    'pr',
    'target',
    'status',
    'objective',
    'decisions',
    'acceptance',
    'blockers',
    'nextAction',
    'assignments',
    'approvals',
    'previousId',
  ]);
  requireValid(
    id(input.owner) &&
      safe(input.owner) &&
      number(input.issue) &&
      (input.pr === null || number(input.pr)) &&
      ['test', 'main', 'develop'].includes(input.target) &&
      ['active', 'waiting', 'completed'].includes(input.status)
  );
  requireValid(
    summary(input.objective) &&
      summary(input.nextAction) &&
      [input.decisions, input.acceptance, input.blockers].every(summaries)
  );
  requireValid(
    Array.isArray(input.assignments) && input.assignments.length <= 40
  );
  for (const assignment of input.assignments) {
    fields(assignment, [
      'scope',
      'owner',
      'criteria',
      'changes',
      'checks',
      'unknowns',
    ]);
    const { scope, owner, criteria, changes, checks, unknowns } = assignment;
    requireValid(
      safe(scope) &&
        id(owner) &&
        safe(owner) &&
        [criteria, changes, checks, unknowns].every(summaries) &&
        criteria.length
    );
  }
  validateReferences(input.approvals);
}
const referenceKeys = [
  'reference',
  'scope',
  'target',
  'constraints',
  'head',
  'expiresAt',
  'revoked',
];
function validateReferences(refs) {
  requireValid(
    Array.isArray(refs) &&
      refs.length <= 40 &&
      new Set(refs.map(r => r.reference)).size === refs.length
  );
  for (const r of refs) {
    fields(r, referenceKeys);
    requireValid(
      [r.reference, r.scope, r.target].every(v => id(v) && safe(v)) &&
        summary(r.constraints) &&
        shaPattern.test(r.head) &&
        typeof r.head === 'string' &&
        new Date(r.expiresAt).toISOString() === r.expiresAt &&
        typeof r.revoked === 'boolean'
    );
  }
}
// Caller observations are advisory only. Never turn a local match into a grant.
function compareReferences(milestone, observations, identity, stale) {
  validateReferences(observations);
  const references = milestone.approvals.map(original => {
    const { reference } = original;
    const observed = observations.find(r => r.reference === reference);
    if (original.revoked || observed?.revoked)
      return { reference, status: 'revoked' };
    if (
      [original, observed].some(r => r && Date.parse(r.expiresAt) <= Date.now())
    )
      return { reference, status: 'expired' };
    if (stale || original.head !== identity.head)
      return { reference, status: 'stale' };
    if (!observed) return { reference, status: 'unverified' };
    return {
      reference,
      status: referenceKeys.every(key => observed[key] === original[key])
        ? 'matched'
        : 'changed',
    };
  });
  return { granted: false, requiresOriginalAndToolApproval: true, references };
}
const checksum = value =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dir = task => 'tasks/' + task + '/handoffs/';
function current(task) {
  const pointer = readState(dir(task) + 'current.json');
  if (pointer === null) return null;
  requireValid(pointer.schemaVersion === 1 && id(pointer.id));
  const m = readState(dir(task) + pointer.id + '.json');
  requireValid(
    checksum(m) === pointer.checksum &&
      m.schemaVersion === 1 &&
      m.id === pointer.id &&
      m.taskId === task
  );
  return m;
}
function inspect(task, target) {
  requireValid(
    /^(https:\/\/github\.com\/|git@github\.com:)groupi-app\/groupi(\.git)?$/i.test(
      git(process.cwd(), 'remote', 'get-url', 'origin').trim()
    )
  );
  const result = readiness({ task, target, inspect: true }, verify);
  const { checkout, commonDir, branch, head, base } = result.identity;
  requireValid(
    checkout === process.cwd() &&
      commonDir &&
      shaPattern.test(head) &&
      shaPattern.test(base)
  );
  const host = hostname();
  const checkoutId = createHash('sha256')
    .update(JSON.stringify([host, commonDir, checkout]))
    .digest('hex');
  return {
    identity: {
      host,
      repository: 'groupi-app/groupi',
      checkoutId,
      checkout,
      commonDir,
      branch: branch || null,
      head,
      base,
    },
    readiness: {
      openGates: result.openGates,
      verificationId: result.standard,
      approval: result.approval,
      locallyVerified: result.progress.locallyVerified,
    },
  };
}
function validateClaims(input, last, task, identity) {
  const scopes = [];
  requireValid(input.previousId === last?.id);
  if (last)
    requireValid(
      ['owner', 'issue', 'target'].every(k => last[k] === input[k]) &&
        (!last.pr || last.pr === input.pr)
    );
  // New scope requires a new reference. Revocation only moves in one direction.
  for (const original of last?.approvals ?? []) {
    const next = input.approvals.find(r => r.reference === original.reference);
    requireValid(
      next &&
        referenceKeys.every(
          key =>
            next[key] === original[key] || (key === 'revoked' && next.revoked)
        )
    );
  }
  for (const other of listState('tasks')) {
    if (other === task) continue;
    const claim = current(other);
    if (!claim || claim.status === 'completed') continue;
    if (claim.identity.checkoutId === identity.checkoutId)
      scopes.push(...claim.assignments.map(a => a.scope.toLowerCase() + '/'));
    requireValid(
      claim.issue !== input.issue && (!input.pr || input.pr !== claim.pr)
    );
  }
  for (const { scope } of input.assignments) {
    requireValid(
      scope
        .split('/')
        .every(
          part => /^[a-zA-Z0-9_.-]+$/.test(part) && !['.', '..'].includes(part)
        )
    );
    const path = scope.toLowerCase() + '/';
    requireValid(!scopes.some(p => path.startsWith(p) || p.startsWith(path)));
    scopes.push(path);
  }
}
function handoff(action, task, input, observations = []) {
  if (input !== null) validate(input);
  const last = current(task);
  if (action === 'update') requireValid(input.previousId === last?.id);

  const { identity, readiness } = inspect(task, input?.target ?? last.target);
  if (last)
    requireValid(
      last.identity.checkoutId === identity.checkoutId &&
        last.identity.branch === identity.branch
    );
  let milestone = last;
  if (action === 'update') {
    withLock('handoff', () => {
      validateClaims(input, current(task), task, identity);
      requireValid(
        git(identity.checkout, 'rev-parse', 'HEAD').trim() === identity.head &&
          (git(identity.checkout, 'branch', '--show-current').trim() ||
            null) === identity.branch
      );
      milestone = {
        ...input,
        schemaVersion: 1,
        id: randomUUID(),
        taskId: task,
        identity,
        verificationId: readiness.verificationId,
        updatedAt: new Date().toISOString(),
      };
      const { checkoutId, branch, head } = identity;
      const { target, status, updatedAt, issue, verificationId } = milestone;
      writeState(dir(task) + milestone.id + '.json', milestone);
      writeState('tasks/' + task + '/association.json', {
        schemaVersion: 1,
        taskId: task,
        checkoutId,
        branch,
        head,
        target,
        status,
        updatedAt,
        issue,
        verificationId,
      });
      writeState(dir(task) + 'current.json', {
        schemaVersion: 1,
        id: milestone.id,
        checksum: checksum(milestone),
      });
    });
  }
  const stale =
    identity.head !== milestone.identity.head ||
    identity.base !== milestone.identity.base;
  const authority = compareReferences(milestone, observations, identity, stale);
  const checks = [
    { id: 'milestone', status: 'ready', reason: milestone.nextAction },
  ];
  if (stale)
    checks.push({
      id: 'revision',
      status: 'blocked',
      required: true,
      reason:
        'Revision changed. Review current evidence and record another milestone.',
    });
  return createReport({
    stage: 'handoff',
    taskId: task,
    identity,
    milestone,
    readiness,
    authority,
    checks,
  });
}
try {
  const action = process.argv[2];
  const {
    values: { task, review },
  } = parseArgs({
    args: process.argv.slice(3),
    options: {
      review: { type: 'boolean' },
      task: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  requireValid(['show', 'update'].includes(action) && id(task));
  const input =
    action === 'update' ? JSON.parse(await text(process.stdin)) : null;
  requireValid(safe(task) && (!review || action === 'show'));
  const result =
    action === 'update'
      ? handoff(action, task, input)
      : handoff(
          action,
          task,
          null,
          review ? JSON.parse(await text(process.stdin)) : []
        );
  if (!process.argv.includes('--json'))
    console.log(
      JSON.stringify(result.milestone, null, 2),
      result.readiness,
      result.authority
    );
  printReport(result);
} catch {
  printReport(
    createReport({
      stage: 'handoff',
      checks: [
        {
          id: 'handoff',
          status: 'blocked',
          required: true,
          reason:
            'Review task, checkout, ownership, input and local state before retrying',
        },
      ],
    })
  );
}
