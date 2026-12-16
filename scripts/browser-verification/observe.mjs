import { spawn, execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  admitEvent,
  assessBrowser,
  browsers,
  qualifyingStreak,
  reportStatus,
  shaPattern,
} from './observation.mjs';

process.umask(0o077);
const worker = fileURLToPath(new URL('./worker.sh', import.meta.url));
const trustedRoot = fileURLToPath(new URL('../../', import.meta.url));
const workerEnv = {
  PATH: process.env.PATH,
  GROUPI_VERIFICATION_CONFIG: process.env.GROUPI_VERIFICATION_CONFIG,
  GROUPI_DISPOSABLE_CONVEX_TOKEN: process.env.GROUPI_DISPOSABLE_CONVEX_TOKEN,
  GROUPI_DISPOSABLE_VERCEL_TOKEN: process.env.GROUPI_DISPOSABLE_VERCEL_TOKEN,
  GROUPI_DISPOSABLE_FIXTURE_SEED: process.env.GROUPI_DISPOSABLE_FIXTURE_SEED,
};
const exceptions = JSON.parse(
  readFileSync(new URL('./approved-skips.json', import.meta.url), 'utf8')
);
const cleanEnv = {
  PATH: process.env.PATH,
  CI: 'true',
  HOME: process.env.HOME,
  PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
};
const summary = lines =>
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines + '\n');
let canceled = false;
const browserProcesses = new Set();
function cancel() {
  canceled = true;
  for (const pid of browserProcesses) {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {}
  }
}
process.on('SIGTERM', cancel);
process.on('SIGINT', cancel);

