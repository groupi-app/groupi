import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

function report() {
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

  const findings = flakeActions(observations, [], now);
  const lines = [
    '### Advisory browser flakes',
    '',
    'Candidate receipts can suggest recurrence. Independent protected evidence is required before changing issues.',
    '',
    ...(findings.length === 0 ? ['No recurring flakes were reported.'] : []),
    ...findings.map(
      ({ caseId, browser, signature, runIds }) =>
        `- \`${caseId}\` on ${browser} (${signature}): ${runIds.map(id => `[run ${id}](https://github.com/${repo}/actions/runs/${id})`).join(', ')}`
    ),
  ];
  const summary = lines.join('\n');
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  else console.log(summary);
}

try {
  report();
} catch {
  console.error(
    'Unable to report advisory browser flakes. Check the workflow API access.'
  );
  process.exitCode = 1;
}
