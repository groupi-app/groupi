import console from 'node:console';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, lstatSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { createReport, printReport } from './report.mjs';

import {
  stateDir,
  listState,
  readState,
  writeState,
  withLock,
} from './state.mjs';

const { PATH, HOME, XDG_CONFIG_HOME, GIT_CONFIG_NOSYSTEM, GIT_CONFIG_GLOBAL } =
  process.env;
const local = {
  PATH,
  HOME,
  XDG_CONFIG_HOME,
  GIT_CONFIG_NOSYSTEM,
  GIT_CONFIG_GLOBAL,
  GIT_ALLOW_PROTOCOL: '',
  GIT_NO_LAZY_FETCH: '1',
};
export function probe(command, args, cwd, env = local) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 3000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return result.status === 0 && !result.stdout.includes('\uFFFD')
    ? result.stdout.replace(/\n$/, '')
    : null;
}
export function git(cwd, ...args) {
  return probe(
    'git',
    ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
    cwd
  );
}
function canonical(path) {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}
function common(cwd) {
  const path = git(
    cwd,
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir'
  );
  return path && canonical(path);
}
function checkoutId({ host, commonDir, checkout }) {
  return createHash('sha256')
    .update(JSON.stringify([host, commonDir, checkout]))
    .digest('hex');
}
function registrations(identity) {
  const raw = git(identity.checkout, 'worktree', 'list', '--porcelain', '-z');
  if (!raw?.endsWith('\0\0')) throw Error();
  return raw
    .slice(0, -2)
    .split('\0\0')
    .map((record, i) => {
      const fields = record.split('\0');
      const get = key =>
        fields.find(f => f.startsWith(key + ' '))?.slice(key.length + 1) ??
        null;
      const checkout = get('worktree');
      if (!checkout) throw Error();
      const id = checkoutId({ ...identity, checkout });
      return {
        ...identity,
        checkout,
        id,
        primary: i === 0,
        branch: get('branch')?.replace(/^refs\/heads\//, '') ?? null,
        head: get('HEAD'),
        locked: fields.some(f => f === 'locked' || f.startsWith('locked ')),
      };
    });
}
function availability({ checkout, commonDir, head }) {
  try {
    if (
      lstatSync(checkout).isDirectory() &&
      canonical(checkout) === checkout &&
      common(checkout) === commonDir &&
      canonical(git(checkout, 'rev-parse', '--show-toplevel')) === checkout &&
      head &&
      git(checkout, 'rev-parse', '--verify', 'HEAD') === head
    )
      return 'present';
  } catch (e) {
    if (
      e.code === 'ENOENT' &&
      canonical(dirname(checkout)) === dirname(checkout) &&
      !/^\/((Volumes|mnt|media)\/)/.test(checkout)
    )
      return 'missing';
  }
  return 'unknown';
}
function executable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
// Never invoke configured external clean/process filters from an inventory probe.
// A filtered checkout needs separate review for a trustworthy clean status.
function statusProbe(read) {
  const config = read('config', '--name-only', '--list', '-z');
  if (
    config === null ||
    config
      .split('\0')
      .some(
        key =>
          /^filter\..*\.(process|clean)$/i.test(key) &&
          !/^filter\.lfs\./i.test(key)
      )
  )
    return null;
  return read(
    '-c',
    'filter.lfs.process=',
    '-c',
    'filter.lfs.clean=',
    '-c',
    'filter.lfs.required=false',
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--ignore-submodules=dirty'
  );
}
function inspect(row) {
  const { checkout, head, branch } = row;
  const pathStatus = availability(row);
  const read = (...args) =>
    pathStatus === 'present' ? git(checkout, ...args) : null;
  const upstream = branch
    ? read('for-each-ref', '--format=%(upstream)', 'refs/heads/' + branch)
    : null;
  const counts = upstream
    ? read('rev-list', '--left-right', '--count', head + '...' + upstream)
        ?.split(/\s+/)
        .map(Number)
    : null;
  const unpublished = read('rev-list', '--count', head, '--not', '--remotes');
  const status = statusProbe(read);
  const commitTime = read('show', '-s', '--format=%ct', head);
  const dependencies =
    pathStatus !== 'present'
      ? null
      : ['turbo', 'eslint', 'prettier', 'tsc'].every(bin =>
          executable(join(checkout, 'node_modules/.bin', bin))
        );
  const hooks =
    pathStatus !== 'present'
      ? null
      : read('config', '--get', 'core.hooksPath') === '.husky/_' &&
        ['pre-commit', 'commit-msg', 'pre-push'].every(name =>
          executable(join(checkout, '.husky/_', name))
        );
  return {
    ...row,
    pathStatus,
    statusHash:
      status === null
        ? null
        : createHash('sha256').update(status).digest('hex'),
    dirty: status === null ? null : Boolean(status),
    upstream: upstream || null,
    ahead: counts?.[0] ?? null,
    behind: counts?.[1] ?? null,
    unpublished: unpublished === null ? null : Number(unpublished),
    commitAt: commitTime
      ? new Date(Number(commitTime) * 1000).toISOString()
      : null,
    dependencies,
    hooks,
    prStatus: 'offline',
    flags: [
      ...(pathStatus === 'missing' ? ['Missing'] : []),
      'Unknown',
      'Protected',
    ],
    observedAt: new Date().toISOString(),
  };
}

function pins() {
  try {
    const data = readState('pins.json');
    if (data === null) return new Set();
    if (
      data.schemaVersion === 1 &&
      Array.isArray(data.ids) &&
      data.ids.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))
    )
      return new Set(data.ids);
  } catch {
    /* fail closed */
  }
  return null;
}
function pullRequest(row) {
  const repository = 'groupi-app/groupi';
  row.prStatus = 'unknown';
  if (
    !row.branch ||
    row.pathStatus !== 'present' ||
    !/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)groupi-app\/groupi(?:\.git)?$/.test(
      git(row.checkout, 'remote', 'get-url', 'origin')
    )
  )
    return;
  row.repository = repository;
  const data = probe(
    'gh',
    [
      'api',
      '--hostname',
      'github.com',
      '--method',
      'GET',
      'repos/' + repository + '/pulls',
      '-f',
      'state=all',
      '-f',
      'head=groupi-app:' + row.branch,
      '-f',
      'per_page=100',
      '--jq',
      'map({number,state,updated_at,merged_at,merge_commit_sha,head:{ref:.head.ref,sha:.head.sha,repo:{full_name:.head.repo.full_name}},base:{ref:.base.ref,sha:.base.sha,repo:{full_name:.base.repo.full_name}}})',
    ],
    row.checkout,
    { ...process.env, GH_PROMPT_DISABLED: '1' }
  );
  try {
    const prs = JSON.parse(data);
    if (!Array.isArray(prs) || prs.length >= 100) return;
    if (!prs.length) {
      row.prStatus = 'none';
      return;
    }
    const matches = prs.filter(
      pr =>
        pr.head.repo.full_name === repository &&
        pr.base.repo.full_name === repository &&
        pr.head.ref === row.branch &&
        pr.head.sha === row.head &&
        pr.base.ref === row.target &&
        Number.isSafeInteger(pr.number)
    );
    if (matches.length !== 1) return;
    const pr = matches[0];
    row.pr = pr.number;
    row.baseSha = /^[a-f0-9]{40}$/.test(pr.base.sha) ? pr.base.sha : null;
    row.prUpdatedAt = Number.isFinite(Date.parse(pr.updated_at))
      ? new Date(pr.updated_at).toISOString()
      : null;
    row.multiplePRs = prs.length !== 1;
    row.mergedAt = Number.isFinite(Date.parse(pr.merged_at))
      ? new Date(pr.merged_at).toISOString()
      : null;
    if (pr.state === 'open') {
      row.prStatus = 'open';
      row.flags.push('Open PR');
    } else if (pr.state === 'closed' && pr.merged_at === null)
      row.prStatus = 'closed';
    else if (
      pr.state === 'closed' &&
      Number.isFinite(Date.parse(pr.merged_at)) &&
      /^[0-9a-f]{40}$/.test(pr.merge_commit_sha) &&
      row.unpublished === 0
    ) {
      row.prStatus = 'merged';
      row.mergeCommit = pr.merge_commit_sha;
      row.flags.push('Merged');
    }
  } catch {
    /* malformed or unavailable GitHub evidence */
  }
}
function sessions(rows) {
  const rex = (...args) =>
    JSON.parse(
      probe('rex', ['--autostart=false', ...args], process.cwd(), {
        ...local,
        REX_BLOCK: process.env.REX_BLOCK,
      })
    );
  let complete = true;
  for (const row of rows) row.sessions = [];
  try {
    const host = rex('whoami', '--json').host_id;
    if (!host) return false;
    for (const { session_id: id } of rex('session', 'list', '--json')
      .sessions) {
      if (!/^session:[a-zA-Z0-9-]+$/.test(id)) return false;
      const blocks = rex('block', 'ls', '-s', id, '--json').blocks;
      for (const b of blocks) {
        if (
          b.host_id !== host ||
          b.creator_name !== 'com.superlogical.terminal' ||
          b.block_id === process.env.REX_BLOCK
        )
          continue;
        const proc = rex(
          'block',
          'call',
          '-s',
          id,
          '-b',
          b.block_id,
          'process'
        );
        const path = canonical(proc?.foreground?.cwd ?? proc?.child?.cwd);
        if (!path) {
          complete = false;
          continue;
        }
        const match = rows
          .filter(
            r =>
              r.pathStatus === 'present' &&
              (r.checkout === path || path.startsWith(r.checkout + '/'))
          )
          .sort((a, b) => b.checkout.length - a.checkout.length)[0];
        if (match && !match.sessions.includes(id)) match.sessions.push(id);
      }
    }
    return complete;
  } catch {
    return false;
  }
}
// v1 producer contract for private tasks/<taskId>/association.json:
// {schemaVersion:1,taskId,checkoutId,head,branch,target,status,updatedAt,
//  issue?,threadId?,verificationId?}. Use the inventory id as checkoutId,
// a full SHA, branch name (null when detached), target test/main/develop,
// status active/waiting/completed, and an ISO timestamp. Publish with
// writeState. Association is display evidence only. Never store task text.
// Pins are independently managed as pins.json {schemaVersion:1,ids:[checkoutId]}.
function associations(rows) {
  const rexAvailable = sessions(rows);
  let tasksAvailable = true;
  const unresolvedOwners = new Set();
  for (const r of rows) r.tasks = [];
  const identifier = /^[A-Za-z0-9_-]{1,128}$/;
  try {
    for (const taskId of listState('tasks')) {
      const a = readState('tasks/' + taskId + '/association.json');
      if (a === null) continue;
      const {
        checkoutId,
        branch,
        head,
        target,
        status,
        updatedAt,
        issue,
        threadId,
        verificationId,
      } = a;
      if (
        a.schemaVersion !== 1 ||
        a.taskId !== taskId ||
        !identifier.test(taskId) ||
        !['test', 'develop', 'main'].includes(target) ||
        !['active', 'waiting', 'completed'].includes(status) ||
        !Number.isFinite(Date.parse(updatedAt)) ||
        Date.parse(updatedAt) > Date.now()
      ) {
        tasksAvailable = false;
        continue;
      }
      const row = rows.find(r => r.id === checkoutId);
      if (!row) continue;
      if (
        row.head !== head ||
        row.branch !== branch ||
        row.pathStatus !== 'present'
      ) {
        // Unfinished work may still own the path after a switch or new commit.
        if (status !== 'completed') unresolvedOwners.add(checkoutId);
        continue;
      }
      row.tasks.push({
        taskId,
        target,
        status,
        updatedAt: new Date(updatedAt).toISOString(),
        issue: Number.isSafeInteger(issue) ? issue : null,
        threadId:
          typeof threadId === 'string' && identifier.test(threadId)
            ? threadId
            : null,
        verificationId:
          typeof verificationId === 'string' && identifier.test(verificationId)
            ? verificationId
            : null,
      });
    }
  } catch {
    tasksAvailable = false;
  }
  for (const r of rows) {
    r.rexAvailable = rexAvailable;
    r.tasksAvailable = tasksAvailable;
    r.ambiguous =
      unresolvedOwners.has(r.id) || r.tasks.length > 1 || r.sessions.length > 1;
    r.target = r.tasks.length > 1 ? null : (r.tasks[0]?.target ?? 'test');
    if (r.sessions.length || r.tasks.some(t => t.status === 'active'))
      r.flags.push('Active');
    if (r.tasks.some(t => t.status === 'waiting')) r.flags.push('Waiting');
    if (r.tasks.some(t => t.status === 'completed')) r.flags.push('Completed');
    r.lastActivityAt = r.sessions.length
      ? new Date().toISOString()
      : (r.tasks
          .map(t => t.updatedAt)
          .sort()
          .at(-1) ?? null);
  }
}
// Plans never consume or publish the display cache.
export function inspectTarget(id, online) {
  const identity = {
    host: hostname(),
    checkout: canonical(git(process.cwd(), 'rev-parse', '--show-toplevel')),
    commonDir: common(process.cwd()),
  };
  if (!identity.checkout || !identity.commonDir) throw Error();
  const selected = registrations(identity).filter(r => r.id === id);
  if (selected.length !== 1) throw Error();
  const row = inspect(selected[0]);
  associations([row]);
  row.pinned = pins()?.has(id) ?? null;
  if (online) pullRequest(row);
  if (row.prStatus === 'none') {
    // A cached remote-tracking ref cannot prove a no-PR branch is published.
    const remoteSha = branch =>
      probe(
        'gh',
        [
          'api',
          '--hostname',
          'github.com',
          'repos/' +
            row.repository +
            '/git/ref/heads/' +
            branch.split('/').map(encodeURIComponent).join('/'),
          '--jq',
          '.object.sha',
        ],
        row.checkout,
        { ...process.env, GH_PROMPT_DISABLED: '1' }
      );
    if (!row.target || remoteSha(row.branch) !== row.head)
      row.prStatus = 'unknown';
    else {
      const base = remoteSha(row.target);
      if (/^[a-f0-9]{40}$/.test(base)) row.baseSha = base;
      else row.prStatus = 'unknown';
    }
  }
  return row;
}

