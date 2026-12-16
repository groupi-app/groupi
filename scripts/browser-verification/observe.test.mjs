import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('a duplicate request replays its original receipt and failure status; pending requests fail explicitly', t => {
  const directory = mkdtempSync(join(tmpdir(), 'groupi-observe-replay-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const revision = 'a'.repeat(40);
  const event = join(directory, 'event.json');
  const config = join(directory, 'config.json');
  const summary = join(directory, 'summary.md');
  writeFileSync(join(directory, 'git'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  writeFileSync(event, JSON.stringify({ inputs: { revision } }));
  writeFileSync(
    config,
    JSON.stringify({ repository: directory, stateDirectory: directory })
  );
  const database = new DatabaseSync(join(directory, 'observations.sqlite'));
  t.after(() => database.close());
  database.exec(`CREATE TABLE observations (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, revision TEXT NOT NULL,
    runId TEXT, status TEXT, report TEXT
  )`);
  const insert = database.prepare(
    'INSERT INTO observations (id, kind, revision, status, report) VALUES (?, ?, ?, ?, ?)'
  );
  const observe = (id, output) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./observe.mjs', import.meta.url)), output],
      {
        env: {
          PATH: directory + ':' + process.env.PATH,
          GROUPI_VERIFICATION_CONFIG: config,
          GITHUB_REPOSITORY: 'groupi-app/groupi',
          GITHUB_EVENT_PATH: event,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_RUN_ID: id,
          GITHUB_REF: 'refs/heads/main',
          GITHUB_STEP_SUMMARY: summary,
        },
      }
    );
  for (const [id, status, exitCode] of [
    ['1', 'clean', 0],
    ['2', 'product-failure', 1],
  ]) {
    const original = {
      status,
      revision,
      environment: 'verified',
      isolation: true,
      cleanup: { status: 'confirmed', evidenceId: 'original-receipt' },
      browsers: [],
      streak: 4,
    };
    insert.run(
      'candidate-' + id,
      'candidate',
      revision,
      status,
      JSON.stringify(original)
    );
    const output = join(directory, id + '.json');
    assert.equal(observe(id, output).status, exitCode);
    assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), original);
  }

  insert.run('candidate-3', 'candidate', revision, null, null);
  const pendingOutput = join(directory, 'pending.json');
  assert.equal(observe('3', pendingOutput).status, 1);
  assert.equal(existsSync(pendingOutput), false);
  assert.match(readFileSync(summary, 'utf8'), /pending observation/);
  assert.equal(
    database.prepare('SELECT count(*) AS count FROM observations').get().count,
    3
  );
});
