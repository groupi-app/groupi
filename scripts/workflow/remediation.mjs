import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { label, withCurrentWatch } from './watch.mjs';
import { withLock } from './state.mjs';
import { append, history, managedStatus } from './managed.mjs';
import { createReport, printReport } from './report.mjs';

function requireValid(ok) {
  if (!ok) throw Error();
}
function report(reason, metadata = {}, status = 'ready') {
  return createReport({
    stage: 'remediation',
    simulationOnly: true,
    ...metadata,
    checks: [{ id: 'managed', required: true, status, reason }],
  });
}
function current(input, fn) {
  const { pr, owner, taskId, head, base, revoked, expiresAt } = input;
  requireValid(
    typeof expiresAt === 'string' &&
      new Date(expiresAt).toISOString() === expiresAt &&
      Date.parse(expiresAt) > Date.now()
  );
  requireValid(Number.isSafeInteger(pr) && pr > 0 && revoked === false);
  return withCurrentWatch(pr, s => {
    requireValid(
      s.owner === owner &&
        s.taskId === taskId &&
        s.head === head &&
        s.base === base
    );
    return fn(s);
  });
}
const stages = ['manual', 'observe', 'notify', 'assist', 'bounded', 'evaluate'];
function simulate(input, s, entries, entry) {
  const { action, workflow, stage, proof, authority } = input;
  const { pr, owner, head, base, taskId } = s;
  requireValid(label(workflow));
  const scopes = ['all', 'pr:' + pr, 'workflow:' + workflow];
  const activity = entries.filter(
    e => scopes.includes(e.scope) || e.taskId === taskId
  );
  const { pause, workflows } = managedStatus(pr, entries);
  const held = pause ?? workflows.find(e => scopes.includes(e.scope));
  const last = activity.findLast(
    e =>
      e.action === 'activate' ||
      (e.command === 'pause' && e.reason === 'incident')
  );
  const mode = last?.stage ?? 'manual';
  if (action === 'status')
    return report('Simulation mode ' + mode, { mode, held, activity });
  if (held) return report('Paused ' + held.scope, { held, mode }, 'blocked');
  const resumed = activity.findLast(e => e.command === 'resume');
  requireValid(
    !resumed || (s.observedAt > resumed.at && s.native.lastSync > resumed.at)
  );
  Object.assign(entry, { action, workflow, pr, owner, head, base, taskId });
  if (mode !== 'manual')
    requireValid(
      last.workflow === workflow &&
        last.pr === pr &&
        last.owner === owner &&
        last.base === base
    );
  if (action === 'activate') {
    requireValid(
      stage === stages[stages.indexOf(mode) + 1] &&
        stage &&
        authority === 'activate-' + stage
    );
    const required = [
      'noDuplicates',
      'noUnauthorized',
      'pauseVerified',
      'reconciled',
    ];
    requireValid(required.every(k => proof?.[k] === true));
    entry.stage = stage;
    entry.evidence = required;
    append(entries, entry);
    return report('Simulation mode ' + stage, { mode: stage, entry });
  }
  const { job, step, cause, ciRetries, id, result } = input;
  requireValid(
    [job, step, cause, id, result].every(label) &&
      Number.isSafeInteger(ciRetries) &&
      ciRetries >= 0
  );
  const fingerprint = [job, step, cause].join(':').toLowerCase();
  const prior = activity.filter(
    e => e.taskId === taskId && e.fingerprint === fingerprint
  );
  Object.assign(entry, { fingerprint, ciRetries, id, result });
  function stop(message) {
    entry.blocked = message;
    append(entries, entry);
    return report(message, { entry, mode }, 'blocked');
  }
  const limits = {
    retry: 2,
    repair: 3,
    push: 2,
    merge: 1,
    reply: Infinity,
    resolve: Infinity,
  };
  requireValid(typeof action === 'string' && Object.hasOwn(limits, action));
  if (
    mode !== 'bounded' ||
    authority !== action ||
    input.access !== true ||
    input.inScope !== true
  )
    return stop('Check stage, authority, access and scope.');
  if (action === 'merge' && (s.draft || input.requirementsMet !== true))
    return stop('Verify readiness and protections.');
  if (action === 'retry' && input.transient !== true)
    return stop('Confirm transient infrastructure failure.');
  if (activity.some(e => e.taskId === taskId && e.id === id && !e.blocked))
    return stop('Duplicate action.');
  if (prior.some(e => e.repeated))
    return stop('Repeated failure needs manual review.');
  if (prior.some(e => e.ciRetries > ciRetries))
    return stop('Reconcile CI retry count.');
  const completed = prior.filter(e => !e.blocked);
  if (completed.some(e => e.result.toLowerCase() === result.toLowerCase())) {
    entry.repeated = true;
    return stop('Repeated failure needs manual review.');
  }
  const used =
    completed.filter(e => e.action === action).length +
    (action === 'retry' ? ciRetries : 0);
  if (used >= limits[action]) return stop('Budget exhausted.');
  append(entries, entry);
  return report('Simulated ' + action, {
    entry,
    mode,
    remaining: Number.isFinite(limits[action])
      ? limits[action] - used - 1
      : null,
  });
}
async function main() {
  const command = process.argv[2];
  const { values: v } = parseArgs({
    args: process.argv.slice(3),
    options: {
      pr: { type: 'string' },
      workflow: { type: 'string' },
      all: { type: 'boolean' },
      json: { type: 'boolean' },
    },
  });
  requireValid(!process.stdin.isTTY);
  const input = JSON.parse(await text(process.stdin));
  const { actor, reason } = input;
  requireValid(label(actor) && label(reason));
  return withLock('watches/managed', () => {
    const entries = history();
    const entry = {
      command,
      actor,
      reason,
      at: new Date().toISOString(),
      nextEligibleRun: null,
    };
    if (command === 'simulate') {
      requireValid(v.pr === undefined && v.workflow === undefined && !v.all);
      return current(input, s => simulate(input, s, entries, entry));
    }
    requireValid(
      ['pause', 'resume'].includes(command) &&
        [v.pr, v.workflow, v.all].filter(x => x !== undefined).length === 1
    );
    if (v.all) entry.scope = 'all';
    else if (label(v.workflow)) entry.scope = 'workflow:' + v.workflow;
    else {
      requireValid(
        Number.isSafeInteger(Number(v.pr)) &&
          Number(v.pr) > 0 &&
          String(Number(v.pr)) === v.pr
      );
      entry.scope = 'pr:' + v.pr;
    }
    const pr = Number(v.pr ?? input.pr);
    if (command === 'resume')
      current(input, s => {
        const { pause, workflows } = managedStatus(pr, entries);
        const hold = pause ?? workflows.find(w => w.scope === entry.scope);
        requireValid(
          input.authority === 'resume-' + entry.scope &&
            pr === s.pr &&
            (!v.workflow || v.workflow === input.workflow) &&
            hold?.scope === entry.scope &&
            !!hold.holdId &&
            hold.holdId === input.holdId &&
            s.observedAt > hold.at &&
            s.native.lastSync > hold.at
        );
        Object.assign(entry, {
          holdId: hold.holdId,
          pr,
          owner: s.owner,
          taskId: s.taskId,
          head: s.head,
          base: s.base,
        });
        append(entries, entry);
      });
    else {
      entry.holdId = randomUUID();
      append(entries, entry);
    }
    const managed = managedStatus(pr, [...entries, entry]);
    return report(command + ' ' + entry.scope + '. ' + managed.nativeControl, {
      entry,
      managed,
    });
  });
}
try {
  printReport(await main());
} catch {
  printReport(
    report(
      'Verify scope, private state, current authorized owner, revision and fresh native observation. Respect global holds.',
      {},
      'blocked'
    )
  );
}
