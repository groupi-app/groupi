import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import '../sentry-build-options.test.mjs';

test('Convex resolves the external Sharp package from the workspace root', () => {
  const root = new URL('../../', import.meta.url);
  const json = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  assert.ok(json('convex.json').node.externalPackages.includes('sharp'));
  assert.ok(json('package.json').dependencies.sharp);
  // The CLI compares the literal module paths before resolving pnpm symlinks.
  const backend = json('convex/package.json');
  for (const group of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    assert.equal(backend[group]?.sharp, undefined);
  }
  assert.ok(existsSync(new URL('node_modules/sharp/package.json', root)));
  assert.equal(existsSync(new URL('convex/node_modules/sharp', root)), false);
});
