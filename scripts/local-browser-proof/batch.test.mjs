import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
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
  assert.equal(verdict(edit), 'ELIGIBLE');
  assert.equal(
    verdict({
      ...withPr({ body: marker + '\r\n' }),
      changes: { body: { from: null } },
      sender: { login: actor.login, id: actor.id },
    }),
    'ELIGIBLE'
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
    verdict({ ...edit, sender: { ...actor, type: 'Bot' } }),
    'WRONG_ACTOR_TYPE'
  );
  assert.equal(
    verdict({ ...edit, sender: { ...actor, id: 99 } }),
    'WRONG_AUTHOR'
  );
});

test('binds authority metadata to the event’s author, revision, repository and exact body', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/local-browser-proof.yml', import.meta.url),
    'utf8'
  );
  const metadataFilter = workflow.match(
    /--arg repository "\$GITHUB_REPOSITORY_ID" --arg actor "\$GITHUB_ACTOR_ID" '\n([\s\S]+?)\n\s*' "\$metadata"/
  )?.[1];
  const permissionFilter = workflow.match(
    /elif jq -e --arg actor "\$GITHUB_ACTOR_ID" '\n([\s\S]+?)\n\s*' "\$authority"/
  )?.[1];
  assert.ok(metadataFilter);
  assert.ok(permissionFilter);

  const user = { id: 12, type: 'User' };
  const ref = (sha, name) => ({
    sha: sha.repeat(40),
    ref: name,
    repo: { id: 42 },
  });
  const pr = {
    id: 100,
    number: 11,
    state: 'open',
    user,
    body: 'Proof request\n<!-- run-local-browser-feasibility -->',
    head: ref('a', 'feature'),
    base: ref('b', 'test'),
    author_association: 'COLLABORATOR',
  };
  const directory = mkdtempSync(path.join(tmpdir(), 'groupi-proof-authority-'));
  try {
    const event = path.join(directory, 'event.json');
    writeFileSync(event, JSON.stringify({ pull_request: pr }));
    const matches = metadata =>
      spawnSync(
        'jq',
        [
          '-e',
          '--slurpfile',
          'edit',
          event,
          '--arg',
          'repository',
          '42',
          '--arg',
          'actor',
          '12',
          metadataFilter,
        ],
        { input: JSON.stringify(metadata), encoding: 'utf8' }
      ).status === 0;
    assert.equal(matches(pr), true);
    assert.equal(matches({ ...pr, number: 5 }), false);
    assert.equal(matches({ ...pr, id: 99 }), false);
    assert.equal(matches({ ...pr, user: { ...user, id: 13 } }), false);
    assert.equal(matches({ ...pr, body: pr.body + '\nStale edit' }), false);
    assert.equal(matches({ ...pr, head: ref('c', 'feature') }), false);
    assert.equal(matches({ ...pr, base: ref('c', 'test') }), false);
    assert.equal(
      matches({ ...pr, head: { ...pr.head, repo: { id: 43 } } }),
      false
    );
    assert.equal(matches({ ...pr, state: 'closed' }), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const isAdmin = metadata =>
    spawnSync('jq', ['-e', '--arg', 'actor', '12', permissionFilter], {
      input: JSON.stringify(metadata),
      encoding: 'utf8',
    }).status === 0;
  const admin = { permission: 'admin', role_name: 'admin', user };
  assert.equal(isAdmin(admin), true);
  assert.equal(isAdmin({ ...admin, role_name: 'maintain' }), false);
  assert.equal(isAdmin({ ...admin, permission: 'write' }), false);
  assert.equal(isAdmin({ ...admin, user: { ...user, id: 13 } }), false);
  assert.equal(isAdmin({ ...admin, user: { ...user, type: 'Bot' } }), false);
});

test('authenticated metadata fetch reports only a safe failure status', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/local-browser-proof.yml', import.meta.url),
    'utf8'
  );
  const script = workflow.match(
    /- name: Bind GitHub PR metadata to the triggering edit\n[\s\S]+?run: \|\n((?: {10}[^\n]*\n)+)/
  )?.[1];
  assert.ok(script);
  const directory = mkdtempSync(path.join(tmpdir(), 'groupi-proof-http-'));
  try {
    const event = path.join(directory, 'event.json');
    const output = path.join(directory, 'outputs');
    writeFileSync(event, JSON.stringify({ pull_request: { number: 11 } }));
    writeFileSync(
      path.join(directory, 'curl'),
      [
        '#!/bin/bash',
        'IFS= read -r auth',
        '[[ "$auth" == \'header = "Authorization: Bearer fixture-token"\' ]] || exit 5',
        '[[ "$*" == *"--max-redirs 0"* && "$*" == *"https://api.github.com/repos/example/groupi/pulls/11" ]] || exit 5',
        'printf 403',
      ].join('\n'),
      { mode: 0o700 }
    );

    const result = spawnSync('bash', ['-e', '-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: directory + path.delimiter + process.env.PATH,
        AUTHORITY_TOKEN: 'fixture-token',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_ACTOR_ID: '12',
        GITHUB_REPOSITORY: 'example/groupi',
        GITHUB_EVENT_PATH: event,
        GITHUB_OUTPUT: output,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout.trim(),
      'Feasibility opt-in skipped (PR_METADATA_UNAVAILABLE, 403)'
    );
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-token/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
