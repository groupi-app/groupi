import process from 'node:process';
import { spawnSync } from 'node:child_process';
import {
  readFileSync,
  realpathSync,
  statSync,
  accessSync,
  constants,
} from 'node:fs';
import { resolve, join, delimiter, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReadiness } from '../verification-readiness.mjs';
import { createReport, printReport } from './report.mjs';

function read(path) {
  try {
    return statSync(path).isFile() ? readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}
function manifest(path) {
  try {
    return JSON.parse(read(path));
  } catch {
    return null;
  }
}
function executable(path) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

const profiles = ['web', 'shared', 'backend', 'mobile', 'pr'];

export function diagnose(cwd = process.cwd(), args = []) {
  const startedAt = new Date().toISOString();
  const checks = [];
  const identity = {};
  function add(id, status, reason, affectedWork, nextAction, required = true) {
    checks.push({
      id,
      status,
      reason,
      affectedWork,
      nextAction: status === 'ready' ? null : nextAction,
      required,
      evidenceAgeMs: 0,
    });
  }
  const report = () =>
    createReport({ stage: 'doctor', startedAt, checks, identity });
  const selected = profiles.filter(
    p => args.includes('--all') || args.includes('--' + p)
  );
  if (
    args.some(
      arg =>
        ![
          '--json',
          '--quiet',
          '--explain',
          '--all',
          ...profiles.map(p => '--' + p),
        ].includes(arg)
    )
  )
    add(
      'arguments',
      'blocked',
      'Unsupported option',
      'Doctor',
      'Use --web, --mobile, --backend, --shared, --pr or --all with --json, --quiet or --explain'
    );
  try {
    // Hook environments can identify a different index, checkout or object store.
    const {
      PATH,
      HOME,
      XDG_CONFIG_HOME,
      GIT_CONFIG_NOSYSTEM,
      GIT_CONFIG_GLOBAL,
    } = process.env;
    const env = {
      PATH,
      HOME,
      XDG_CONFIG_HOME,
      GIT_CONFIG_NOSYSTEM,
      GIT_CONFIG_GLOBAL,
      GIT_ALLOW_PROTOCOL: '',
      GIT_NO_LAZY_FETCH: '1',
    };
    const git = (...args) => {
      const result = spawnSync(
        'git',
        ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
        {
          cwd,
          env,
          encoding: 'utf8',
          timeout: 1000,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      );
      return result.status === 0 ? result.stdout.replace(/\n$/, '') : null;
    };
    const root = git('rev-parse', '--show-toplevel');
    const common = git(
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir'
    );
    if (!root || !common) {
      add(
        'git',
        'blocked',
        'Git checkout unavailable',
        'All work',
        'Check Git and select a checkout'
      );
      return report();
    }
    const checkout = realpathSync(root);
    Object.assign(identity, {
      checkout,
      commonDir: realpathSync(common),
      branch: git('symbolic-ref', '--short', 'HEAD'),
      head: git('rev-parse', '--verify', 'HEAD'),
    });
    const path = (...parts) => join(checkout, ...parts);
    const pkg = manifest(path('package.json'));
    const pin = /^pnpm@(\d+\.\d+\.\d+)$/.exec(pkg?.packageManager)?.[1];
    add(
      'git',
      identity.head ? 'ready' : 'blocked',
      identity.head ? 'Local revision available' : 'Missing HEAD',
      'Revision checks',
      'Select a committed revision'
    );
    add(
      'branch',
      identity.branch ? 'ready' : 'warning',
      identity.branch ? 'On a branch' : 'Detached HEAD',
      'Branch work',
      'Select a branch before publishing',
      false
    );
    add(
      'node',
      ['22', '24'].includes(process.versions.node.split('.')[0])
        ? 'ready'
        : 'blocked',
      process.version,
      'Workspace commands',
      'Use Node 22 or 24'
    );
    // Never run a shim: even a version request can trigger a download.
    const binary = (process.env.PATH ?? '')
      .split(delimiter)
      .map(dir => resolve(cwd, dir, 'pnpm'))
      .find(executable);
    const tool =
      binary &&
      manifest(join(dirname(realpathSync(binary)), '../package.json'));
    const version =
      tool?.name === 'pnpm' && /^\d+\.\d+\.\d+$/.test(tool.version)
        ? tool.version
        : null;
    const compatible = pin && version === pin && pkg?.name === 'groupi';
    add(
      'pnpm',
      compatible ? 'ready' : binary && !version ? 'unverified' : 'blocked',
      `Need pnpm ${pin ?? 'pin in Groupi package.json'}, found ${version ?? (binary ? 'unknown shim' : 'no executable')}`,
      'Workspace commands',
      'Provide the pinned pnpm installation'
    );
    // pnpm strips registry deprecation notices from installed lockfiles.
    const lock = name =>
      read(path(name))?.replace(/^ {4}deprecated: .*\n/gm, '');
    const expected = lock('pnpm-lock.yaml');
    const installed = read(path('node_modules/.modules.yaml'))?.match(
      /^packageManager: pnpm@(.*)$/m
    )?.[1];
    const installedMatch =
      pin &&
      installed === pin &&
      expected?.includes('importers:') &&
      expected === lock('node_modules/.pnpm/lock.yaml');
    const missing = ['turbo', 'eslint', 'prettier', 'tsc'].filter(
      name => !executable(path('node_modules/.bin', name))
    );
    add(
      'dependencies',
      installedMatch && !missing.length ? 'ready' : 'repairable',
      [
        installedMatch
          ? 'Matching installed lockfile'
          : 'Missing or stale install evidence',
        missing.length ? 'Missing binaries ' + missing.join(', ') : '',
      ]
        .filter(Boolean)
        .join('. '),
      'Workspace checks',
      'Review checkout setup and frozen installation'
    );
    const broken = ['convex', 'packages/mobile', 'packages/web'].filter(
      folder => {
        try {
          return (
            realpathSync(path(folder, 'node_modules/@groupi/shared')) !==
            path('packages/shared')
          );
        } catch {
          return true;
        }
      }
    );
    add(
      'workspace-links',
      broken.length ? 'repairable' : 'ready',
      broken.length
        ? 'Incorrect shared links in ' + broken.join(', ')
        : 'Local shared links resolve',
      'Workspace checks',
      'Review workspace installation'
    );
    const hooks = ['pre-commit', 'commit-msg', 'pre-push'];
    const sources = hooks.map(hook => '.husky/' + hook);
    const tracked =
      git('-C', checkout, 'ls-files', '--error-unmatch', '--', ...sources) !==
        null && sources.every(name => read(path(name)) !== null);
    add(
      'hook-sources',
      tracked ? 'ready' : 'repairable',
      tracked
        ? 'Tracked Husky sources present'
        : 'Missing tracked Husky sources',
      'Local Git checks',
      'Review tracked hook files'
    );
    const custom = git('config', '--get', 'core.hooksPath') !== '.husky/_';
    const unavailable = hooks.filter(hook => {
      const effective = git('rev-parse', '--git-path', 'hooks/' + hook);
      return !effective || !executable(resolve(cwd, effective));
    });
    add(
      'hooks',
      unavailable.length ? 'repairable' : custom ? 'warning' : 'ready',
      unavailable.length
        ? 'No effective executable for ' + unavailable.join(', ')
        : custom
          ? 'Custom executables present, behavior unverified'
          : 'Effective hooks executable',
      'Local Git checks',
      'Inspect core.hooksPath and hook installation'
    );
    const advisory = (id, status, reason, work, action) =>
      add(id, status, reason, work, action, false);
    function config(folder, names) {
      const files = ['.env.local', '.env'].map(f => read(path(folder, f)));
      for (const name of names) {
        const pattern = new RegExp(
          '^\\s*(?:export\\s+)?' + name + '\\s*=\\s*(.*)$'
        );
        const value =
          process.env[name] ??
          files
            .flatMap(f => f?.split(/\r?\n/) ?? [])
            .map(line => pattern.exec(line)?.[1])
            .find(v => v !== undefined);
        const present = value && !/^(?:#|""|''|$)/.test(value.trim());
        advisory(
          'config.' + name,
          present ? 'ready' : 'blocked',
          name + (present ? ' present (value unchecked)' : ' missing'),
          folder + ' runtime',
          'Review local configuration names'
        );
      }
    }
    if (selected.includes('shared')) {
      const found =
        manifest(path('packages/shared/package.json'))?.name ===
        '@groupi/shared';
      add(
        'shared',
        found ? 'ready' : 'blocked',
        found ? 'Shared manifest present' : 'Missing shared package',
        'Shared work',
        'Inspect packages/shared/package.json'
      );
    }
    if (selected.length) {
      const tools = ['rex', 'workmux', 'gh', 't3'];
      if (selected.includes('mobile')) tools.push('xcodebuild', 'adb');
      for (const name of tools) {
        const found = (process.env.PATH ?? '')
          .split(delimiter)
          .some(dir => executable(resolve(cwd, dir, name)));
        advisory(
          'tool.' + name,
          found ? 'ready' : 'warning',
          found
            ? 'Executable on PATH (not invoked)'
            : 'Optional executable absent',
          name + ' integration',
          'Review tool availability if needed'
        );
      }
    }
    if (selected.includes('pr')) {
      const policy = spawnSync(
        process.execPath,
        [join(import.meta.dirname, 'policy.mjs'), '--json'],
        { cwd: checkout, env, timeout: 1500, encoding: 'utf8' }
      );
      const ok = policy.status === 0;
      advisory(
        'pr.policy',
        ok ? 'ready' : 'blocked',
        ok ? 'Policy matches guidance' : 'Policy unavailable or inconsistent',
        'PR readiness',
        'Review policy.mjs --json'
      );
      const base = git('rev-parse', '--verify', 'refs/remotes/origin/test');
      advisory(
        'pr.changeset',
        base && identity.branch ? 'unverified' : 'blocked',
        base
          ? 'Cached origin/test ' + base + ' only'
          : 'Missing cached origin/test',
        'Changeset coverage',
        'Confirm PR target and run changeset-check.mjs with the intended base'
      );
    }
    if (selected.includes('mobile')) {
      config('packages/mobile', ['EXPO_PUBLIC_CONVEX_URL']);
      for (const [id, reason] of [
        ['device', 'Booted device unconfirmed'],
        ['build', 'Installed build and backend unconfirmed'],
        ['accessibility', 'Guided VoiceOver evidence missing'],
      ]) {
        advisory(
          'mobile.' + id,
          'unverified',
          reason,
          'Native acceptance',
          'Confirm on an authorized running device'
        );
      }
    }
    if (selected.includes('backend')) config('convex', ['CONVEX_DEPLOYMENT']);
    if (selected.some(p => ['web', 'backend', 'pr'].includes(p))) {
      advisory(
        'web.preview',
        'unverified',
        'Preview revision unchecked',
        'Public preview',
        'Supply an authorized online target'
      );
      advisory(
        'backend.health',
        'unverified',
        'Backend reachability unchecked',
        'Backend API',
        'Supply an authorized online target'
      );
    }
    if (selected.some(p => p !== 'shared')) {
      advisory(
        'backend.source',
        'unverified',
        'Backend commit and schema compatibility unknown',
        'Source compatibility',
        'Compare deployment evidence against HEAD'
      );
    }
    if (selected.includes('web') || selected.includes('pr')) {
      config('packages/web', [
        'NEXT_PUBLIC_CONVEX_URL',
        'NEXT_PUBLIC_CONVEX_SITE_URL',
      ]);
      advisory(
        'signed-in',
        'blocked',
        'No verified isolated identity or authenticated navigation',
        'Signed-in web acceptance',
        'Arrange isolated authenticated browser verification'
      );
    }
    if (selected.some(p => p !== 'shared')) {
      const types = ['api', 'dataModel', 'server'].map(
        name => 'convex/_generated/' + name + '.d.ts'
      );
      const contents = types.map(name => read(path(name)));
      const present = contents.every(content => content?.trim());
      const matches =
        present &&
        types.every(
          (name, index) =>
            git('cat-file', 'blob', 'HEAD:' + name) ===
            contents[index].replace(/\n$/, '')
        );
      advisory(
        'generated-types',
        matches ? 'unverified' : 'blocked',
        present
          ? matches
            ? 'Generated declarations match HEAD, schema compatibility unknown'
            : 'Generated declarations differ from HEAD or revision unavailable'
          : 'Missing generated Convex declarations',
        'Type checks',
        'Verify declarations against the selected schema'
      );
    }
  } catch {
    add(
      'internal',
      'error',
      'Could not inspect checkout',
      'Doctor',
      'Verify checkout paths and retry'
    );
  }
  return report();
}

export async function diagnoseOnline(cwd, args, fetcher = globalThis.fetch) {
  const options = {};
  const local = [];
  for (const arg of args) {
    const match = /^--(url|sha|backend)=(.+)$/.exec(arg);
    if (match && !options[match[1]]) options[match[1]] = match[2];
    else if (arg !== '--online') local.push(arg);
  }
  const { identity, checks, startedAt } = diagnose(cwd, local);
  const report = () =>
    createReport({ stage: 'doctor', startedAt, identity, checks });
  const preview = checks.find(c => c.id === 'web.preview');
  const health = checks.find(c => c.id === 'backend.health');
  if (
    !args.includes('--online') ||
    !preview ||
    !health ||
    checks.some(c => ['arguments', 'internal'].includes(c.id)) ||
    !/^https:\/\/(?:test\.groupi\.gg|groupi-[a-z0-9-]+\.vercel\.app)$/.test(
      options.url
    ) ||
    !/^https:\/\/[a-z0-9-]+\.convex\.cloud$/.test(options.backend) ||
    !options.sha ||
    options.sha !== identity.head
  ) {
    checks.push({
      id: 'online',
      status: 'blocked',
      required: true,
      evidenceAgeMs: 0,
      reason:
        'Incomplete or invalid online target. Verify ownership and permission separately.',
      affectedWork: 'Public readiness',
      nextAction:
        'Use --web, --pr or --backend with --online --url=<Groupi preview origin> --sha=<HEAD> --backend=<Convex origin>',
    });
    return report();
  }
  // Host syntax limits public requests but cannot establish ownership.
  Object.assign(identity, {
    previewOrigin: options.url,
    backendOrigin: options.backend,
    ownership: 'unverified',
  });
  preview.required = health.required = true;
  try {
    const evidence = await checkReadiness(options, fetcher);
    const evidenceAgeMs = Math.max(
      0,
      Date.now() - Date.parse(evidence.checkedAt)
    );
    for (const check of [preview, health])
      Object.assign(check, {
        status: 'ready',
        evidenceAgeMs,
        nextAction: null,
      });
    preview.reason =
      'Preview matches ' + evidence.web.commit + ' at ' + evidence.checkedAt;
    health.reason = 'Expected backend reachable at ' + evidence.checkedAt;
  } catch (error) {
    preview.status = 'blocked';
    preview.reason =
      error?.name === 'TimeoutError'
        ? 'Public readiness timed out'
        : error?.message?.startsWith('Deployment commit')
          ? 'Preview commit mismatch'
          : error?.message?.startsWith('Deployment backend')
            ? 'Unexpected backend'
            : 'Public preview or health check unavailable';
    preview.nextAction =
      'Verify preview access, revision and backend before retrying';
  }
  return report();
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  printReport(
    args.includes('--online')
      ? await diagnoseOnline(process.cwd(), args)
      : diagnose(process.cwd(), args)
  );
}
