import { performance } from 'node:perf_hooks';
import process from 'node:process';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
  readFileSync,
  renameSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'picker ')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'project'),
    linked = join(home, 'linked tree'),
    nested = join(linked, 'src');
  mkdirSync(cwd);
  const env = {
    HOME: home,
    PATH: home + ':/usr/bin:/bin',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  writeFileSync(join(home, 'rex'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  const git = (...args) => execFileSync('git', args, { env, cwd });
  git('init', '-q', '-b', 'test');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=a@example.org',
    'commit',
    '--allow-empty',
    '-qm',
    'init'
  );
  git('worktree', 'add', '-qb', 'topic', linked);
  mkdirSync(nested);
  function run(...args) {
    const r = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'rex-picker.mjs'), '--json', ...args],
      { cwd, env, encoding: 'utf8' }
    );
    assert.ok(r.stdout, r.stderr);
    const report = JSON.parse(r.stdout);
    assert.equal(r.status, report.exitCode);
    return report;
  }
  const list = (...args) => run('list', '--cwd', cwd, ...args);
  const row = list('--refresh').worktrees.find(r => r.checkout === linked);
  return { home, env, git, cwd, linked, nested, list, row, run };
}

test('project, worktree and inventory shortcuts show cached rows under 300ms and preserve selection on refresh', t => {
  const { list, row, git, linked } = fixture(t);
  git('-C', linked, 'branch', '-m', 'renamed');
  for (const mode of ['projects', 'worktrees', 'inventory']) {
    const start = performance.now();
    const result = list('--mode', mode, '--selected', row.id);
    const elapsed = performance.now() - start;
    t.diagnostic(mode + ' ' + elapsed.toFixed(1) + 'ms');
    assert.ok(elapsed < 300);
    assert.equal(result.cached, true);
    if (mode !== 'projects') assert.equal(result.selectedId, row.id);
    assert.equal(result.worktrees.length, mode === 'projects' ? 1 : 2);
  }
  const refreshed = list('--selected', row.id, '--refresh');
  assert.equal(refreshed.selectedId, row.id);
  assert.equal(
    refreshed.worktrees.find(r => r.id === row.id).branch,
    'renamed'
  );
});

function terminal(t) {
  const f = fixture(t);
  const { home, row, nested, env, run } = f;
  env.NESTED = nested;
  env.OTHER = f.cwd;
  const log = join(home, 'calls');
  env.LOG = log;
  writeFileSync(
    join(home, 'rex'),
    `#!/bin/sh
echo "$*" >> "$LOG"
[ "$1" = --autostart=false ] || exit 1
shift
case "$1 $2" in
 'whoami --json') echo '{"host_id":"local","principal":{"transport":"unix"}}';;
 'client ls') if [ -n "$BUSY" ]; then
 echo '{"clients":[{"client_id":"client:one","info":{"kind":"app"},"principal":{"transport":"unix"},"connection_state":"connected"},{"client_id":"client:two","info":{"kind":"app"},"connection_state":"connected","session_ids":["session:a"]}]}'; exit; fi
 echo '[{"client_id":"client:one","info":{"kind":"app"},"principal":{"transport":"unix"},"connection_state":"connected","session_ids":["session:a"]}]' | sed "s/connected/$STATE/" | sed 's/^/{"clients":/;s/$/}/';;
 'ls --json') echo '{"sessions":[{"session_id":"session:a","label":"Groupi"},{"session_id":"session:b","label":"Groupi"}]}';;
 'api call')
 if [ "$5" = session.new_window ]; then echo '{"window_id":"window:review"}'; exit; fi
 if [ "$3" = session.create ]; then echo '{"session_id":"session:new","initial_windows":[{"window_id":"window:new"}]}'; exit; fi
 id=$(echo "$4"|cut -d: -f2)
 echo '{"windows":[{"window_id":"window:'"$id"'","label":"Workspace","layers":[{"kind":"tiled","blocks":[{"block_id":"block:'"$id"'","host_id":"local","creator_name":"com.superlogical.terminal"}]}]}]}';;
 'block call')
 if [ "$6" = block:b ] && [ -n "$PROCESS_B" ]; then echo "$PROCESS_B"; exit; fi
 path=$NESTED; if [ "$6" = block:b ] && [ -z "$DUP" ]; then path=$OTHER; fi
 echo '{"foreground":{"cwd":"'"$path"'"}}';;
 'run -s')
  while [ "$1" != -- ]; do shift; done
  shift
  echo '{"block_ids":["block:owned"],"window_id":"window:owned"}'
  if [ -n "$LOST" ]; then exit 2; fi
  if [ -n "$DUPLICATE" ]; then
    "$1" "$2" doctor --allow-rex --cwd "$NESTED" --client client:one --session session:a --json > "$DUPLICATE"
  fi
  exec "$@" >/dev/null;;
 'block close') exit 0;;
 '-C client:one') [ -z "$CONFLICT" ];;
 *) exit 1;;
esac
`
  );
  env.STATE = 'connected';
  return {
    ...f,
    open: (...args) =>
      run(
        'open',
        '--cwd',
        nested,
        '--client',
        'client:one',
        '--id',
        row.id,
        ...args
      ),
    calls: () => readFileSync(log, 'utf8'),
  };
}
test('open ignores retained exits but blocks on unknown live directories', t => {
  const { open, env } = terminal(t);
  env.PROCESS_B = '{"last_exit":{"exit_code":0},"home":"/Users/test"}';
  assert.equal(open().session, 'session:a');
  env.PROCESS_B = '{"last_exit":{"exit_code":0},"child":{"pid":123}}';
  assert.equal(open().exitCode, 2);
  env.PROCESS_B = '{}';
  assert.equal(open().exitCode, 2);
});

