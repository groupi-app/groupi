import console from 'node:console';
import process from 'node:process';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { snapshot } from './verify.mjs';
import { readState, withLock, writeState } from './state.mjs';
import { parseArgs } from 'node:util';
import { resolveSession } from './rex-picker.mjs';
import { createReport, printReport } from './report.mjs';
const suites = ['affected', 'convex', 'web', 'mobile', 'shared', 'all'];
const actions = [
  'quick',
  'standard',
  'pr',
  ...suites,
  'workspace',
  'changesets',
  'results',
];
const string = { type: 'string' },
  boolean = { type: 'boolean' };
function command(action, ctx, pr) {
  const args = ['--target', ctx.identity.target];
  if (pr && (action !== 'status' || !/^[1-9]\d{0,8}$/.test(pr))) throw Error();
  const cli = (name, ...rest) => [
    process.execPath,
    join(import.meta.dirname, name + '.mjs'),
    ...rest,
    '--json',
  ];
  if (action === 'doctor') return cli('doctor');
  if (action === 'workspace')
    return cli('doctor', '--backend', '--shared', '--web', '--mobile');
  if (action === 'changesets') return cli('changeset-check', ...args);
  if (ctx.taskId) args.push('--task', ctx.taskId);
  if (action === 'status')
    return cli(
      'verify',
      'pr',
      '--inspect',
      ...args,
      ...(pr ? ['--online', '--pr', pr] : [])
    );
  if (suites.includes(action))
    return cli('verify', 'standard', '--suite', action, ...args);
  if (!actions.includes(action)) throw Error();
  return cli('verify', action, ...args);
}

