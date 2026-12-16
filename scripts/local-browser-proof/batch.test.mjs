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
  const actor = { login: 'owner', id: 12, type: 'User' };
  const verdict = (event, attempt = '1') =>
    spawnSync(
      'jq',
      [
        '-er',
        '--arg',
        'attempt',
        attempt,
        '--arg',
        'repository',
        'example/groupi',
        '--arg',
        'repository_id',
        '42',
        '--arg',
        'actor',
        'owner',
        '--arg',
        'actor_id',
        '12',
        '-f',
        trigger,
      ],
      { input: JSON.stringify(event), encoding: 'utf8' }
    ).stdout.trim();
  const edit = {
    action: 'edited',
    sender: actor,
    changes: { body: { from: 'Prior text' } },
    pull_request: {
      body: 'New text\n' + marker,
      head: { repo: { id: 42 } },
      user: actor,
      author_association: 'MEMBER',
    },
  };
  const withPr = changes => ({
    ...edit,
    pull_request: { ...edit.pull_request, ...changes },
  });
  assert.equal(verdict(edit), 'APPROVED');
  assert.equal(
    verdict({
      ...withPr({ body: marker + '\r\n' }),
      changes: { body: { from: null } },
      sender: { login: actor.login, id: actor.id },
    }),
    'APPROVED'
  );
  assert.equal(verdict(edit, '2'), 'NOT_FIRST_ATTEMPT');
  assert.equal(verdict({ ...edit, action: 'synchronize' }), 'NOT_EDITED');
  assert.equal(
    verdict({ ...edit, changes: { title: { from: 'Title' } } }),
    'BODY_NOT_EDITED'
  );
  assert.equal(
    verdict({ ...edit, changes: { body: { from: marker } } }),
    'MARKER_NOT_NEW'
  );
  assert.equal(verdict(withPr({ body: ' ' + marker })), 'MARKER_NOT_EXACT');
  assert.equal(
    verdict(withPr({ body: marker + '\n' + marker })),
    'MARKER_NOT_EXACT'
  );
  assert.equal(
    verdict(withPr({ head: { repo: { id: 99 } } })),
    'WRONG_REPOSITORY'
  );
  assert.equal(
    verdict(withPr({ author_association: 'CONTRIBUTOR' })),
    'WRONG_ASSOCIATION'
  );
  assert.equal(
    verdict({ ...edit, sender: { ...actor, type: 'Bot' } }),
    'WRONG_ACTOR_TYPE'
  );
  assert.equal(
    verdict({ ...edit, sender: { ...actor, id: 99 } }),
    'WRONG_AUTHOR'
  );
});