test('live nested checkout wins over duplicate labels after rename, ambiguous sessions require choice', t => {
  const { open, git, linked, env, calls } = terminal(t);
  git('-C', linked, 'branch', '-m', 'renamed');
  for (let i = 0; i < 2; i++) {
    const r = open();
    assert.equal(r.exitCode, 0, JSON.stringify(r));
    assert.equal(r.identity.branch, 'renamed');
    assert.equal(r.session, 'session:a');
  }
  env.DUP = '1';
  assert.equal(open().choices.length, 2);
  assert.equal(open('--session', 'session:b').session, 'session:b');
  assert.equal(calls().match(/session.select/g).length, 3);
  assert.doesNotMatch(calls(), /session.create|new_window|send|detach/);
  renameSync(linked, linked + ' moved');
  assert.equal(open().exitCode, 2);
});

test('disconnected clients and attachment conflicts refresh once with no retry or takeover', t => {
  const { open, calls, env } = terminal(t);
  env.STATE = 'disconnected';
  assert.equal(open().exitCode, 2);
  assert.equal(calls().match(/client ls/g).length, 2);
  assert.doesNotMatch(calls(), /session.select/);
  env.STATE = 'connected';
  env.CONFLICT = '1';
  assert.match(open().checks[0].reason, /attachment/);
  assert.equal(calls().match(/client ls/g).length, 4);
  assert.equal(calls().match(/session.select/g).length, 1);
  assert.doesNotMatch(calls(), /detach|restart|send/);
});

test('layouts require opt-in and create only named idle shells in the selected checkout', t => {
  const { open, calls, env, cwd, linked } = terminal(t);
  env.NESTED = cwd;
  assert.equal(open('--layout', 'mobile').exitCode, 2);
  assert.doesNotMatch(calls(), /session.create/);
  for (const layout of [
    'mobile',
    'development',
    'review',
    'backend',
    'debugging',
    'release',
  ]) {
    const r = open('--layout', layout, '--create');
    assert.equal(r.session, 'session:new');
    const line = calls()
      .trim()
      .split('\n')
      .findLast(l => l.includes('session.create'));
    const spec = JSON.parse(line.split('session.create ')[1]);
    const tree = spec.initial_windows[0].layout.split;
    const right = tree.after.split;
    for (const { block } of [tree.before, right.before, right.after]) {
      assert.deepEqual(block.options, { cwd: linked });
      assert.ok(block.label);
    }
  }
});
test('another attached app prevents selection, even with --create', t => {
  const { open, calls, env } = terminal(t);
  env.BUSY = 'yes';
  assert.equal(open('--create').exitCode, 2);
  assert.doesNotMatch(calls(), /session.select|session.create|new_window/);
});
test('a missing layout offers a separate tab and never edits the current pane', t => {
  const { open, calls } = terminal(t);
  assert.equal(open('--layout', 'review').canCreate, true);
  assert.doesNotMatch(calls(), /session.new_window/);
  const result = open('--layout', 'review', '--create');
  assert.equal(result.window, 'window:review');
  assert.match(calls(), /session.new_window .*Code Review/);
  assert.doesNotMatch(calls(), /send|detach|split -b|session.create/);
});

function controls(t) {
  const { home, linked, nested, env, calls } = terminal(t);
  const source = join(home, 'workflow');
  cpSync(import.meta.dirname, source, { recursive: true });
  writeFileSync(
    join(source, 'doctor.mjs'),
    `export function diagnose(){return {identity:{branch:'topic',head:'HEAD'},checks:[{id:'tools',required:true,status:'ready'}]}}
  if(process.argv[1]?.endsWith('/doctor.mjs')){console.log(JSON.stringify({schemaVersion:1,exitCode:Number(process.env.STATUS),checks:[{id:'tool.rex',status:process.env.STATUS==='0'?'ready':'failed',required:true,reason:'secret-token'}],openGates:process.env.STATUS==='0'?[]:['tool.rex']}))
  process.exitCode=Number(process.env.STATUS)}`
  );
  env.STATUS = '0';
  const script = join(source, 'rex-controls.mjs');
  const args = [
    '--json',
    '--cwd',
    nested,
    '--client',
    'client:one',
    '--session',
    'session:a',
  ];
  function run(...options) {
    const r = spawnSync(process.execPath, [script, ...args, ...options], {
      env,
      cwd: linked,
      encoding: 'utf8',
    });
    assert.ok(r.stdout, r.stderr);
    const result = JSON.parse(r.stdout);
    assert.equal(r.status, result.exitCode);
    return result;
  }
  return { run, env, calls, linked, home };
}

