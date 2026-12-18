import console from 'node:console';
import process from 'node:process';
import { text } from 'node:stream/consumers';

import { matrix, summarize } from './ci-metrics.mjs';

const shadowMatrix = new Set([...matrix, 'Shadow selection']);

try {
  const input = JSON.parse(await text(process.stdin));
  const ids = new Set();
  for (const run of [...input.before, ...(input.after ?? [])]) {
    if (
      !Number.isSafeInteger(run.id) ||
      ids.has(run.id) ||
      !Number.isInteger(run.run_attempt) ||
      run.run_attempt < 1
    )
      throw Error();
    ids.add(run.id);
  }
  const before = summarize(input.before, matrix, shadowMatrix);
  const after = summarize(input.after ?? [], matrix, shadowMatrix);
  console.log(
    JSON.stringify({
      schemaVersion: 1,
      exitCode: 0,
      before,
      after,
      comparable: before.seconds.count >= 20 && after.seconds.count >= 20,
    })
  );
} catch {
  process.exitCode = 3;
  console.log(
    JSON.stringify({
      schemaVersion: 1,
      exitCode: 3,
      error: 'Invalid CI evidence',
    })
  );
}