function inventory() {
  const args = process.argv.slice(2);
  const selected = args.indexOf('--selected');
  const id = selected < 0 ? null : args.splice(selected, 2)[1];
  if (
    (selected >= 0 && !/^[a-f0-9]{64}$/.test(id)) ||
    args.some(a => !['--json', '--cached', '--online'].includes(a))
  )
    throw Error();
  const identity = {
    host: hostname(),
    checkout: canonical(git(process.cwd(), 'rev-parse', '--show-toplevel')),
    commonDir: common(process.cwd()),
  };
  if (!identity.checkout || !identity.commonDir) throw Error();
  const key = createHash('sha256')
    .update(JSON.stringify([identity.host, identity.commonDir]))
    .digest('hex');
  let indexStatus = 'ready',
    cached = false,
    worktrees;
  function load() {
    try {
      const index = readState('index.json');
      if (
        index?.schemaVersion === 1 &&
        index.repositories &&
        typeof index.repositories === 'object' &&
        !Array.isArray(index.repositories)
      )
        return index;
    } catch {
      /* rebuild */
    }
    return { schemaVersion: 1, repositories: {} };
  }
  if (args.includes('--cached') && !args.includes('--online')) {
    const rows = load().repositories[key];
    if (
      Array.isArray(rows) &&
      rows.length &&
      rows.every(
        r =>
          r?.commonDir === identity.commonDir &&
          r.host === identity.host &&
          Array.isArray(r.flags) &&
          typeof r.checkout === 'string' &&
          r.id === checkoutId(r) &&
          Array.isArray(r.tasks) &&
          Array.isArray(r.sessions) &&
          Number.isFinite(Date.parse(r.observedAt))
      )
    ) {
      worktrees = rows;
      cached = true;
    }
  }
  if (!cached) {
    worktrees = registrations(identity).map(inspect);
    associations(worktrees);
    for (const row of worktrees) {
      if (args.includes('--online')) pullRequest(row);
    }
    try {
      const root = stateDir().toLowerCase() + '/';
      if (
        [identity.commonDir, ...worktrees.map(row => row.checkout)].some(path =>
          root.startsWith(path.toLowerCase() + '/')
        )
      )
        throw Error();
      withLock('index', () => {
        const index = load();
        index.repositories[key] = worktrees;
        writeState('index.json', index);
      });
    } catch {
      indexStatus = 'unavailable';
    }
  }
  const pinned = pins();
  for (const row of worktrees) {
    row.pinned = pinned?.has(row.id) ?? null;
    row.ageMs = Math.max(0, Date.now() - Date.parse(row.observedAt));
    // This display-only scan cannot prove inactivity or ignored-data safety.
    row.unknownSources = ['ignored data', 'non-Rex processes'];
    if (!row.rexAvailable) row.unknownSources.push('Rex');
    if (!row.tasksAvailable) row.unknownSources.push('tasks');
    if (row.prStatus === 'offline' || row.prStatus === 'unknown')
      row.unknownSources.push('GitHub');
    if (row.ambiguous) row.unknownSources.push('owner');
    if (row.pathStatus !== 'present' || row.dirty === null)
      row.unknownSources.push('checkout');
    if (row.pinned === null) row.unknownSources.push('pins');
  }
  const selectedId =
    worktrees.find(r => (id ? r.id === id : r.checkout === identity.checkout))
      ?.id ?? null;
  return createReport({
    stage: 'inventory',
    identity,
    worktrees,
    selectedId,
    indexStatus,
    cached,
    checks: [
      {
        id: 'index',
        status: indexStatus === 'ready' ? 'ready' : 'warning',
        reason: indexStatus,
      },
      {
        id: 'pins',
        status: pinned ? 'ready' : 'warning',
        reason: pinned
          ? 'Pins available'
          : 'Unknown pins, all checkouts protected',
      },
    ],
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    const report = inventory();
    if (!process.argv.includes('--json'))
      for (const row of report.worktrees)
        console.log(
          row.id,
          JSON.stringify(row.checkout),
          row.branch ?? 'detached',
          row.flags.join(', '),
          row.observedAt,
          JSON.stringify({
            cached: report.cached,
            dirty: row.dirty,
            pinned: row.pinned,
            unpublished: row.unpublished,
            hooks: row.hooks,
            dependencies: row.dependencies,
            pr: row.prStatus,
            sessions: row.sessions,
            tasks: row.tasks,
            unknown: row.unknownSources,
          })
        );
    printReport(report);
  } catch {
    printReport(
      createReport({
        stage: 'inventory',
        checks: [
          {
            id: 'inventory',
            status: 'blocked',
            required: true,
            reason: 'Check options and Git registrations',
          },
        ],
      })
    );
  }
