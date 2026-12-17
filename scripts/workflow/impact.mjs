import process from 'node:process';
import { lstatSync, realpathSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolveBase, git, eventPR } from './base.mjs';
import { createReport, printReport } from './report.mjs';

export const groups = {
  'quality-checks': [],
  'test-builds': [],
  'test-web': ['web'],
  'test-history': ['web'],
  'test-mobile': ['mobile'],
  'test-shared': ['shared'],
  'test-convex': ['convex'],
  'test-portal': ['portal'],
  'test-sdks': ['sdk', 'python-sdk', 'cli'],
};

function ordinary(cwd, path) {
  const full = join(cwd, path);
  try {
    return realpathSync(full) === full && lstatSync(full).isFile();
  } catch {
    return false;
  }
}

function changes(cwd, { mergeBase, head, workingTree }) {
  const list = (...args) =>
    git(cwd, ...args)
      .split('\0')
      .filter(Boolean);
  // Decompose renames so the old and new owners both get coverage.
  const diff = (...args) =>
    list(
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--name-only',
      '-z',
      ...args,
      '--'
    );
  const paths = mergeBase ? diff(mergeBase, head) : [];
  if (workingTree) {
    for (const files of [
      diff('--cached', head),
      diff(),
      list('ls-files', '--others', '--exclude-standard', '-z'),
    ])
      for (const path of files) paths.push(path);
  }
  return [...new Set(paths)].sort();
}

const packages = [...new Set(Object.values(groups).flat())];
function downstream(cwd, comparison, affected) {
  // Source imports, generated Convex bindings and public API consumers.
  const edges = [
    ['shared', 'web'],
    ['shared', 'mobile'],
    ['shared', 'convex'],
    ['convex', 'web'],
    ['convex', 'mobile'],
    ['convex', 'portal'],
    ['convex', 'sdk'],
    ['convex', 'python-sdk'],
    ['convex', 'cli'],
    ['sdk', 'portal'],
    ['sdk', 'cli'],
    ['python-sdk', 'portal'],
  ];
  for (const pkg of packages) {
    if (pkg === 'python-sdk') continue;
    const path =
      (pkg === 'convex' ? 'convex' : 'packages/' + pkg) + '/package.json';
    if (comparison.workingTree && !ordinary(cwd, path))
      throw Error('Missing manifest');
    const manifest = JSON.parse(
      comparison.workingTree
        ? readFileSync(join(cwd, path), 'utf8')
        : git(cwd, 'show', comparison.head + ':' + path)
    );
    if (manifest.name !== '@groupi/' + pkg) throw Error('Unexpected workspace');
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      const deps = manifest[field];
      if (deps === undefined) continue;
      if (!deps || typeof deps !== 'object' || Array.isArray(deps))
        throw Error('Invalid dependency table');
      for (const [name, version] of Object.entries(deps)) {
        if (typeof version !== 'string') throw Error('Invalid version');
        if (name.startsWith('@groupi/') || version.startsWith('workspace:')) {
          const owner = name.slice(8);
          if (!name.startsWith('@groupi/') || !packages.includes(owner))
            throw Error('Unknown dependency');
          edges.push([owner, pkg]);
        }
      }
    }
  }
  for (const pkg of affected)
    for (const [owner, consumer] of edges)
      if (owner === pkg) affected.add(consumer);
}

const docs = /^(?:docs\/.*|[^/]+|\.changeset\/[^/]+)\.md$/;
const policy =
  /^(?:\.(?:github|agents|codex)\/|t3\.json$|\.cursor\/worktrees\.json$|scripts\/workflow\/|\.husky\/|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|package\.json$|\.npmrc$|turbo\.json$|tsconfig.*\.json$)/;
const sensitive =
  /auth|permissions?|access|roles?|membership|schema|contracts?|generated|package\.json$|pyproject\.toml$|requirements.*\.txt$|lock\.yaml$|\/api\/|\/rest\./i;

export function impact({
  cwd = process.cwd(),
  target,
  head,
  pr,
  push = false,
  kickoff = [],
} = {}) {
  cwd = realpathSync(cwd);
  const problems = [];
  let comparison = null,
    paths = [];
  try {
    comparison = resolveBase({ cwd, target, head, pr });
  } catch {
    problems.push('Base or revision unavailable');
  }
  try {
    if (comparison) paths = changes(cwd, comparison);
    else if (!head && !pr)
      paths = changes(cwd, { head: 'HEAD', workingTree: true });
  } catch {
    problems.push('Git diff unavailable');
  }

  const eligiblePaths = paths.filter(
    path =>
      comparison?.workingTree &&
      ordinary(cwd, path) &&
      /\.(?:[mc]?[jt]sx?|json|mdx?|css|ya?ml)$/.test(path)
  );
  const preExisting = paths.filter(path => kickoff.includes(path));

  const affected = new Set();
  for (const path of paths) {
    const owner = path.startsWith('convex/')
      ? 'convex'
      : path.match(/^packages\/([^/]+)\//)?.[1];
    if (packages.includes(owner) && !path.includes('\uFFFD'))
      affected.add(owner);
    else if (
      !docs.test(path) &&
      !policy.test(path) &&
      !problems.includes('Unknown path')
    )
      problems.push('Unknown path');
  }
  try {
    if (comparison) downstream(cwd, comparison, affected);
  } catch {
    problems.push('Workspace graph unavailable');
  }
  const unresolved = problems.length > 0;
  const needsGeneration = paths.some(
    path => /^convex\/.*\.[jt]s$/.test(path) && !path.includes('.test.')
  );
  const critical = paths.some(path =>
    /migrat|destructive|purge|wipe/i.test(path)
  );
  const high =
    unresolved ||
    needsGeneration ||
    paths.some(path => sensitive.test(path) || policy.test(path));
  const risk = critical
    ? 'critical'
    : high
      ? 'high'
      : affected.has('shared')
        ? 'medium'
        : affected.size
          ? 'low'
          : 'minimal';
  const broad =
    problems.join(', ') ||
    (push ? 'Push events always use full coverage' : '') ||
    (critical
      ? 'Separate review and execution approval required'
      : high
        ? 'High risk requires comprehensive and negative checks'
        : risk === 'minimal'
          ? 'Documentation-only exclusions not enabled'
          : '');

  const checks = Object.entries(groups).map(([id, packages]) => {
    const match = packages.find(pkg => affected.has(pkg));
    const selected = broad || !packages.length || !!match;
    return {
      id,
      status: selected ? 'ready' : 'not-applicable',
      reason:
        broad ||
        (!packages.length
          ? 'Repository-wide coverage'
          : match
            ? 'Affected package ' + match
            : 'No affected consumer in ' + packages.join(', ')),
    };
  });
  if (unresolved)
    checks.push({
      id: 'comparison',
      status: 'blocked',
      required: true,
      reason: problems.join(', '),
    });
  return createReport({
    stage: 'impact',
    comparison,
    paths,
    eligiblePaths,
    preExisting,
    affected: [...affected],
    unresolved,
    risk,
    needsGeneration,
    needsTokenLint: paths.some(path => path.endsWith('.tsx')),
    checks,
    selected: checks.filter(c => c.status === 'ready').map(c => c.id),
    excluded: checks.filter(c => c.status === 'not-applicable').map(c => c.id),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean' },
      target: { type: 'string' },
      head: { type: 'string' },
      kickoff: { type: 'string', multiple: true },
    },
  });
  let pr;
  try {
    pr = eventPR();
  } catch {
    pr = {};
  }
  const push = process.env.GITHUB_EVENT_NAME === 'push';
  printReport(impact({ ...values, pr, push }));
}
