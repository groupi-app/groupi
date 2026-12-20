import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const admin = readFileSync(new URL('./admin.mjs', import.meta.url), 'utf8');
const proof = 'deliveryCapture/queries:proof';

test('offline push reports only a fixed category for Sharp loader failures', () => {
  for (const cause of ['Cannot find module sharp', 'unrelated']) {
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `globalThis.fetch = async () => new Response("private ${cause}", { status: 400 });\n` +
          admin,
        '--',
        'push',
      ],
      {
        encoding: 'utf8',
        env: { CONVEX_SELF_HOSTED_ADMIN_KEY: 'offline' },
        input: JSON.stringify({
          adminKey: 'groupi-bundle-placeholder',
          nodeDependencies: [],
        }),
      }
    );
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, /private|Cannot find module|unrelated/);
    assert.equal(result.stderr.includes('sharp-load'), cause !== 'unrelated');
  }
});

// Exercise the same standalone module as the pinned supervisor, without a server.
function exercise(responses, path = proof) {
  const mock = `
    const responses = ${JSON.stringify(responses)};
    globalThis.fetch = async () => {
      console.error('probe');
      const next = responses.shift();
      if (next === 'reset') throw new TypeError('private', { cause: { code: 'ECONNRESET' } });
      if (next === 'timeout') throw new DOMException('private', 'TimeoutError');
      if (next === 'invalid') return new Response('invalid private response');
      if (next === 'rejected') return Response.json({status:'error', errorMessage:'private'});
      if (typeof next === 'number') return new Response('private', {status: next});
      return Response.json({status:'success', value: next});
    };
  `;
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', mock + admin, '--', 'run', path, '{}'],
    { encoding: 'utf8', env: { CONVEX_SELF_HOSTED_ADMIN_KEY: 'offline' } }
  );
  assert.ifError(result.error);
  assert.doesNotMatch(result.stderr, /private/);
  return {
    attempts: result.stderr.split('\n').filter(line => line === 'probe').length,
    status: result.status,
    output: result.stdout.trim(),
  };
}

test('capture readiness tolerates transient transport and gateway failures', () => {
  for (const first of ['reset', 'timeout', 502, 503, 504]) {
    assert.deepEqual(exercise([first, 'ready']), {
      attempts: 2,
      status: 0,
      output: '"ready"',
    });
  }
});

test('capture readiness stops after three attempts', () => {
  assert.deepEqual(exercise([503, 503, 503, 'ready']), {
    attempts: 3,
    status: 1,
    output: '',
  });
});

test('authorization, invalid responses and failed proofs stay terminal', () => {
  for (const first of [401, 403, 'invalid', 'rejected']) {
    assert.deepEqual(exercise([first, 'ready']), {
      attempts: 1,
      status: 1,
      output: '',
    });
  }
  // A returned proof is passed directly to the runner's strict jq validation.
  assert.deepEqual(exercise([{ runId: 'wrong' }, 'ready']), {
    attempts: 1,
    status: 0,
    output: '{"runId":"wrong"}',
  });
});

test('a transient error never replays a mutation', () => {
  assert.deepEqual(
    exercise([503, 'ready'], 'deliveryCapture/mutations:retire'),
    {
      attempts: 1,
      status: 1,
      output: '',
    }
  );
});
