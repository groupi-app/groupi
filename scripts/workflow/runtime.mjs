import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { readState, writeState, withLock } from './state.mjs';
import { git } from './base.mjs';
import { createReport, printReport } from './report.mjs';

// Never inspect argv or environment. User-managed listeners have no trusted
// source or backend attestation, even when their cwd matches HEAD.
function listener(port) {
  const read = (cmd, ...args) =>
    execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  try {
    const pids = read('lsof', '-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t');
    if (!/^[1-9]\d*$/.test(pids)) return null;
    const cwd = realpathSync(
      read('lsof', '-a', '-p', pids, '-d', 'cwd', '-Fn')
        .split('\n')
        .find(line => line.startsWith('n'))
        .slice(1)
    );
    return {
      pid: Number(pids),
      cwd,
      started: read('ps', '-p', pids, '-o', 'lstart='),
      executable: read('ps', '-p', pids, '-o', 'comm='),
      owner: read('ps', '-p', pids, '-o', 'uid='),
    };
  } catch {
    return null;
  }
}

function leasePath(checkout) {
  return (
    'runtimes/' + createHash('sha256').update(checkout).digest('hex') + '.json'
  );
}

// withLock requires synchronous effects throughout the transaction.
function locked(checkout, run) {
  const path = leasePath(checkout);
  return withLock(path, () =>
    run({ current: readState(path), save: value => writeState(path, value) })
  );
}

