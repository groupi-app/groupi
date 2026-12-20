import { readiness } from './readiness.mjs';
import console from 'node:console';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { diagnose } from './doctor.mjs';
import { impact } from './impact.mjs';
import { createReport, printReport } from './report.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { git } from './base.mjs';
import { listState, readState, writeState } from './state.mjs';
import { hostname } from 'node:os';

function allowed(args) {
  const result = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, 'policy.mjs'),
      '--json',
      '--no-generation',
      '--command',
      ['pnpm', ...args].join(' '),
    ],
    { encoding: 'utf8' }
  );
  return result.status === 0 && JSON.parse(result.stdout).decision === 'allow';
}

const digest = value => createHash('sha256').update(value).digest('hex');
const blocked = (id, reason) => ({
  id,
  required: true,
  status: 'blocked',
  reason,
  nextAction: reason,
});

// Only emit fixed labels. Assertion text can contain credentials or user data.
const diagnostics = [
  [/to deeply equal|toStrictEqual|toEqual\(/i, 'Deep equality mismatch'],
  [
    /to be strictly equal|toBe\(|Object\.is equality/i,
    'Strict equality mismatch',
  ],
  [/to have a length|toHaveLength\(/i, 'Unexpected length'],
  [/to contain|toContain\(/i, 'Missing expected item'],
  [/to throw|toThrow\(/i, 'Unexpected exception behavior'],
  [/snapshot .*mismatch|snapshot .*did not match/i, 'Snapshot mismatch'],
  [/timed out|ETIMEDOUT/i, 'Timeout'],
  [/ECONNRESET/, 'Connection reset'],
  [/EAI_AGAIN/, 'DNS resolution failure'],
  [/Cannot find (module|package)|ERR_MODULE_NOT_FOUND/i, 'Missing module'],
  [/TypeError:/, 'Type error'],
  [/ReferenceError:/, 'Reference error'],
  [/AssertionError:/, 'Assertion failed'],
];
function execute([id, ...args]) {
  const command = ['pnpm', ...args];
  if (args[0] !== 'exec' && !allowed(args))
    return blocked(id, 'Review missing or unapproved script');
  const attempts = [];
  for (;;) {
    const start = Date.now();
    const child = spawnSync('pnpm', args, {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, TURBO_FORCE: 'true' },
    });
    const output = (child.stdout ?? '') + (child.stderr ?? '');
    const fingerprint = digest(output);
    const kind =
      child.status === 0
        ? 'pass'
        : child.signal
          ? 'cancelled'
          : child.error
            ? 'error'
            : /AssertionError|\bFAIL\b|Tests?\s+\d+ failed/i.test(output)
              ? 'assertion'
              : /\b(ECONNRESET|ETIMEDOUT|EAI_AGAIN)\b/.test(output)
                ? 'transient'
                : 'failure';
    const diagnostic =
      kind === 'pass'
        ? undefined
        : diagnostics.find(([pattern]) => pattern.test(output))?.[1];
    const repeated = attempts.some(a => a.fingerprint === fingerprint);
    attempts.push({
      rawExit: child.status,
      diagnostic,
      kind,
      durationMs: Date.now() - start,
      fingerprint,
    });
    if (kind === 'transient' && !repeated && attempts.length < 3) continue;
    const status =
      kind === 'pass'
        ? 'ready'
        : ['error', 'cancelled'].includes(kind)
          ? kind
          : 'failed';
    return {
      id,
      required: true,
      command,
      status,
      reason:
        command.join(' ') +
        ' (' +
        kind +
        ')' +
        (diagnostic ? ' — ' + diagnostic : ''),
      ...(kind !== 'pass' && {
        reproduce: args[0] === 'exec' ? 'pnpm verify:quick' : command.join(' '),
      }),
      attempts,
    };
  }
}

const packages = ['convex', 'shared', 'mobile', 'web', 'portal', 'cli', 'sdk'];
const filter = pkg => ['--filter', '@groupi/' + pkg];
function jobs(stage, suite, plan) {
  const work = [];
  const affected = packages.filter(pkg =>
    plan.selected.includes(
      'test-' + (['sdk', 'cli'].includes(pkg) ? 'sdks' : pkg)
    )
  );
  const selected =
    !suite || suite === 'affected'
      ? affected
      : suite === 'all'
        ? packages
        : [suite];
  if (!suite) {
    const files = plan.eligiblePaths.map(p => './' + p);
    if (stage === 'quick' && files.length)
      work.push(['format', 'exec', 'prettier', '--check', '--', ...files]);
    const lint = files.filter(f => /\.[mc]?[jt]sx?$/.test(f));
    if (stage === 'quick' && lint.length)
      work.push(['lint', 'exec', 'eslint', '--', ...lint]);
    if (plan.needsTokenLint) work.push(['tokens', 'lint:tokens']);
    if (stage === 'standard')
      work.push(['check', 'check'], ['workspace', 'check:workspace-source']);
    else
      for (const pkg of selected)
        work.push(['types:' + pkg, ...filter(pkg), 'type-check']);
  }
  for (const pkg of selected) {
    const args = ['web', 'mobile', 'shared'].includes(pkg)
      ? ['test:' + pkg]
      : [...filter(pkg), pkg === 'convex' ? 'test:no-codegen' : 'test:run'];
    work.push(['test:' + pkg, ...args]);
  }
  if (selected.includes('convex') && !suite && stage === 'quick')
    work.push(['contracts', 'check:contracts']);
  return work;
}

export function snapshot(target) {
  const cwd = process.cwd();
  const plan = impact({ cwd, target });
  const identity = {
    checkout: cwd,
    commonDir: realpathSync(
      git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim()
    ),
    branch: git(cwd, 'branch', '--show-current').trim() || null,
    head: plan.comparison?.head ?? git(cwd, 'rev-parse', 'HEAD').trim(),
    base: plan.comparison?.base,
    host: hostname(),
  };
  const files = git(
    cwd,
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z'
  )
    .split('\0')
    .filter(Boolean);
  files.push(
    'node_modules/.modules.yaml',
    'node_modules/.pnpm/lock.yaml',
    ...['turbo', 'tsc', 'eslint', 'prettier'].map(n => 'node_modules/.bin/' + n)
  );
  // Ignored, local configuration must invalidate evidence without reading its secrets.
  const localConfig = [
    '.',
    ...packages.map(p => (p === 'convex' ? p : 'packages/' + p)),
  ].flatMap(dir =>
    [
      '.env',
      '.env.local',
      '.env.test',
      '.env.test.local',
      '.npmrc',
      ...['vitest', 'turbo', 'tsc', 'eslint', 'prettier'].map(
        n => 'node_modules/.bin/' + n
      ),
      'node_modules/vitest/vitest.mjs',
      'node_modules/vitest/package.json',
    ].map(name => {
      const st = lstatSync(join(dir, name), { throwIfNoEntry: false });
      const metadata = [dir, name, st?.ino, st?.ctimeMs, st?.size];
      if (st?.isSymbolicLink() && name.startsWith('node_modules/')) {
        try {
          const target = realpathSync(join(dir, name));
          const file = lstatSync(target);
          metadata.push(target, file.ino, file.ctimeMs, file.size);
        } catch {
          metadata.push('unresolved');
        }
      }
      return metadata;
    })
  );
  const hash = createHash('sha256');
  hash.update(
    JSON.stringify([
      identity,
      process.version,
      localConfig,
      plan.comparison,
      plan.paths,
      plan.selected,
      git(cwd, 'ls-files', '--stage', '-z'),
    ])
  );
  for (const f of files.sort()) {
    const st = lstatSync(f, { throwIfNoEntry: false });
    const value = st?.isSymbolicLink()
      ? readlinkSync(f)
      : st?.isFile() && realpathSync(f) === join(cwd, f)
        ? digest(readFileSync(f))
        : null;
    hash.update(JSON.stringify([f, st?.mode, value]));
  }
  return { identity, plan, fingerprint: hash.digest('hex') };
}

const stale = () => blocked('stale', 'Inputs changed. Rerun verification.');
const key = (stage, suite, work) =>
  digest(JSON.stringify([stage, suite, work]));
function history(dir, taskId) {
  return listState(dir)
    .filter(name => /^[a-f0-9-]{36}\.json$/.test(name))
    .map(name => {
      const r = readState(dir + '/' + name);
      if (
        r.schemaVersion !== 1 ||
        r.runId + '.json' !== name ||
        r.taskId !== taskId ||
        !['test-only', 'standard', 'quick'].includes(r.stage) ||
        !r.identity?.checkout ||
        ![0, 1, 2, 3].includes(r.exitCode) ||
        !/^[a-f0-9]{64}$/.test(r.fingerprint) ||
        !Array.isArray(r.checks) ||
        !Array.isArray(r.openGates) ||
        !Number.isFinite(Date.parse(r.finishedAt))
      )
        throw Error('Invalid record');
      return r;
    })
    .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
}

function completePass(record, identity, work) {
  return (
    record?.exitCode === 0 &&
    !record.openGates.length &&
    Object.entries(identity).every(
      ([key, value]) => record.identity[key] === value
    ) &&
    !createReport({ checks: record.checks }).exitCode &&
    work.every(([id, ...args]) =>
      record.checks.some(c => {
        const last = c.attempts?.at(-1);
        return (
          c.id === id &&
          c.status === 'ready' &&
          last?.kind === 'pass' &&
          last.rawExit === 0 &&
          /^[a-f0-9]{64}$/.test(last.fingerprint) &&
          JSON.stringify(c.command) === JSON.stringify(['pnpm', ...args])
        );
      })
    )
  );
}

export function verify(
  {
    stage = 'standard',
    suite,
    'generated-for': generatedFor,
    target = 'test',
    task = process.env.GROUPI_TASK_ID,
  } = {},
  observeGeneration
) {
  const startedAt = new Date().toISOString();
  if (
    !['quick', 'standard', 'results'].includes(stage) ||
    (suite !== undefined &&
      (stage !== 'standard' ||
        !['affected', 'convex', 'web', 'mobile', 'shared', 'all'].includes(
          suite
        ))) ||
    (task !== undefined && !/^[a-zA-Z0-9_-]{1,128}$/.test(task)) ||
    !['test', 'main', 'develop'].includes(target)
  )
    return createReport({
      stage: 'verify',
      checks: [blocked('arguments', 'Review stage, target, task or suite')],
    });
  const { identity, plan, fingerprint } = snapshot(target);
  const taskId =
    task ??
    digest(
      JSON.stringify([identity.checkout, identity.commonDir, identity.branch])
    ).slice(0, 24);
  const dir = 'tasks/' + taskId + '/verification';
  const previous = history(dir, taskId);
  if (stage === 'results') {
    const last = previous[0];
    if (!last)
      return createReport({
        taskId,
        stage,
        identity,
        checks: [blocked('missing', 'Run verification first')],
      });
    if (
      (last.exitCode !== 0 ||
        completePass(last, identity, jobs(last.stage, last.suite, plan))) &&
      last.fingerprint === fingerprint &&
      last.commandHash ===
        key(last.stage, last.suite, jobs(last.stage, last.suite, plan))
    )
      return last;
    return createReport({
      taskId,
      stage,
      identity,
      evidence: last.runId,
      checks: [...last.checks, stale()],
    });
  }
  if (suite) stage = 'test-only';
  const work = jobs(stage, suite, plan);
  const commandHash = key(stage, suite, work);
  const profiles = [
    '--backend',
    ...['shared', 'web', 'mobile']
      .filter(p => work.some(([id]) => id === 'test:' + p))
      .map(p => '--' + p),
  ];
  const doctor = diagnose(process.cwd(), profiles);
  const checks = [...doctor.checks, ...plan.checks.filter(c => c.required)];
  // A matching committed declaration alone cannot establish freshness after a signature change.
  const unchanged =
    !!plan.comparison &&
    !plan.needsGeneration &&
    !plan.paths.some(p =>
      /^(convex\.json|convex\/_generated\/|convex\/.*\.[mc][jt]s$|scripts\/convex-codegen)/.test(
        p
      )
    ) &&
    doctor.checks.find(c => c.id === 'generated-types')?.status ===
      'unverified';
  const generationClaimed = generatedFor === fingerprint;
  const complete = ['api', 'server', 'dataModel'].every(name => {
    const path = 'convex/_generated/' + name + '.d.ts';
    return (
      lstatSync(path, { throwIfNoEntry: false })?.isFile() &&
      realpathSync(path) === join(process.cwd(), path) &&
      readFileSync(path, 'utf8').trim()
    );
  });
  const challenge = {
    ...identity,
    target,
    taskId,
    fingerprint,
    nonce: randomUUID(),
  };
  const receipt =
    complete &&
    !unchanged &&
    plan.comparison &&
    observeGeneration?.({ ...challenge });
  const generationVerified =
    receipt?.generated === true &&
    Object.entries(challenge).every(
      ([key, value]) => value != null && receipt[key] === value
    );
  const current = complete && (unchanged || generationVerified);
  if (!current)
    checks.push(
      blocked(
        'generation',
        generationClaimed
          ? 'Generation was reported manually. Freshness remains unverified until the source and declarations match a reviewed base.'
          : 'Review target and authorize pnpm generate separately. Run full backend validation with approval. Changed source or declarations remain unverified until they match a reviewed base.'
      )
    );
  const scripts = JSON.parse(readFileSync('package.json')).scripts;
  if (stage === 'standard')
    for (const name of [
      'lint',
      'type-check',
      'check:contracts',
      'format:check',
    ]) {
      if (!scripts?.check?.split(' && ').includes('pnpm ' + name))
        checks.push(
          blocked('missing:' + name, 'Missing ' + name + ' in pnpm check')
        );
    }
  const prior = previous.find(r => r.commandHash === commandHash);
  const reusable =
    prior?.fingerprint === fingerprint && completePass(prior, identity, work);
  let reusedFrom;
  if (!doctor.exitCode && !current) {
    const independent = new Set([
      'format',
      'lint',
      'tokens',
      'test:shared',
      'types:shared',
    ]);
    checks.push(...work.filter(([id]) => independent.has(id)).map(execute));
  } else if (!doctor.exitCode) {
    if (reusable) {
      reusedFrom = prior.runId;
      checks.push(...prior.checks.filter(c => c.command));
    } else checks.push(...work.map(execute));
  }
  for (const check of checks) {
    if (check.status !== 'failed' || !check.attempts) continue;
    const baseline = previous.find(
      r =>
        r.cleanBase &&
        r.identity.head === identity.base &&
        !r.openGates.includes('stale') &&
        r.checks.some(
          c =>
            c.id === check.id &&
            c.status === 'failed' &&
            JSON.stringify(c.command) === JSON.stringify(check.command) &&
            c.attempts?.at(-1)?.fingerprint ===
              check.attempts.at(-1).fingerprint
        )
    );
    if (baseline) {
      check.baseline = baseline.runId;
      check.reason += ' also failed on base ' + identity.base;
    }
  }
  try {
    if (snapshot(target).fingerprint !== fingerprint) checks.push(stale());
  } catch {
    checks.push(stale());
  }
  const report = createReport({
    durationMs: Date.now() - Date.parse(startedAt),
    taskId,
    stage,
    suite,
    target,
    cleanBase:
      !!identity.base && identity.base === identity.head && !plan.paths.length,
    generationClaimed,
    generationVerified,
    identity,
    checks,
    startedAt,
    fingerprint,
    commandHash,
    reusedFrom,
    risk: plan.risk,
    affected: plan.affected,
    tools: {
      node: process.version,
      pnpm: doctor.checks.find(c => c.id === 'pnpm')?.reason,
    },
  });
  writeState(dir + '/' + report.runId + '.json', report);
  return report;
}

// A trusted supervisor may supply a live observer in process. Never load one from CLI input.
export function runVerification([stage, ...args], observe, observeGeneration) {
  const { values } = parseArgs({
    args,
    options: {
      ...(stage === 'pr'
        ? {
            kickoff: { type: 'boolean' },
            inspect: { type: 'boolean' },
            online: { type: 'boolean' },
            pr: { type: 'string' },
            issue: { type: 'string' },
          }
        : {
            'generated-for': { type: 'string' },
            suite: { type: 'string' },
          }),
      target: { type: 'string' },
      task: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  const run = options => verify(options, observeGeneration);
  return stage === 'pr'
    ? readiness(values, run, observe)
    : run({ ...values, stage: stage ?? '' });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = runVerification(process.argv.slice(2));
    if (!process.argv.includes('--json')) {
      for (const check of result.checks)
        if (check.reproduce) console.log('Reproduce', check.reproduce);
      if (result.scenarios)
        console.log('Acceptance', result.scenarios.join(', '));
      if (result.draft) {
        console.log(result.draft);
        console.log(
          'Divergence',
          result.ahead,
          'ahead',
          result.behind,
          'behind'
        );
        console.log('Mergeability', result.github.mergeability);
        console.log('Progress', result.progress);
      }
      console.log(result.stage, result.runId);
      if (result.reusedFrom)
        console.log('Reused verification', result.reusedFrom);
      if (result.exitCode)
        console.log('Resolve open checks and rerun verification.');
    }
    printReport(result);
  } catch {
    printReport(
      createReport({
        stage: 'verify',
        checks: [
          {
            id: 'internal',
            status: 'error',
            reason:
              'Check arguments, checkout and private verification records',
          },
        ],
      })
    );
  }
}
