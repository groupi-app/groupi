import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const fullRevision = value =>
  typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

function components(path) {
  if (/^(docs\/.*\.md|README\.md|GLOSSARY\.md)$/.test(path)) return [];
  if (path.startsWith('packages/web/')) return ['web'];
  if (
    path.startsWith('convex/') &&
    !/^convex\/(?:_generated\/|schema\.ts$|package\.json$|tsconfig\.json$)/.test(
      path
    )
  )
    return ['backend'];
  // Shared packages, generated contracts, root configuration and every unknown
  // path opt both components into deployment.
  return ['web', 'backend'];
}

export function stagingRolloutSource(revision, { cwd, configuration }) {
  if (!fullRevision(revision)) throw new Error('Invalid source revision');
  const git = (...args) =>
    execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
  const tree = git('rev-parse', '--verify', `${revision}^{tree}`)
    .toString('ascii')
    .trim();
  const digests = {};
  for (const component of ['web', 'backend']) {
    const config = configuration?.[component];
    // These are verified, public policy revision identifiers. Secret values
    // and provider environment dumps must never be passed to this function.
    if (!fullRevision(config)) throw new Error('Unknown staging configuration');
    digests[component] = createHash('sha256').update(
      `staging-rollout-v1\0${config}\0`
    );
  }
  for (const entry of git('ls-tree', '-rz', '--full-tree', tree)
    .toString('utf8')
    .split('\0')) {
    if (!entry) continue;
    const path = entry.slice(entry.indexOf('\t') + 1);
    for (const component of components(path)) {
      digests[component].update(entry).update('\0');
    }
  }
  return {
    revision,
    tree,
    components: Object.fromEntries(
      Object.entries(digests).map(([component, digest]) => [
        component,
        digest.digest('hex'),
      ])
    ),
  };
}