export function runtimeStatus(args, cwd = process.cwd()) {
  const startedAt = new Date().toISOString();
  const [action, flag, value, ...extra] = args.filter(
    arg => !['--json', '--quiet', '--explain'].includes(arg)
  );
  let port = flag === undefined ? 3000 : Number(value);
  let runtime = null,
    identity = {},
    reason = 'Use status [--port 1..65535]',
    status = 'blocked';
  try {
    identity = {
      checkout: realpathSync(git(cwd, 'rev-parse', '--show-toplevel').trim()),
      head: git(cwd, 'rev-parse', '--verify', 'HEAD').trim(),
    };
    if (action === 'start' || action === 'stop')
      reason =
        'Runtime changes disabled pending reviewed policy, launch profile and authorization';
    else if (
      action === 'status' &&
      !extra.length &&
      (flag === undefined || flag === '--port') &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65535
    ) {
      const lease = readState(leasePath(identity.checkout));
      const recorded = lease && {
        id: lease.id,
        checkout: lease.checkout,
        port: lease.port,
        source: lease.source,
        backend: lease.backend,
        owner: lease.owner,
        ownership: lease.ownership,
        consumers: lease.consumers,
        expires: lease.expires,
        stopped: lease.stopped,
        diagnostic: lease.diagnostic,
        process: {
          pid: lease.process?.pid,
          started: lease.process?.started,
          executable: lease.process?.executable,
          cwd: lease.process?.cwd,
        },
      };
      if (
        recorded &&
        (recorded.checkout !== identity.checkout ||
          !Number.isInteger(recorded.port) ||
          recorded.port < 1 ||
          recorded.port > 65535)
      )
        throw Error();
      if (recorded && !flag) port = recorded.port;
      const observed = listener(port);
      runtime = {
        recorded,
        port,
        process: observed,
        ownership: observed ? 'borrowed' : 'unknown',
        source: null,
        backend: null,
        consumers: null,
      };
      reason =
        (observed
          ? 'Borrowed listener ' + JSON.stringify(observed)
          : 'No unique verified listener') +
        ' on port ' +
        port +
        '. Source, backend and consumers unverified' +
        (recorded ? ' | Recorded lease ' + JSON.stringify(recorded) : '');
    }
  } catch {
    status = 'error';
    reason = 'Checkout identity or local lease unavailable';
  }
  return createReport({
    stage: 'runtime',
    startedAt,
    identity,
    runtime,
    checks: [
      {
        id: 'runtime',
        required: true,
        status,
        reason,
        affectedWork: 'Local verification',
        nextAction:
          'Verify isolated checkout, process, backend revision and owner permissions before reuse.',
        evidenceAgeMs: 0,
      },
    ],
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  printReport(runtimeStatus(process.argv.slice(2)));

// No live adapter until launch policy is approved. A trusted host serializes
// lease updates per canonical checkout, binds atomically (null on EADDRINUSE)
// and owns independent process and deployment evidence.
function sameProcess(host, lease) {
  const live = host.inspect(lease.port);
  return (
    live?.cwd === lease.checkout &&
    Number.isSafeInteger(live.pid) &&
    live.pid > 0 &&
    ['pid', 'started', 'cwd', 'executable'].every(
      k => live[k] && live[k] === lease.process[k]
    )
  );
}

function compatible(host, lease) {
  const evidence = host.evidence(lease);
  return (
    evidence?.ready === true &&
    evidence.isolated === true &&
    evidence.source === lease.source &&
    evidence.backend === lease.backend &&
    evidence.backendRevision === lease.source &&
    sameProcess(host, lease)
  );
}

// stopIfSame must atomically target the original process handle, never a bare PID.
function release(host, store, lease) {
  const stopped =
    lease.ownership === 'temporary' &&
    !lease.consumers.length &&
    lease.expires > Date.now() &&
    sameProcess(host, lease) &&
    host.stopIfSame(lease.process) === true;
  store.save({ ...lease, stopped: Boolean(stopped) });
  return { status: stopped ? 'stopped' : 'preserved' };
}

export function manageRuntime(host, request) {
  const { action, checkout, head, backend, owner, consumer, mutations } =
    request;
  const blocked = { status: 'blocked' };
  if (
    request.authorized !== true ||
    request.reviewed !== true ||
    !checkout ||
    !head ||
    !backend ||
    !owner ||
    !consumer ||
    !Array.isArray(mutations)
  )
    return blocked;
  return (host.locked ?? locked)(checkout, store => {
    try {
      const current = store.current;
      if (current && !current.stopped) {
        if (
          current.checkout !== checkout ||
          current.source !== head ||
          current.backend !== backend ||
          current.owner !== owner ||
          !(current.expires > Date.now()) ||
          !mutations.every(m => current.mutations.includes(m))
        )
          return blocked;
        if (action === 'start') {
          if (
            current.ownership !== 'temporary' ||
            current.diagnostic ||
            !compatible(host, current)
          )
            return blocked;
          const lease = {
            ...current,
            consumers: [...new Set([...current.consumers, consumer])],
          };
          store.save(lease);
          return {
            status: 'ready',
            url: 'http://127.0.0.1:' + lease.port,
            lease,
          };
        }
        if (current.id !== request.id || !current.consumers.includes(consumer))
          return blocked;
        if (action === 'handoff') {
          store.save({ ...current, ownership: 'review' });
          return { status: 'preserved' };
        }
        if (action === 'stop')
          return release(host, store, {
            ...current,
            consumers: current.consumers.filter(c => c !== consumer),
          });
        return blocked;
      }
      if (action !== 'start') return blocked;
      const address = '127.0.0.1';
      for (let port = 3000; port < 3100; port++) {
        const proc = host.launchWeb({ host: address, port, checkout });
        if (!proc) continue;
        const lease = {
          id: randomUUID(),
          checkout,
          source: head,
          backend,
          owner,
          consumers: [consumer],
          mutations,
          port,
          process: proc,
          ownership: 'temporary',
          expires: Date.now() + 3600000,
        };
        try {
          store.save(lease);
        } catch {
          let stopped = false;
          try {
            stopped =
              sameProcess(host, lease) && host.stopIfSame(proc) === true;
          } catch {
            // A failing host cannot confirm cleanup.
          }
          return {
            ...blocked,
            diagnostic: stopped
              ? 'Lease write failed. Temporary process stopped.'
              : 'Lease write and cleanup failed. Inspect ownership.',
          };
        }
        let diagnostic = 'Readiness unverified';
        try {
          if (compatible(host, lease)) diagnostic = null;
        } catch (error) {
          if (error.name === 'AbortError') diagnostic = 'Cancelled';
        }
        if (diagnostic) {
          release(host, store, { ...lease, consumers: [], diagnostic });
          return { ...blocked, diagnostic };
        }
        return {
          status: 'ready',
          url: 'http://' + address + ':' + port,
          lease,
        };
      }
      return blocked;
    } catch {
      return { ...blocked, diagnostic: 'Startup failed. Inspect ownership.' };
    }
  });
}