function git(args, cwd = trustedRoot) {
  return execFileSync('git', args, {
    cwd,
    env: cleanEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .toString()
    .trim();
}

function callWorker(action, ...args) {
  // Preserve structured return values even when the worker reports failure.
  let output;
  try {
    output = execFileSync(worker, [action, ...args], {
      env: workerEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    output = error.stdout;
  }
  try {
    return JSON.parse(output);
  } catch {
    return null;
  }
}

function isTrustedRevision(revision) {
  if (!shaPattern.test(revision ?? '')) return false;
  for (const ref of ['refs/remotes/origin/test', 'refs/remotes/origin/main']) {
    try {
      git(['merge-base', '--is-ancestor', revision, ref]);
      return true;
    } catch {
      // A maintainer can also publish the exact merge commit to the protected candidate ref.
    }
  }
  try {
    return (
      git(['rev-parse', 'refs/remotes/origin/verification-candidate']) ===
      revision
    );
  } catch {
    return false;
  }
}

function doBrowser(browser, cwd, outputPath, preview) {
  return new Promise(resolve => {
    const child = spawn(
      'pnpm',
      [
        'e2e',
        '--project=' + browser,
        '--reporter=json',
        '--output=' + outputPath + '/results',
      ],
      {
        cwd,
        detached: true,
        stdio: 'ignore',
        env: {
          ...cleanEnv,
          PLAYWRIGHT_JSON_OUTPUT_FILE: outputPath + '/raw.json',
          E2E_TESTING: 'true',
          E2E_FIXTURE_KEY: preview.credentials.fixtureKey,
          E2E_BASE_URL: preview.webOrigin,
          E2E_EVIDENCE_DIR: outputPath + '/evidence',
          SITE_URL: preview.webOrigin,
          BETTER_AUTH_URL: preview.webOrigin,
          CONVEX_URL: preview.backendUrl,
          NEXT_PUBLIC_CONVEX_URL: preview.backendUrl,
          GROUPI_TEST_RUN_ID: preview.runId,
        },
      }
    );
    if (child.pid) browserProcesses.add(child.pid);
    const deadline = setTimeout(
      () => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {}
      },
      30 * 60 * 1000
    );
    child.once('close', () => {
      clearTimeout(deadline);
      browserProcesses.delete(child.pid);
      try {
        resolve(
          assessBrowser(
            browser,
            JSON.parse(readFileSync(outputPath + '/raw.json', 'utf8')),
            exceptions
          )
        );
      } catch {
        resolve(assessBrowser(browser, {}));
      }
    });
  });
}

function install(args, cwd) {
  execFileSync('pnpm', args, {
    cwd,
    stdio: 'ignore',
    timeout: 10 * 60 * 1000,
    env: cleanEnv,
  });
}

function publish(report) {
  writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
  });
  summary(
    [
      '## Isolated browser verification (observation)',
      '',
      'Revision `' + report.revision + '`',
      'Result **' +
        report.status +
        '** · Environment **' +
        report.environment +
        '**',
      'Delivery isolation **' +
        (report.isolation === true ? 'verified capture-only' : 'unconfirmed') +
        '**',
      'Cleanup **' +
        report.cleanup.status +
        '**' +
        (report.cleanup.evidenceId
          ? ' · Receipt `' + report.cleanup.evidenceId + '`'
          : ''),
      'Qualifying staging streak **' + report.streak + ' / 10**',
      '',
      '| Browser | Result | Cases | Retried | Skips |',
      '| --- | --- | ---: | ---: | ---: |',
      ...report.browsers.map(
        ({ browser, status, cases }) =>
          '| ' +
          [
            browser,
            status,
            cases.length,
            cases.filter(c => c.attempts.length > 1).length,
            cases.filter(c => c.status.includes('skip')).length,
          ].join(' | ') +
          ' |'
      ),
      '',
      ...report.browsers.flatMap(({ browser, cases }) =>
        cases
          .filter(entry => entry.status !== 'expected')
          .slice(0, 20)
          .map(entry => {
            const link =
              'https://github.com/groupi-app/groupi/blob/' +
              report.revision +
              '/packages/web/e2e/' +
              (entry.file.startsWith('specs/') ? '' : 'specs/') +
              entry.file +
              '#L' +
              entry.line;
            return (
              '- ' +
              browser +
              ' · ' +
              entry.status +
              ' at [' +
              entry.file +
              ':' +
              entry.line +
              '](' +
              link +
              ')' +
              (entry.exception
                ? ' · [#' +
                  entry.exception.issue +
                  '](https://github.com/groupi-app/groupi/issues/' +
                  entry.exception.issue +
                  '), review by ' +
                  entry.exception.reviewDate
                : '')
            );
          })
      ),
      '',
      'The report includes all source locations, attempt outcomes and approved exceptions.',
    ].join('\n')
  );
}

async function observe(claim, config, db) {
  // The staging delivery ID and explicit dispatch ID are durable idempotency keys.
  if (
    !db
      .prepare(
        'INSERT OR IGNORE INTO observations (id, kind, revision) VALUES (?, ?, ?)'
      )
      .run(claim.id, claim.kind, claim.revision).changes
  ) {
    const prior = db
      .prepare('SELECT * FROM observations WHERE id = ?')
      .get(claim.id);
    if (prior.kind !== claim.kind || prior.revision !== claim.revision)
      throw new Error('Conflicting observation request');
    if (!prior.status || !prior.report) {
      summary(
        'This request has a pending observation and no finalized report.'
      );
      process.exitCode = 1;
      return;
    }
    publish(JSON.parse(prior.report));
    if (prior.status !== 'clean') process.exitCode = 1;
    return;
  }

  const report = {
    schemaVersion: 1,
    requestId: claim.id,
    revision: claim.revision,
    sourceTree: git(['rev-parse', claim.revision + '^{tree}']),
    kind: claim.kind,
    runId: null,
    environment: 'not-provisioned',
    isolation: null,
    cleanup: { status: 'confirmed', receiptType: 'no-resources-requested' },
    browsers: [],
  };
  const scratch = mkdtempSync(join(tmpdir(), 'groupi-browser-observation-'));
  let runId;
  try {
    const request = join(scratch, 'request.json');
    const handoff = join(scratch, 'preview.json');
    const source = join(scratch, 'source');
    mkdirSync(source);
    git([
      'archive',
      '--format=tar',
      '-o',
      join(scratch, 'source.tar'),
      claim.revision,
    ]);
    execFileSync('tar', ['-xf', join(scratch, 'source.tar'), '-C', source], {
      stdio: 'ignore',
    });
    if (canceled) return;
    const targetFiles = [
      '.env',
      '.env.local',
      'packages/web/.env',
      'packages/web/.env.local',
    ];
    if (targetFiles.some(path => existsSync(join(source, path))))
      throw new Error();
    install(['install', '--frozen-lockfile', '--ignore-scripts'], source);
    install(
      ['--filter', '@groupi/web', 'exec', 'playwright', 'install', ...browsers],
      source
    );
    if (canceled) return;

    // Import only the already-authorized object from the local trusted checkout.
    git(['fetch', '--no-tags', trustedRoot, claim.revision], config.repository);
    writeFileSync(request, JSON.stringify(claim));
    const admission = callWorker('admit', request);
    if (!/^[0-9a-f-]{36}$/.test(admission?.runId ?? '')) {
      report.environment = 'admission-failed';
      return;
    }
    if (admission.status !== 'queued') {
      report.environment =
        admission.status === 'superseded' ? 'superseded' : 'admission-failed';
      return;
    }
    runId = admission.runId;
    report.runId = runId;
    report.cleanup = { status: 'unconfirmed' };
    db.prepare('UPDATE observations SET runId = ? WHERE id = ?').run(
      runId,
      claim.id
    );
    if (canceled) return;

    const provision = callWorker('provision', runId, handoff);
    if (provision?.status !== 'ready') {
      report.environment = 'provision-failed';
      if (provision?.status === 'isolation-unverified')
        report.isolation = false;
      return;
    }
    const preview = JSON.parse(readFileSync(handoff, 'utf8'));
    rmSync(handoff, { force: true });
    if (
      preview.runId !== runId ||
      preview.revision !== claim.revision ||
      !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(preview.webOrigin) ||
      !/^https:\/\/[a-z0-9.-]+\.convex\.cloud$/.test(preview.backendUrl) ||
      !/^[a-f0-9]{64}$/.test(preview.credentials?.fixtureKey) ||
      !Number.isSafeInteger(preview.expiresAt) ||
      preview.expiresAt <= Date.now()
    ) {
      report.isolation = false;
      report.environment = 'handoff-rejected';
      return;
    }
    report.environment = 'verified';
    report.isolation = true;
    if (canceled) return;

    report.browsers = await Promise.all(
      browsers.map(browser => {
        const outputPath = join(scratch, browser);
        mkdirSync(outputPath);
        return doBrowser(browser, source, outputPath, preview);
      })
    );
    const audit = callWorker('audit', runId);
    report.isolation = audit?.status === 'verified' && audit.runId === runId;
    if (report.isolation) {
      const channels = ['discord', 'email', 'push', 'webhook'];
      report.isolation = channels.every(
        channel =>
          Number.isSafeInteger(audit.counts?.[channel]) &&
          audit.counts[channel] >= 0
      );
      if (report.isolation) {
        report.deliveryCaptures = Object.fromEntries(
          channels.map(channel => [channel, audit.counts[channel]])
        );
      }
    }
  } catch {
    report.environment =
      report.environment === 'verified' ? 'execution-failed' : 'setup-failed';
  } finally {
    if (runId) {
      const proof = callWorker('finish', runId);
      if (
        proof?.status === 'confirmed' &&
        proof.runId === runId &&
        proof.revision === claim.revision &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(proof.evidenceId ?? '') &&
        Number.isSafeInteger(proof.confirmedAt)
      ) {
        report.cleanup = {
          status: 'confirmed',
          evidenceId: proof.evidenceId,
          confirmedAt: proof.confirmedAt,
        };
      }
    }
    rmSync(scratch, { recursive: true, force: true });
    report.canceled = canceled;
    report.status = reportStatus(report);
    const history = db
      .prepare(
        "SELECT kind, revision, coalesce(status, 'cleanup-failed') AS status FROM observations WHERE id <> ? ORDER BY rowid"
      )
      .all(claim.id);
    report.streak = qualifyingStreak([...history, report]);
    db.prepare(
      'UPDATE observations SET status = ?, report = ? WHERE id = ?'
    ).run(report.status, JSON.stringify(report), claim.id);
    publish(report);
    if (report.status !== 'clean') process.exitCode = 1;
  }
}

try {
  if (process.env.GITHUB_REPOSITORY !== 'groupi-app/groupi') throw new Error();
  const payload = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')
  );
  const claim = admitEvent({
    name: process.env.GITHUB_EVENT_NAME,
    payload,
    stagingSha: git(['rev-parse', 'refs/remotes/origin/test']),
    deploymentActor: process.env.GROUPI_STAGING_DEPLOYMENT_ACTOR_ID,
    dispatchId: process.env.GITHUB_RUN_ID,
    ref: process.env.GITHUB_REF,
    isTrustedRevision: isTrustedRevision(payload.inputs?.revision),
  });
  if (!claim) {
    summary(
      'This event is outside the trusted staging or release candidate scope.'
    );
  } else {
    if (!isAbsolute(workerEnv.GROUPI_VERIFICATION_CONFIG ?? ''))
      throw new Error();
    const config = JSON.parse(
      readFileSync(workerEnv.GROUPI_VERIFICATION_CONFIG, 'utf8')
    );
    if (
      ![config.repository, config.stateDirectory, process.argv[2]].every(path =>
        isAbsolute(path ?? '')
      )
    )
      throw new Error();
    mkdirSync(config.stateDirectory, { recursive: true });
    const db = new DatabaseSync(
      join(config.stateDirectory, 'observations.sqlite')
    );
    try {
      db.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS observations (
          id TEXT PRIMARY KEY, kind TEXT NOT NULL, revision TEXT NOT NULL,
          runId TEXT, status TEXT, report TEXT
        );
      `);
      await observe(claim, config, db);
    } finally {
      db.close();
    }
  }
} catch {
  summary(
    'Observation failed in trusted setup or reporting. Check the runner configuration and durable observation state.'
  );
  process.exitCode = 1;
}
