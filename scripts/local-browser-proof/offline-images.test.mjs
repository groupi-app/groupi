import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateImages } from './offline-images.mjs';

test('offline browser fixtures cannot accept or forward screenshots', async () => {
  assert.deepEqual(await validateImages([]), []);
  await assert.rejects(validateImages([{ bytes: new ArrayBuffer(0) }]));
  await assert.rejects(validateImages({ length: 0 }));
});

test('only the disposable image replaces the native decoder after compilation', () => {
  const docker = readFileSync(new URL('./Dockerfile', import.meta.url), 'utf8');
  const copy =
    'COPY scripts/local-browser-proof/offline-images.mjs convex/bugReports/images.ts';
  assert.ok(docker.includes('next build'));
  assert.ok(docker.indexOf(copy) > docker.indexOf('next build'));
  const decoder = readFileSync(
    new URL('../../convex/bugReports/images.ts', import.meta.url),
    'utf8'
  );
  assert.match(decoder, /import sharp from 'sharp'/);
});
