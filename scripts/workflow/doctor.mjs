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
  if (args.some(arg => !['--json', '--quiet', '--explain'].includes(arg)))
    add(
      'arguments',
      'blocked',
      'Unsupported option',
      'Doctor',
      'Use --json, --quiet or --explain'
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
      read(path(name))?.replace(/^    deprecated: .*\n/gm, '');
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

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  printReport(diagnose(process.cwd(), process.argv.slice(2)));
