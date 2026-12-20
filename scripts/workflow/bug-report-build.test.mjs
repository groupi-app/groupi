import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import '../sentry-build-options.test.mjs';

test('both report routes fit the Vercel limit and allow the proxy timeouts', () => {
  const routes = new URL(
    '../../packages/web/app/api/bug-reports/',
    import.meta.url
  );
  for (const path of ['route.ts', 'receipt/route.ts']) {
    const source = readFileSync(new URL(path, routes), 'utf8');
    // The proxy allows 10s for the body and 45s for the upstream request.
    assert.match(source, /^export const maxDuration = 60;/m);
  }
});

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
