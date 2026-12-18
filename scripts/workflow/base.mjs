import process from 'node:process';
import { readFileSync, lstatSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

export function git(cwd, ...args) {
  const {
    PATH,
    HOME,
    USERPROFILE,
    SystemRoot,
    GIT_CONFIG_NOSYSTEM,
    GIT_CONFIG_GLOBAL,
  } = process.env;
  return execFileSync(
    'git',
    ['--no-lazy-fetch', '--no-replace-objects', ...args],
    {
      env: {
        PATH,
        HOME,
        USERPROFILE,
        SystemRoot,
        GIT_CONFIG_NOSYSTEM,
        GIT_CONFIG_GLOBAL,
        GIT_ALLOW_PROTOCOL: '',
        GIT_OPTIONAL_LOCKS: '0',
      },
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    }
  );
}

export function eventPR(env = process.env) {
  if (!['pull_request', 'pull_request_target'].includes(env.GITHUB_EVENT_NAME))
    return;
  const repository = 'groupi-app/groupi';
  if (
    env.GITHUB_EVENT_NAME !== 'pull_request' ||
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REPOSITORY !== repository ||
    !lstatSync(env.GITHUB_EVENT_PATH).isFile()
  )
    throw Error('Expected a Groupi pull request runner event');
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const pr = event.pull_request;
  if (
    !Number.isSafeInteger(pr?.number) ||
    pr.number <= 0 ||
    pr.number !== event.number ||
    env.GITHUB_REF !== 'refs/pull/' + pr.number + '/merge' ||
    event.repository?.full_name !== repository ||
    pr.base?.repo?.full_name !== repository ||
    !pr.head?.repo?.full_name ||
    !pr.head.ref ||
    !shaPattern.test(env.GITHUB_SHA) ||
    ![pr.head.sha, pr.merge_commit_sha].includes(env.GITHUB_SHA)
  )
    throw Error('Incomplete or conflicting runner and PR metadata');
  return pr;
}

export const shaPattern = /^[a-f0-9]{40}$/;
// Supply pr only from verified GitHub metadata or the runner event.
export function resolveBase({
  cwd = process.cwd(),
  target,
  head,
  pr,
  final = false,
} = {}) {
  if (pr) {
    if (
      !pr.base?.ref ||
      !shaPattern.test(pr.base.sha) ||
      !shaPattern.test(pr.head?.sha)
    )
      throw Error('Incomplete PR revisions');
    if (
      (target !== undefined && target !== pr.base.ref) ||
      (head !== undefined && head !== pr.head.sha)
    )
      throw Error('Requested target or revision conflicts with the PR');
    const origin = git(cwd, 'config', '--get', 'remote.origin.url').trim();
    if (
      !/^(?:https:\/\/github\.com\/|git@github\.com:)groupi-app\/groupi(?:\.git)?$/i.test(
        origin
      )
    )
      throw Error('Expected Groupi origin');
    const checkout = git(cwd, 'rev-parse', 'HEAD').trim();
    if (
      pr.head.sha === pr.base.sha ||
      (checkout !== pr.head.sha &&
        (checkout !== pr.merge_commit_sha ||
          git(cwd, 'show', '-s', '--format=%P', checkout).trim() !==
            pr.base.sha + ' ' + pr.head.sha))
    )
      throw Error('Expected exact PR head or its two-parent merge checkout');
    target = pr.base.ref;
    head = pr.head.sha;
  } else if (final) throw Error('Final readiness needs verified PR revisions');
  target ??= 'test';
  if (!['test', 'main', 'develop'].includes(target))
    throw Error('Unsupported destination');
  if (head !== undefined && !shaPattern.test(head))
    throw Error('Expected a full head SHA');
  const resolve = ref =>
    git(
      cwd,
      'rev-parse',
      '--verify',
      '--end-of-options',
      ref + '^{commit}'
    ).trim();
  let base;
  if (pr) base = resolve(pr.base.sha);
  else {
    try {
      base = resolve('refs/remotes/origin/' + target);
    } catch {
      base = resolve('refs/heads/' + target);
    }
  }
  const workingTree = head === undefined;
  head = resolve(head ?? 'HEAD');
  const mergeBase = git(cwd, 'merge-base', '--all', base, head).trim();
  if (!shaPattern.test(mergeBase))
    throw Error('Missing or ambiguous merge base');
  if (git(cwd, 'rev-parse', '--is-shallow-repository').trim() === 'true')
    throw Error('Verify ancestry in a full checkout');
  const promotion =
    target === 'main' &&
    (pr
      ? pr.head.ref === 'test' &&
        !!pr.base.repo?.full_name &&
        pr.base.repo.full_name === pr.head.repo?.full_name
      : workingTree && git(cwd, 'branch', '--show-current').trim() === 'test');
  return {
    target,
    base,
    head,
    mergeBase,
    freshness: pr ? 'event-snapshot' : 'local',
    workingTree,
    promotion,
  };
}
