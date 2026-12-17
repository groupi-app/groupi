import { pathToFileURL } from 'node:url';
import { managedStatus } from './managed.mjs';
import process from 'node:process';
// Manual observation adapter. Normalized input from a supervising parent is
// evidence only. Never subscribe, poll, execute fork code or grant authority.
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { createReport, printReport } from './report.mjs';
import { shaPattern } from './base.mjs';
import { withLock, readState, writeState } from './state.mjs';
const repository = 'groupi-app/groupi';
function requireValid(ok) {
  if (!ok) throw Error();
}
const sha = v => typeof v === 'string' && shaPattern.test(v);
export const label = v =>
  typeof v === 'string' &&
  /^[a-zA-Z0-9_-]{1,128}$/.test(v) &&
  !/gh[pousr]_|github_pat_|bearer|password|secret|token|xox[baprs]-|sk-|[a-z0-9]{40}/i.test(
    v
  );
const time = v =>
  new Date(v).toISOString() === v && Date.parse(v) <= Date.now();
function event({ id, kind, status, head, check, cause }) {
  requireValid(
    label(id) &&
      sha(head) &&
      [check, cause].every(v => v === undefined || label(v))
  );
  requireValid(
    ['review', 'comment', 'check', 'conflict', 'queue'].includes(kind) &&
      [
        'failed',
        'passed',
        'pending',
        'requested',
        'approved',
        'removed',
        'received',
      ].includes(status)
  );
  return { id, kind, status, head, check, cause };
}
function snapshot(pr, s) {
  const {
    head,
    base,
    owner,
    taskId,
    authorized,
    draft,
    fork,
    state,
    observedAt,
  } = s;
  requireValid(
    s.repository === repository &&
      s.pr === pr &&
      sha(head) &&
      sha(base) &&
      label(owner) &&
      label(taskId) &&
      time(observedAt)
  );
  requireValid(
    [authorized, draft, fork].every(v => typeof v === 'boolean') &&
      ['open', 'closed', 'merged'].includes(state)
  );
  const native = {
    state: s.native?.state ?? 'unknown',
    manualResume: s.native?.manualResume === true,
    lastSync: s.native?.lastSync ?? null,
  };
  requireValid(
    ['active', 'paused', 'stopped', 'unknown'].includes(native.state) &&
      (native.lastSync === null ||
        (time(native.lastSync) && native.lastSync <= observedAt))
  );
  const connection = s.connection ?? 'online';
  requireValid(
    ['online', 'sleeping', 'offline', 'expired', 'failed'].includes(connection)
  );
  for (const field of ['commentWakes', 'readFailures']) {
    const count = s.native?.[field] ?? 0;
    requireValid(Number.isSafeInteger(count) && count >= 0);
    native[field] = count;
  }
  const integrationSha = state === 'merged' ? (s.integrationSha ?? null) : null;
  requireValid(integrationSha === null || sha(integrationSha));
  const postMergeAuthorized =
    state === 'merged' && authorized && s.postMergeAuthorized === true;
  const evidence = [];
  if (postMergeAuthorized) {
    for (const item of s.evidence ?? []) {
      const { provider, status } = item;
      requireValid(
        ['github', 'vercel', 'staging', 'backend'].includes(provider) &&
          sha(item.sha) &&
          ['passed', 'failed', 'pending'].includes(status)
      );
      if (item.sha === integrationSha) {
        requireValid(!evidence.some(e => e.provider === provider));
        evidence.push({ provider, status, sha: item.sha });
      }
    }
  }
  const events = s.events.map(event).filter(e => e.head === head);
  return {
    repository,
    pr,
    head,
    base,
    owner,
    taskId,
    authorized,
    draft,
    fork,
    state,
    observedAt,
    native,
    connection,
    events,
    integrationSha,
    postMergeAuthorized,
    evidence,
  };
}
function reconcile(last, s) {
  const reopened = last?.snapshot.state === 'closed' && s.state === 'open';
  const changed =
    reopened ||
    last?.snapshot.head !== s.head ||
    last?.snapshot.base !== s.base;
  if (last) {
    if (last.snapshot.state === 'merged') {
      requireValid(
        s.state === 'merged' &&
          (!last.snapshot.integrationSha ||
            s.integrationSha === last.snapshot.integrationSha)
      );
    }
    requireValid(
      (reopened ||
        (last.snapshot.owner === s.owner &&
          last.snapshot.taskId === s.taskId)) &&
        last.snapshot.observedAt <= s.observedAt
    );
    if (last.snapshot.observedAt === s.observedAt)
      requireValid(JSON.stringify(last.snapshot) === JSON.stringify(s));
  }
  let hold = last?.hold ?? null;
  if (['paused', 'stopped'].includes(s.native.state)) hold = s.native.state;
  if (
    hold &&
    s.connection === 'online' &&
    s.native.state === 'active' &&
    s.native.manualResume &&
    s.native.lastSync > last.snapshot.observedAt
  )
    hold = null;
  const events = changed ? [] : last.events;
  const seen = changed ? new Set() : last.seen;
  const newEvents = [];
  for (const e of s.events) {
    const key = JSON.stringify(e);
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(e);
    newEvents.push(e);
  }
  return {
    snapshot: s,
    hold,
    seen,
    generation: (last?.generation ?? 0) + Number(changed),
    events,
    newEvents,
  };
}
function observe(pr, input, action) {
  const name = 'watches/groupi-app-groupi-' + pr;
  function read() {
    const data = readState(name + '.json') ?? { schemaVersion: 1, history: [] };
    requireValid(data.schemaVersion === 1 && Array.isArray(data.history));
    let last;
    for (const entry of data.history)
      last = reconcile(last, snapshot(pr, entry));
    if (action === 'status' || !input) return { ...last, newEvents: [] };
    let s = snapshot(pr, input);
    // Failed reads have no fresh GitHub facts. Only advance health.
    if (s.connection !== 'online') {
      if (last) {
        const { owner, taskId, authorized, observedAt, connection } = s;
        s = {
          ...last.snapshot,
          native: ['paused', 'stopped'].includes(s.native.state)
            ? s.native
            : last.snapshot.native,
          owner,
          taskId,
          authorized,
          observedAt,
          connection,
          events: [],
        };
      } else {
        requireValid(s.state === 'open');
        s.events = [];
      }
    }
    const next = reconcile(last, s);
    if (action === 'observe') {
      requireValid(s.authorized);
      if (last?.snapshot.observedAt !== s.observedAt)
        writeState(name + '.json', {
          schemaVersion: 1,
          history: [...data.history, s],
        });
    }
    return next;
  }
  return action === 'observe' ? withLock(name, read) : read();
}
function coverage(s, hold) {
  if (s.connection !== 'online') return s.connection;
  if (s.state !== 'open') return 'released';
  if (hold) return hold;
  if (!s.authorized) return 'unauthorized';

  const n = s.native;
  if (n.commentWakes >= 10 || n.readFailures >= 8) return 'exhausted';
  if (n.readFailures) return 'failed';
  if (n.state !== 'active' || !n.lastSync) return 'unverified';
  return Date.now() - Date.parse(n.lastSync) > 120000 ? 'stale' : 'healthy';
}
export function withCurrentWatch(pr, fn) {
  return withLock('watches/groupi-app-groupi-' + pr, () => {
    const { snapshot: s, hold } = observe(pr, null, 'status');
    requireValid(s && !s.fork && coverage(s, hold) === 'healthy');
    return fn(s);
  });
}
async function main() {
  const action = process.argv[2];
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: { pr: { type: 'string' }, json: { type: 'boolean' } },
  });
  const pr = Number(values.pr);
  requireValid(
    Number.isSafeInteger(pr) &&
      pr > 0 &&
      String(pr) === values.pr &&
      ['plan', 'observe', 'status'].includes(action)
  );
  const raw =
    action === 'status' || process.stdin.isTTY
      ? ''
      : (await text(process.stdin)).trim();
  const input = raw ? JSON.parse(raw) : null;
  requireValid((!raw && action !== 'observe') || !!input);
  const {
    snapshot: s,
    hold,
    generation,
    events,
    newEvents,
  } = observe(pr, input, action);
  const managed = managedStatus(pr);
  if (!s)
    return createReport({
      stage: 'watch',
      watch: {
        repository,
        pr,
        mode: 'observe',
        managed,
        eligible: null,
        health: 'unverified',
        owner: null,
        nextCheck: null,
      },
      newEvents: [],
      checks: [
        {
          id: 'coverage',
          required: true,
          status: 'unverified',
          reason:
            'Supply a current authorized observation. Check the Watch control under Linked items on the parent T3 thread.',
        },
      ],
    });
  const eligible = s.authorized && s.state === 'open';
  const health = coverage(s, hold);
  const released = s.state !== 'open';
  const covered = health === 'healthy' || health === 'released';
  const integration = s.postMergeAuthorized
    ? {
        github: 'unknown',
        vercel: 'unknown',
        staging: 'unknown',
        backend: 'unknown',
      }
    : null;
  for (const item of s.evidence) {
    integration[item.provider] = item.status;
  }
  const checks = Object.entries(integration ?? {}).map(([id, status]) => ({
    id,
    status:
      status === 'passed'
        ? 'ready'
        : status === 'failed'
          ? 'failed'
          : 'unverified',
    required: true,
    reason: 'Integration revision evidence ' + status,
  }));
  const nextCheck =
    !released && covered
      ? new Date(Date.parse(s.native.lastSync) + 120000).toISOString()
      : null;
  const watch = {
    ...s,
    generation,
    events,
    managed,
    released,
    integration,
    mode: 'observe',
    eligible,
    health,
    expected: eligible ? 'parent-native' : 'none',
    hold,
    nextCheck,
  };
  const reason =
    health === 'released'
      ? 'PR watch released.'
      : covered
        ? 'Observed native coverage.'
        : 'Check the Watch control under Linked items on the parent T3 thread. Respect existing stops.';
  return createReport({
    stage: 'watch',
    taskId: s.taskId,
    watch,
    newEvents: action === 'observe' ? newEvents : [],
    checks: [
      {
        id: 'coverage',
        required: true,
        status: covered ? 'ready' : 'unverified',
        reason: [
          `PR #${pr} (${s.owner})`,
          'Managed pause ' + (managed.pause?.scope ?? 'none'),
          watch.expected,
          s.native.state,
          health,
          'Last sync ' + (s.native.lastSync ?? 'unknown'),
          'Next check ' + (nextCheck ?? 'none'),
          reason,
        ].join('. '),
      },
      ...checks,
    ],
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    printReport(await main());
  } catch {
    printReport(
      createReport({
        stage: 'watch',
        checks: [
          {
            id: 'watch',
            status: 'blocked',
            required: true,
            reason:
              'Verify PR identity, coordinator, snapshot order and private watch state.',
          },
        ],
      })
    );
  }