function inspect([bin, ...args]) {
  const r = spawnSync(bin, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 8388608,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' },
  });
  const interrupted =
    { SIGINT: 130, SIGKILL: 137, SIGTERM: 143 }[r.signal] ?? r.status;
  if ([130, 137, 143].includes(interrupted))
    return {
      checks: [
        {
          id: 'child',
          status: 'cancelled',
          reason: 'Check interrupted.',
          required: true,
        },
      ],
      openGates: ['child'],
      exitCode: 2,
      rawExit: interrupted,
    };
  const data = JSON.parse(r.stdout);
  if (data.schemaVersion !== 1 || data.exitCode !== r.status) throw Error();
  let timestamp = data.finishedAt;
  if (data.stage === 'results') {
    timestamp = null;
    if (data.evidence && /^[\da-f-]{36}$/.test(data.evidence))
      timestamp = readState(
        'tasks/' + data.taskId + '/verification/' + data.evidence + '.json'
      )?.finishedAt;
  }
  const checks = data.checks.map(({ id, status, required }) => {
    if (
      !/^[a-z0-9:_.-]{1,80}$/i.test(id) ||
      ![
        'ready',
        'warning',
        'blocked',
        'repairable',
        'unverified',
        'not-applicable',
        'error',
        'failed',
        'cancelled',
      ].includes(status)
    )
      throw Error();
    return { id, status, required: !!required, reason: id + ' ' + status };
  });
  return {
    checks,
    openGates: checks.filter(c => data.openGates.includes(c.id)).map(c => c.id),
    exitCode: r.status,
    ageMs: timestamp ? Date.now() - Date.parse(timestamp) : null,
    stale: checks.some(c => c.id === 'stale'),
    ahead: data.ahead,
    behind: data.behind,
    github: data.github,
    evidence: data.evidence ?? data.runId,
  };
}
function outcome(ctx, status, reason, metadata = {}) {
  return createReport({
    stage: 'rex',
    identity: ctx.identity,
    taskId: ctx.taskId,
    ...metadata,
    checks: [{ id: 'execution', required: true, status, reason }],
  });
}
function key(ctx, argv) {
  const { identity, fingerprint } = snapshot(ctx.identity.target);
  for (const field of ['checkout', 'commonDir', 'branch', 'head'])
    if (identity[field] !== ctx.identity[field]) throw Error();
  return (
    'rex/' +
    createHash('sha256')
      .update(JSON.stringify([ctx.identity, argv, fingerprint]))
      .digest('hex')
  );
}
function child(name, ref) {
  if (!/^rex\/[a-f0-9]{64}$/.test(name) || !/^[0-9a-f-]{36}$/.test(ref))
    throw Error();
  const req = readState(name);
  if (
    req.ref !== ref ||
    req.state !== 'running' ||
    req.identity.checkout !== process.cwd()
  )
    throw Error();
  const argv = command(req.action, req);
  if (key(req, argv) !== name) throw Error();
  const summary = inspect(argv);
  writeState('rex/' + ref + '.json', summary);
  console.log(JSON.stringify(summary));
  process.exitCode = summary.rawExit ?? summary.exitCode;
}
function launch(context, action, argv, confirm) {
  const { session, identity, taskId } = context;
  const name = key(context, argv);
  const ref = randomUUID();
  const previous = withLock(name, () => {
    const active = readState(name);
    if (confirm) {
      if (active?.ref !== confirm || active.state === 'finished') throw Error();
      if (active.state === 'running') {
        try {
          process.kill(active.pid, 0);
          throw Error();
        } catch (e) {
          if (e.code !== 'ESRCH') throw e;
        }
      }
      const resolved = { ...active, state: 'finished' };
      writeState(name, resolved);
      return resolved;
    }
    if (active && active.state !== 'finished') return active;
    writeState(name, {
      identity,
      taskId,
      action,
      session,
      ref,
      pid: process.pid,
      state: 'running',
    });
  });
  if (confirm)
    return outcome(
      context,
      'ready',
      'Operator confirmed previous request stopped. No checks launched.',
      { ref: confirm, state: 'finished' }
    );
  if (previous)
    return outcome(
      context,
      'blocked',
      'Existing request. Inspect the labeled Rex block before retrying.',
      {
        ref: previous.ref,
        state: previous.state,
        session: previous.session,
        block: previous.block,
      }
    );
  const rex = (...args) =>
    spawnSync('rex', ['--autostart=false', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const r = rex(
    'run',
    '-s',
    session,
    '--cwd',
    identity.checkout,
    '--label',
    'Groupi ' + action + ' ' + ref,
    '--focus=false',
    '--wait',
    '--keep-open',
    '--json',
    '--shell=none',
    '--',
    process.execPath,
    process.argv[1],
    '--child',
    name,
    ref
  );
  let block, window;
  try {
    const created = JSON.parse(r.stdout);
    if (
      created.block_ids.length === 1 &&
      /^block:[\w-]+$/.test(created.block_ids[0]) &&
      /^window:[\w-]+$/.test(created.window_id)
    ) {
      block = created.block_ids[0];
      window = created.window_id;
    }
  } catch {
    /* No trustworthy creation receipt. */
  }
  const summary = readState('rex/' + ref + '.json');
  const meta = {
    session,
    ref,
    block,
    window,
    rexExit: r.status,
    rawExit: block && summary ? (summary.rawExit ?? summary.exitCode) : null,
  };
  let report;
  if (block && r.status === (summary?.rawExit ?? summary?.exitCode)) {
    report = { ...context, ...summary, ...meta };
    if (r.status === 0)
      report.closed = rex('block', 'close', block).status === 0;
  } else {
    report = outcome(
      context,
      'blocked',
      'Launch uncertain. Inspect the labeled block and receipt before retrying.',
      meta
    );
    report.state = 'uncertain';
  }
  writeState(name, { ...meta, state: report.state ?? 'finished' });
  return report;
}
function main() {
  const {
    values: o,
    positionals: [action, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      client: string,
      session: string,
      cwd: string,
      json: boolean,
      'allow-rex': boolean,
      pr: string,
      'confirm-stopped': string,
    },
  });
  if (extra.length) throw Error();
  const context = resolveSession(o);
  if (context.exitCode) return context;
  if (action === 'verify-menu') return { ...context, actions };
  process.chdir(context.identity.checkout);
  const argv = command(action, context, o.pr);
  if (['status', 'results'].includes(action))
    return { ...context, ...inspect(argv) };
  if (!o['allow-rex'] && !o['confirm-stopped'])
    return outcome(
      context,
      'blocked',
      'Use native enforcement or explicitly authorize a finite Rex check.',
      { fallback: argv }
    );
  return launch(context, action, argv, o['confirm-stopped']);
}
if (process.argv[2] === '--child') {
  try {
    child(...process.argv.slice(3));
  } catch {
    console.error('Check incomplete. Inspect the request before retrying.');
    process.exitCode = 3;
  }
} else
  try {
    printReport(main());
  } catch {
    printReport(
      createReport({
        stage: 'rex',
        checks: [
          {
            id: 'session',
            status: 'blocked',
            required: true,
            reason:
              'Inspect active Rex blocks before retrying. Verify checkout and session or use the enforced native runner before launch.',
          },
        ],
      })
    );
  }
