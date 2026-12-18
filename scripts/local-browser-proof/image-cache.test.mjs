import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { URL } from 'node:url';

// Exercise the real supervisor with stubbed tools. No Docker daemon or
// application credentials are available to this fixture.
function simulate(t, lane, fault = '', browser = 'firefox') {
  const root = mkdtempSync(join(tmpdir(), 'suite-cache-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'scripts/local-browser-proof');
  mkdirSync(dir, { recursive: true });
  for (const name of ['image-cache.sh', 'run-suite.sh'])
    copyFileSync(new URL(name, import.meta.url), join(dir, name));
  writeFileSync(
    join(dir, 'run.sh'),
    `set -euo pipefail
echo "part $4" >> trace
build=build-$4
revision=$GITHUB_SHA
scratch=.
mode=$3
git() { [[ $* == "archive $revision" ]]; }
tar() { cat >/dev/null; }
source scripts/local-browser-proof/image-cache.sh
prepare_proof_image "$revision" "$scratch" "$build" "$mode" backend supervisor
[[ $FAULT != "$4" ]]
`
  );
  writeFileSync(
    join(root, 'docker'),
    `#!/bin/bash
set -eu
echo "$*" >> trace
case "$1 $2" in
  "image ls")
    if test -f cached; then echo sha256:${'c'.repeat(64)}; fi ;;
  "image inspect")
    if [[ $3 == --format ]]; then
      if [[ $FAULT == wrong ]]; then echo wrong; else echo "$GITHUB_SHA"; fi
    fi ;;
  "image tag") if [[ $4 == groupi-suite-* ]]; then touch cached; fi ;;
  "image rm") if [[ $FAULT != stuck ]]; then rm -f cached; fi ;;
  "pull "*) [[ $FAULT != pull ]] ;;
  "build "*) [[ $FAULT != build ]] ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 }
  );
  writeFileSync(join(root, 'node'), '#!/bin/bash\necho "node $*" >> trace\n', {
    mode: 0o700,
  });
  const result = spawnSync('bash', [join(dir, 'run-suite.sh'), browser, lane], {
    cwd: root,
    encoding: 'utf8',
    env: {
      PATH: root + ':/usr/bin:/bin',
      PROOF_RECEIPT: join(root, 'receipt'),
      GITHUB_SHA: 'a'.repeat(40),
      FAULT: fault,
      TMPDIR: root,
    },
  });
  return {
    status: result.status,
    trace: readFileSync(join(root, 'trace'), 'utf8'),
    error: result.stderr,
  };
}

for (const [lane, parts] of Object.entries({
  serial: ['shared', 'permissions', 'remaining'],
  desktop: ['shared-desktop', 'auth'],
  narrow: ['shared-narrow', 'accessibility'],
  events: ['events', 'permissions'],
}))
  test(lane + ' prepares a candidate once and starts every partition', t => {
    const { status, trace, error } = simulate(t, lane);
    assert.equal(status, 0, error);
    assert.deepEqual(
      [...trace.matchAll(/^part (.+)$/gm)].map(m => m[1]),
      parts
    );
    assert.equal(trace.match(/^build /gm)?.length, 1);
    assert.equal(trace.match(/^pull /gm)?.length, 1);
    assert.equal(
      trace.match(/^image tag sha256:/gm)?.length ?? 0,
      parts.length - 1
    );
    assert.match(
      trace,
      lane === 'serial' ? /merge-suite-receipts.mjs/ : /suite-lanes.mjs pack/
    );
    if (parts.length > 1)
      assert.match(
        trace,
        /image rm groupi-suite-[a-f0-9]{20}\nimage ls -q .+\nnode /
      );
    else assert.doesNotMatch(trace, /groupi-suite-/);
  });
test('WebKit pairs desktop with permissions and events with authentication', t => {
  for (const [lane, parts] of Object.entries({
    desktop: ['shared-desktop', 'permissions'],
    narrow: ['shared-narrow', 'accessibility'],
    events: ['events', 'auth'],
  })) {
    const { status, trace, error } = simulate(t, lane, '', 'webkit');
    assert.equal(status, 0, error);
    assert.deepEqual(
      [...trace.matchAll(/^part (.+)$/gm)].map(m => m[1]),
      parts
    );
  }
});

for (const fault of ['pull', 'build', 'wrong', 'stuck', 'permissions'])
  test('fails closed on ' + fault, t => {
    const { status, trace } = simulate(t, 'events', fault);
    assert.equal(status, 1);
    assert.match(trace, /image rm groupi-suite-/);
    if (fault === 'stuck') assert.doesNotMatch(trace, /^node /m);
    else assert.match(trace, /suite-lanes.mjs pack .+ 1\n/);
    if (fault === 'wrong') assert.doesNotMatch(trace, /image tag sha256:/);
  });
