// Launch from a reviewed tooling checkout, independent of the T3 terminal cwd.
import console from 'node:console';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { diagnose } from './doctor.mjs';

const terminal = createInterface({
  input: process.stdin,
  output: process.stdout,
});
const lines = terminal[Symbol.asyncIterator]();
async function ask(prompt) {
  process.stdout.write(prompt + ' ');
  return (await lines.next()).value;
}
async function launch(action) {
  if (
    Object.keys(process.env).some(name =>
      /^GIT_(DIR|INDEX_FILE|COMMON_DIR|WORK_TREE|CONFIG_COUNT|CONFIG_PARAMETERS|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE)(_|$)/.test(
        name
      )
    )
  ) {
    console.error('Use a clean terminal without Git environment overrides.');
    return 2;
  }
  const checkout = await ask('Canonical task checkout path?');
  if (!checkout) return 2;
  const { commonDir } = diagnose(
    resolve(import.meta.dirname, '../..')
  ).identity;
  const { identity } = diagnose(checkout);
  const { branch, head } = identity;
  if (
    !commonDir ||
    commonDir !== identity.commonDir ||
    checkout !== identity.checkout ||
    !branch ||
    !head
  ) {
    console.error('Select a branch checkout in the trusted repository.');
    return 2;
  }
  console.log(JSON.stringify({ checkout, branch, head, action }));
  const target = [
    '--checkout',
    checkout,
    '--branch',
    branch,
    '--common-dir',
    commonDir,
  ];
  function run(name, ...args) {
    return (
      spawnSync(
        process.execPath,
        [join(import.meta.dirname, name + '.mjs'), ...args],
        { cwd: checkout, stdio: ['ignore', 'inherit', 'inherit'] }
      ).status ?? 3
    );
  }
  if (action === 'initialize' || action === 'repair') {
    const approval = await ask(
      'To authorize ' +
        (action === 'repair'
          ? 'a repair preview'
          : 'initialization (may install)') +
        ', enter the independently reviewed branch and full SHA separated by a space:'
    );
    if (approval !== branch + ' ' + head) {
      console.error('Authorization missing or target mismatch.');
      return 2;
    }
    if (action === 'repair') {
      const step = await ask(
        'Repair which step (dependencies, hooks or configuration)?'
      );
      if (!['dependencies', 'hooks', 'configuration'].includes(step)) {
        console.error('Select one repair step.');
        return 2;
      }
      const args = [
        'repair',
        '--only',
        step,
        ...target,
        '--trusted-head',
        head,
      ];
      const preview = run('setup', ...args, '--dry-run');
      if (preview !== 0) return preview;
      if (
        (await ask('Apply this repair? Type apply to authorize.')) !== 'apply'
      )
        return 2;
      return run('setup', ...args);
    }
    return run(
      'kickoff',
      '--client',
      't3',
      ...target,
      '--initialize',
      '--trusted-head',
      head
    );
  }
  if (action === 'doctor') return run('kickoff', '--client', 't3', ...target);
  const commands = {
    quick: ['verify', 'quick'],
    standard: ['verify', 'standard'],
    pr: ['verify', 'pr'],
    results: ['verify', 'results'],
    runtime: ['runtime', 'status'],
    branch: ['doctor', '--pr'],
    changeset: ['changeset-check'],
  };
  const focused = ['convex', 'web', 'mobile', 'shared', 'all'].includes(action);
  if (action !== 'handoff' && !focused && !Object.hasOwn(commands, action))
    return 2;
  if (
    (await ask(
      'To run in this reviewed checkout, enter the expected branch and full SHA separated by a space:'
    )) !==
    branch + ' ' + head
  )
    return 2;
  const task = action === 'handoff' ? await ask('Existing task ID?') : null;
  const now = diagnose(checkout).identity;
  if (
    now.checkout !== checkout ||
    now.commonDir !== commonDir ||
    now.branch !== branch ||
    now.head !== head
  )
    return 2;
  if (action === 'handoff')
    return task ? run('handoff', 'show', '--task=' + task) : 2;
  if (focused) {
    console.log('Focused tests only:', action);
    return run('verify', 'standard', '--suite', action);
  }
  return run(...commands[action]);
}
try {
  process.exitCode = await launch(process.argv[2]);
} finally {
  terminal.close();
}
