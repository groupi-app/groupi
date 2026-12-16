import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const batch = fileURLToPath(new URL('./batch.sh', import.meta.url));

function exercise({ failAt = '', scenario = 'normal', count = '5' } = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'groupi-proof-batch-'));
  try {
    const scripts = path.join(directory, 'scripts/local-browser-proof');
    const receipts = path.join(directory, 'receipts');
    mkdirSync(scripts, { recursive: true });
    writeFileSync(
      path.join(directory, 'timeout'),
      '#!/bin/bash\nshift 3\nexec "$@"\n',
      {
        mode: 0o700,
      }
    );
    writeFileSync(
      path.join(scripts, 'run.sh'),
      [
        'number=${PROOF_RECEIPT##*-}',
        'number=${number%.json}',
        'status=passed; code=0',
        'if [[ "$number" == "$FAIL_AT" ]]; then status=application-failure; code=1; fi',
        'jq -n --arg status "$status" --arg revision "$GITHUB_SHA" --arg browser "$1" --arg scenario "$2" \'{$status,$revision,$browser,$scenario, isolated:true, captureVerified:true, discarded:true, fixtureRetired:true, releaseEligible:false, injected:false}\' > "$PROOF_RECEIPT"',
        'exit "$code"',
      ].join('\n')
    );
    const run = spawnSync('bash', [batch, 'chromium', scenario, count, '12m'], {
      cwd: directory,
      env: {
        ...process.env,
        PATH: directory + path.delimiter + process.env.PATH,
        GITHUB_SHA: 'fixture-revision',
        PROOF_RECEIPT_DIR: receipts,
        FAIL_AT: failAt,
      },
      encoding: 'utf8',
    });
    let filenames = [];
    try {
      filenames = readdirSync(receipts);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return { status: run.status, filenames, stderr: run.stderr };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('runs five clean proofs with separate receipts', () => {
  const result = exercise();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.filenames.length, 5);
});

test('stops on the first failure and retains its receipt', () => {
  const result = exercise({ failAt: '2' });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.filenames.length, 2);
});

test('rejects an unbounded batch and an unconfirmed failure drill', () => {
  assert.notEqual(exercise({ count: '500' }).status, 0);
  const result = exercise({
    failAt: '1',
    scenario: 'application-failure',
    count: '1',
  });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.filenames.length, 1);
});

test('requires a firsthand body edit that adds one exact marker line', () => {
  const trigger = fileURLToPath(
    new URL('./series-trigger.jq', import.meta.url)
  );
  const marker = '<!-- run-local-browser-feasibility -->';
  const allows = event =>
    spawnSync('jq', ['-e', '-f', trigger], {
      input: JSON.stringify(event),
      encoding: 'utf8',
    }).status === 0;
  const edit = {
    action: 'edited',
    changes: { body: { from: 'Prior text' } },
    pull_request: { body: 'New text\n' + marker },
  };
  assert.equal(allows(edit), true);
  assert.equal(
    allows({
      ...edit,
      changes: { body: { from: null } },
      pull_request: { body: marker + '\r\n' },
    }),
    true
  );
  assert.equal(allows({ ...edit, action: 'synchronize' }), false);
  assert.equal(
    allows({ ...edit, changes: { title: { from: 'Title' } } }),
    false
  );
  assert.equal(allows({ ...edit, changes: { body: { from: marker } } }), false);
  assert.equal(
    allows({ ...edit, pull_request: { body: ' ' + marker } }),
    false
  );
  assert.equal(
    allows({ ...edit, pull_request: { body: marker + '\n' + marker } }),
    false
  );
});
