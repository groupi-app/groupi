import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyReceipt } from './diagnostics.mjs';
import { flakeActions } from './flake-history.mjs';

const repo = 'groupi-app/groupi';
const browsers = [
  'chromium',
  'firefox',
  'webkit',
  'mobile-chrome',
  'mobile-safari',
];
const workflow = 'isolated-browser-suite.yml';
const marker =
  /^<!-- groupi-browser-flake (chromium|firefox|webkit|mobile-chrome|mobile-safari) ([a-f0-9]{64}) (failed|timedOut) -->$/m;
const now = Date.now();
const since = new Date(now - 14 * 86400_000).toISOString();
const gh = (...args) =>
  execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
const api = route => JSON.parse(gh('api', route));
const pages = (route, field) =>
  JSON.parse(gh('api', '--paginate', '--slurp', route)).flatMap(page =>
    field ? page[field] : page
  );

function readObservation(run, artifact, browser) {
  if (!artifact || artifact.expired || artifact.size_in_bytes > 1024 * 1024)
    return;
  const directory = mkdtempSync(join(tmpdir(), 'groupi-flake-'));
  const archive = join(directory, 'receipt.zip');
  try {
    writeFileSync(
      archive,
      execFileSync(
        'gh',
        ['api', `repos/${repo}/actions/artifacts/${artifact.id}/zip`],
        {
          maxBuffer: 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      )
    );
    const entries = execFileSync('unzip', ['-Z1', archive], {
      encoding: 'utf8',
      maxBuffer: 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (entries.trim() !== 'groupi-browser.json') return;
    const receipt = JSON.parse(
      execFileSync('unzip', ['-p', archive, 'groupi-browser.json'], {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    );
    return classifyReceipt(receipt, { browser, revision: run.head_sha });
  } catch {
    // Unavailable evidence cannot count toward an issue or a clean streak.
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function synchronize() {
  const producer = api(`repos/${repo}/actions/workflows/${workflow}`);
  const runs = pages(
    `repos/${repo}/actions/workflows/${producer.id}/runs?event=push&branch=test&created=%3E%3D${encodeURIComponent(since)}&per_page=100`,
    'workflow_runs'
  );
  const observations = [];
  for (const run of runs) {
    if (
      run.workflow_id !== producer.id ||
      run.event !== 'push' ||
      run.head_branch !== 'test' ||
      run.head_repository?.full_name !== repo ||
      !Number.isSafeInteger(run.id) ||
      !/^[a-f0-9]{40}$/.test(run.head_sha)
    )
      continue;
    const artifacts =
      run.status === 'completed'
        ? pages(
            `repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`,
            'artifacts'
          )
        : [];
    for (const browser of browsers) {
      const matching = artifacts.filter(
        artifact => artifact.name === `isolated-browser-${browser}-1`
      );
      observations.push({
        browser,
        interrupted: ['cancelled', 'timed_out'].includes(run.conclusion),
        runId: run.id,
        timestamp: Date.parse(run.created_at),
        pending: run.status !== 'completed',
        result: readObservation(
          run,
          matching.length === 1 ? matching[0] : undefined,
          browser
        ),
      });
    }
  }

  const issues = pages(
    `repos/${repo}/issues?creator=github-actions%5Bbot%5D&state=all&per_page=100`
  ).flatMap(issue => {
    const match =
      issue.user.login === 'github-actions[bot]' && issue.body?.match(marker);
    if (!match || issue.pull_request) return [];
    const [, browser, caseId, signature] = match;
    const progress =
      issue.state === 'open'
        ? pages(`repos/${repo}/issues/${issue.number}/comments?per_page=100`)
            .filter(comment => comment.user.login === 'github-actions[bot]')
            .map(comment =>
              comment.body?.match(
                /^<!-- groupi-browser-clean (\d+) (\d+) ([0-9]) -->$/m
              )
            )
            .filter(Boolean)
            .map(([, runId, timestamp, clean]) => ({
              runId: Number(runId),
              timestamp: Number(timestamp),
              clean: Number(clean),
            }))
            .filter(record => record.timestamp > Date.parse(issue.created_at))
            .at(-1)
        : undefined;
    return [
      {
        number: issue.number,
        openedAt: Date.parse(issue.created_at),
        progress,
        browser,
        caseId,
        signature,
        closed: issue.state === 'closed',
        closedAt: Date.parse(issue.closed_at),
      },
    ];
  });
  for (const action of flakeActions(observations, issues, now)) {
    if (action.action === 'progress') {
      gh(
        'issue',
        'comment',
        String(action.number),
        '--repo',
        repo,
        '--body',
        `<!-- groupi-browser-clean ${action.runId} ${action.timestamp} ${action.clean} -->`
      );
      continue;
    }
    if (action.action === 'close') {
      gh(
        'issue',
        'close',
        String(action.number),
        '--repo',
        repo,
        '--comment',
        'The case passed on the first attempt in ten consecutive verified executions.'
      );
      continue;
    }
    const { caseId, browser, signature, runIds } = action;
    const links = runIds.map(
      id => `- https://github.com/${repo}/actions/runs/${id}`
    );
    const evidence = [
      'A browser case passed after a failed first attempt in distinct runs within seven days.',
      '',
      ...links,
    ].join('\n');
    if (action.action === 'reopen') {
      gh(
        'issue',
        'reopen',
        String(action.number),
        '--repo',
        repo,
        '--comment',
        [evidence, '', `<!-- groupi-browser-clean 0 ${now} 0 -->`].join('\n')
      );
    } else {
      gh(
        'issue',
        'create',
        '--repo',
        repo,
        '--title',
        `Flaky browser case ${caseId.slice(0, 12)} on ${browser} (${signature})`,
        '--body',
        [
          `<!-- groupi-browser-flake ${browser} ${caseId} ${signature} -->`,
          '',
          evidence,
        ].join('\n')
      );
    }
  }
}

try {
  synchronize();
} catch {
  console.error(
    'Unable to synchronize browser flake issues. Check the workflow API and repository issue permissions.'
  );
  process.exitCode = 1;
}