test('verification menu identifies the current checkout without launching checks', t => {
  const { run, linked, calls } = controls(t);
  const menu = run('verify-menu');
  assert.equal(menu.identity.checkout, linked);
  assert.equal(menu.identity.branch, 'topic');
  assert.equal(menu.identity.target, 'test');
  assert.deepEqual(menu.actions, [
    'quick',
    'standard',
    'pr',
    'affected',
    'convex',
    'web',
    'mobile',
    'shared',
    'all',
    'workspace',
    'changesets',
    'results',
  ]);
  assert.doesNotMatch(calls(), /session.select| run /);
});
test('busy terminal remains untouched and previous results are read without running tests', t => {
  const { run, calls } = controls(t);
  assert.equal(run('standard').fallback[1].endsWith('verify.mjs'), true);
  const result = run('results');
  assert.deepEqual(result.openGates, ['missing']);
  assert.equal(result.ageMs, null);
  assert.doesNotMatch(calls(), / run |send|capture|close/);
});
test('owned checks retain sanitized failure and interruption evidence, close only success', t => {
  const { run, calls, env } = controls(t);
  for (const status of [0, 1, 130]) {
    env.STATUS = String(status);
    const r = run('doctor', '--allow-rex');
    assert.equal(r.rawExit, status, JSON.stringify(r));
    assert.equal(r.block, 'block:owned');
    assert.equal(r.exitCode, status === 130 ? 2 : status);
    if (status === 130) assert.equal(r.checks[0].status, 'cancelled');
    assert.doesNotMatch(JSON.stringify(r), /secret-token/);
  }
  assert.match(
    calls(),
    /run -s session:a .*--focus=false --wait --keep-open --json/
  );
  assert.equal(calls().match(/block close block:owned/g)?.length, 1);
  assert.doesNotMatch(calls(), /send|capture|detach/);
});

test('a lost launch is not repeated until the operator reconciles the exact reference', t => {
  const { run, calls, env } = controls(t);
  env.LOST = '1';
  const r = run('doctor', '--allow-rex');
  assert.equal(r.state, 'uncertain');
  assert.equal(run('doctor', '--allow-rex').ref, r.ref);
  assert.equal(run('doctor', '--confirm-stopped', r.ref).state, 'finished');
  assert.equal(calls().match(/ run -s /g)?.length, 1);
  assert.doesNotMatch(calls(), /block close/);
});
test('active duplicate returns the same reference while status remains offline', t => {
  const { run, env, calls, home } = controls(t);
  const status = run('status');
  assert.equal(status.github?.mergeability, 'UNKNOWN', JSON.stringify(status));
  env.DUPLICATE = join(home, 'duplicate.json');
  const first = run('doctor', '--allow-rex');
  const second = JSON.parse(readFileSync(env.DUPLICATE));
  assert.equal(second.state, 'running');
  assert.equal(first.ref, second.ref);
  assert.equal(calls().match(/ run -s /g)?.length, 1);
});
test('stale evidence shows age from the original record, without running tests', t => {
  const { run, home, linked, calls } = controls(t);
  const argv = [join(home, 'workflow', 'verify.mjs'), 'results', '--json'];
  const previous = spawnSync(process.execPath, argv, {
    cwd: linked,
    env: { HOME: home, PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
  });
  const { taskId, runId } = JSON.parse(previous.stdout);
  const dir = join(home, '.local/state/groupi/tasks', taskId, 'verification');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(dir, runId + '.json'),
    JSON.stringify({
      taskId,
      runId,
      schemaVersion: 1,
      stage: 'standard',
      identity: { checkout: linked },
      exitCode: 1,
      checks: [{ id: 'workspace', status: 'failed' }],
      openGates: ['workspace'],
      finishedAt: new Date(Date.now() - 60000).toISOString(),
      fingerprint: '0'.repeat(64),
    }),
    { mode: 0o600 }
  );
  const r = run('results');
  assert.equal(r.stale, true, JSON.stringify(r));
  assert.ok(r.ageMs >= 60000);
  assert.deepEqual(r.openGates, ['workspace', 'stale']);
  assert.doesNotMatch(calls(), / run |send|capture/);
});

test('a branch switch between session resolution and launch blocks the run', t => {
  const { home, run, calls, linked } = controls(t);
  writeFileSync(
    join(home, 'git'),
    `#!/bin/sh
case "$*" in
 *--no-lazy-fetch*diff*) PATH=/usr/bin:/bin git branch -m switched 2>/dev/null;;
esac
PATH=/usr/bin:/bin exec git "$@"
`,
    { mode: 0o755 }
  );
  const report = run('doctor', '--allow-rex');
  assert.equal(
    execFileSync('git', ['branch', '--show-current'], {
      cwd: linked,
      encoding: 'utf8',
    }).trim(),
    'switched'
  );
  assert.doesNotMatch(calls(), / run -s /);
  assert.ok(report.exitCode);
});
