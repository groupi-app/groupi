// Invoke this module from a trusted installation. The caller independently
// reviews the revision and authorizes setup for this checkout and branch.
import process from 'node:process';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { join, delimiter, isAbsolute } from 'node:path';
import {
  lstatSync,
  realpathSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  unlinkSync,
  linkSync,
} from 'node:fs';
import { homedir, hostname } from 'node:os';
import { readState, writeState, stateDir } from './state.mjs';
import { setupPrefix } from './setup-state.mjs';
import { diagnose } from './doctor.mjs';
import { createReport, printReport } from './report.mjs';

const startedAt = new Date().toISOString();
const checks = [];
let identity = {};
const add = (id, status, reason) =>
  checks.push({ id, status, reason, required: true });
class Blocked extends Error {}
function requireSafe(ok, reason) {
  if (!ok) throw new Blocked(reason);
}
const hooks = ['pre-commit', 'pre-push', 'commit-msg'];
const read = path => readFileSync(path, 'utf8');
const stat = path => lstatSync(path, { throwIfNoEntry: false });
function local(path) {
  if (stat(path))
    requireSafe(
      realpathSync(path) === path && stat(path).uid === process.getuid(),
      'Unexpected link or owner. Review checkout and state paths.'
    );
}
const runId = randomUUID();
let pending = [];
let resultFile, lock, activeRunId;
function reserve(name) {
  const file = join(stateDir(), name);
  const owner = {
    schemaVersion: 1,
    host: hostname(),
    pid: process.pid,
    runId,
    startedAt,
  };
  const temp = file + '.' + runId;
  writeState(name + '.' + runId, owner);
  try {
    linkSync(temp, file);
    lock = file;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    local(file);
    const existing = JSON.parse(read(file));
    requireSafe(
      existing.schemaVersion === 1 &&
        existing.host === owner.host &&
        Number.isSafeInteger(existing.pid) &&
        existing.pid > 0 &&
        /^[a-f0-9-]{36}$/.test(existing.runId),
      'Review unknown setup owner.'
    );
    activeRunId = existing.runId;
    try {
      process.kill(existing.pid, 0);
    } catch {
      throw new Blocked(
        'Interrupted setup. Verify child processes and completed steps before releasing the stale lock ' +
          file
      );
    }
    throw new Blocked('Setup in progress. Follow run ' + activeRunId);
  } finally {
    unlinkSync(temp);
  }
}
function setup() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      checkout: { type: 'string' },
      'common-dir': { type: 'string' },
      branch: { type: 'string' },
      'trusted-head': { type: 'string' },
      only: { type: 'string' },
      ...Object.fromEntries(
        ['dry-run', 'json', 'quiet', 'explain'].map(k => [
          k,
          { type: 'boolean' },
        ])
      ),
    },
  });
  const { checkout: cwd, branch, only } = values;
  const originalPath = process.env.PATH;
  requireSafe(originalPath, 'Provide trusted external Git and pnpm tools.');
  requireSafe(
    (!positionals.length && only === undefined) ||
      (positionals.length === 1 &&
        positionals[0] === 'repair' &&
        ['dependencies', 'hooks', 'configuration'].includes(only)),
    'Use setup or repair --only dependencies|hooks|configuration.'
  );
  requireSafe(
    cwd &&
      branch &&
      /^[a-f0-9]{40}$/.test(values['trusted-head']) &&
      isAbsolute(cwd),
    'Supply --checkout <canonical path> --branch <owned branch> --trusted-head <reviewed SHA>.'
  );
  // Package scripts prepend checkout-specific binaries to PATH. Bootstrap
  // tools must come from the external environment, even for a version probe.
  process.env.PATH = originalPath
    .split(delimiter)
    .filter(
      dir =>
        isAbsolute(dir) &&
        stat(dir) &&
        !realpathSync(dir).startsWith(cwd + '/') &&
        realpathSync(dir) !== cwd
    )
    .join(delimiter);
  const path = name => join(cwd, name);
  const git = (...args) => {
    const result = spawnSync(
      'git',
      ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
      {
        cwd,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          HOME: homedir(),
          GIT_NO_LAZY_FETCH: '1',
          GIT_ALLOW_PROTOCOL: '',
          GIT_NO_REPLACE_OBJECTS: '1',
        },
      }
    );
    requireSafe(
      result.status === 0,
      'Review Git metadata and core.hooksPath (expected .husky/_).'
    );
    return result.stdout.replace(/\n$/, '');
  };
  function inspect() {
    local(cwd);
    const doctor = diagnose(cwd);
    const id = doctor.identity;
    requireSafe(
      id.checkout === cwd &&
        (values['common-dir'] === undefined ||
          values['common-dir'] === id.commonDir) &&
        id.branch === branch &&
        id.head === values['trusted-head'] &&
        (!identity.commonDir || identity.commonDir === id.commonDir),
      'Checkout, branch or revision differs from the authorized target.'
    );
    local(id.commonDir);
    local(path('.git'));
    identity = id;
    requireSafe(
      /^(https:\/\/github\.com\/|git@github\.com:)groupi-app\/groupi(\.git)?$/.test(
        git('remote', 'get-url', '--all', 'origin')
      ),
      'Expected the Groupi origin.'
    );
    for (const name of ['node', 'pnpm', 'hook-sources']) {
      const check = doctor.checks.find(c => c.id === name);
      requireSafe(check?.status === 'ready', check?.reason ?? 'Doctor failed.');
    }
    requireSafe(
      git('config', '--get-all', 'core.hooksPath') === '.husky/_',
      'Preserve custom hooks. Review core.hooksPath.'
    );
    local(path('packages'));
    local(path('node_modules/.pnpm'));
    local(path('.husky'));
    local(path('scripts'));
    const dirs = [
      '',
      'convex/',
      ...readdirSync(path('packages'), { withFileTypes: true })
        .filter(e => e.isDirectory() || e.isSymbolicLink())
        .map(e => e.name)
        .map(name => 'packages/' + name + '/'),
    ];
    const required = [
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'scripts/check-workspace-source.mjs',
      ...hooks.map(h => '.husky/' + h),
    ];
    const inputs = [...required];
    for (const dir of dirs) {
      local(path(dir || '.').replace(/\/$/, ''));
      local(path(dir + 'node_modules'));
      if (!dir || stat(path(dir + 'package.json')))
        inputs.push(dir + 'package.json');
      for (const cfg of [
        '.npmrc',
        '.pnpmfile.cjs',
        'pnpmfile.cjs',
        'pnpm-workspace.yml',
        'pnpm-workspace.yaml',
      ]) {
        if (!dir && cfg === 'pnpm-workspace.yaml') continue;
        requireSafe(
          !stat(path(dir + cfg)),
          'Review package manager overrides.'
        );
      }
    }
    const tree = new Map(
      git(
        'ls-tree',
        '-r',
        'HEAD',
        '--',
        ...required,
        'package.json',
        'packages',
        'convex'
      )
        .split('\n')
        .map(line => {
          const [meta, name] = line.split('\t');
          return [name, meta.split(' ')[2]];
        })
    );
    for (const name of tree.keys()) {
      if (/^(convex|packages\/[^/]+)\/package\.json$/.test(name))
        requireSafe(
          inputs.includes(name),
          'Restore missing reviewed manifests.'
        );
    }
    const hash = createHash('sha256');
    for (const name of inputs.sort()) {
      const file = path(name);
      local(file);
      requireSafe(
        stat(file)?.isFile(),
        'Restore missing reviewed setup files.'
      );
      const bytes = readFileSync(file);
      const blob = createHash('sha1')
        .update('blob ' + bytes.length + '\0')
        .update(bytes)
        .digest('hex');
      requireSafe(
        blob === tree.get(name),
        'Setup inputs differ from the reviewed revision.'
      );
      if (!name.startsWith('.husky/')) hash.update(name).update(blob);
      if (name.endsWith('package.json')) {
        const scripts = JSON.parse(bytes).scripts ?? {};
        for (const action of [
          'pnpm:devPreinstall',
          'preinstall',
          'install',
          'postinstall',
          'preprepare',
          'prepare',
          'postprepare',
          'precheck:workspace-source',
          'postcheck:workspace-source',
        ]) {
          requireSafe(
            !scripts[action] ||
              (name === 'package.json' &&
                action === 'prepare' &&
                scripts[action] === 'husky'),
            'Review lifecycle scripts.'
          );
        }
        if (name === 'package.json')
          requireSafe(
            scripts['check:workspace-source'] ===
              'node scripts/check-workspace-source.mjs',
            'Review workspace verification.'
          );
      }
    }
    identity.inputFingerprint = hash.digest('hex');
    verifyHooks(false);
    return doctor;
  }
  const wrapper = '#!/usr/bin/env sh\n. "$(dirname "$0")/h"';
  function verifyHooks(write) {
    const dir = path('.husky/_');
    local(dir);
    const helper = path('node_modules/husky/husky');
    const expected = new Map();
    if (write || stat(join(dir, 'h'))) {
      requireSafe(
        stat(helper) && realpathSync(helper).startsWith(path('node_modules/')),
        'Review the local Husky helper.'
      );
      // Husky 9.1.7. Review generated wrappers and dispatcher together on upgrades.
      const dispatcher = read(helper);
      requireSafe(
        createHash('sha256').update(dispatcher).digest('hex') ===
          '70200b200ca709b0622784f93839a5b2872333a917a09afddefd7dc2d8cdc680',
        'Review local Husky version and helper integrity.'
      );
      expected.set('h', dispatcher);
    }
    for (const hook of hooks) expected.set(hook, wrapper);
    if (write) {
      mkdirSync(dir, { recursive: true });
      const ignore = join(dir, '.gitignore');
      if (!stat(ignore)) writeFileSync(ignore, '*', { flag: 'wx' });
    }
    for (const [name, data] of expected) {
      const dest = join(dir, name);
      local(dest);
      if (stat(dest)) {
        requireSafe(
          read(dest) === data && (name === 'h' || stat(dest).mode & 0o111),
          'Preserve custom or disabled hook files.'
        );
      } else if (write) writeFileSync(dest, data, { flag: 'wx', mode: 0o755 });
    }
  }
  inspect();
  add('trust', 'ready', 'Reviewed checkout and pinned tools match.');
  if (values['dry-run']) {
    if (!only || only === 'dependencies')
      add(
        'dependencies',
        'ready',
        'If missing or stale, run pnpm install --frozen-lockfile with Husky prepare disabled.'
      );
    if (!only || only === 'hooks')
      add('hooks', 'ready', 'Restore missing standard hooks locally.');
    if (!only || only === 'configuration')
      add(
        'configuration',
        'ready',
        'Verify configuration without copying credentials.'
      );
    return;
  }
  const prefix = setupPrefix(cwd);
  reserve(prefix + '.lock');
  const current = inspect();
  const previous = prefix + '.json';
  const prior = readState(previous);
  let needsInstall = false;
  if (prior) {
    requireSafe(
      prior.schemaVersion === 1 && Array.isArray(prior.pending),
      'Review previous setup evidence.'
    );
    pending = prior.pending;
    needsInstall =
      pending.includes('dependencies') ||
      prior.identity?.inputFingerprint !== identity.inputFingerprint;
  }
  resultFile = previous;
  const plan = only
    ? [only, ...(only === 'dependencies' ? ['workspace'] : [])]
    : ['dependencies', 'hooks', 'configuration', 'workspace'];
  pending = [...new Set([...pending, ...plan])];
  const ready = (report, id) =>
    report.checks.some(c => c.id === id && c.status === 'ready');
  function command(...args) {
    const result = spawnSync('pnpm', args, {
      cwd,
      stdio: 'ignore',
      env: {
        PATH: process.env.PATH,
        HOME: homedir(),
        HUSKY: '0',
        npm_config_ignore_scripts: 'true',
        npm_config_manage_package_manager_versions: 'false',
      },
    });
    if (result.status !== 0) {
      add(
        args[0],
        'failed',
        'pnpm ' + args.join(' ') + ' failed. Verify inputs and retry.'
      );
      return false;
    }
    return true;
  }
  if (needsInstall && !pending.includes('dependencies'))
    pending.push('dependencies');
  if (!only || only === 'dependencies') {
    if (
      needsInstall ||
      !ready(current, 'dependencies') ||
      !ready(current, 'workspace-links')
    ) {
      writeState(previous, { schemaVersion: 1, runId, identity, pending });
      if (!command('install', '--frozen-lockfile')) return;
    }
    const after = inspect();
    requireSafe(
      ready(after, 'dependencies') && ready(after, 'workspace-links'),
      'Recheck dependency installation and workspace links.'
    );
    add(
      'dependencies',
      'ready',
      'Frozen dependency tree and workspace links verified.'
    );
  }
  if (!only || only === 'hooks') {
    verifyHooks(true);
    requireSafe(
      ready(inspect(), 'hooks'),
      'Check effective Husky executables.'
    );
    add('hooks', 'ready', 'Effective hooks verified.');
  }
  if (!only || only === 'configuration')
    add('configuration', 'ready', 'No configuration defaults required.');
  if (!only || only === 'dependencies') {
    inspect();
    if (command('check:workspace-source')) {
      inspect();
      add('workspace', 'ready', 'Verified workspace sources.');
    }
  }
}
try {
  setup();
} catch (error) {
  add(
    'setup',
    error instanceof Blocked || error.code?.startsWith('ERR_PARSE_ARGS')
      ? 'blocked'
      : 'error',
    error instanceof Blocked
      ? error.message
      : 'Review setup arguments, checkout and local state.'
  );
}
pending = pending.filter(
  id => !checks.some(c => c.id === id && c.status === 'ready')
);
const report = createReport({
  stage: 'setup',
  startedAt,
  identity,
  checks,
  pending,
  activeRunId,
});
report.runId = runId;
try {
  if (resultFile) writeState(resultFile, report);
} finally {
  if (lock && JSON.parse(read(lock)).runId === runId) unlinkSync(lock);
}
printReport(report);
