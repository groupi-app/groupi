import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  desktopBrowsers,
  mobileBrowsers,
  validateStagingReport,
} from './staging-qualification.mjs';
import { renderStagingReport } from './report-staging-qualification.mjs';

const repo = 'groupi-app/groupi';
const route = 'repos/' + repo;
const repositoryId = 645521167;
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const id = value => Number.isSafeInteger(value) && value > 0;
const limit = 1024 * 1024;
const command = (file, args, maxBuffer = limit) =>
  execFileSync(file, args, {
    maxBuffer,
    timeout: 15000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
const api = endpoint =>
  JSON.parse(command('gh', ['api', route + endpoint], 8 * limit));
const workflow = name => api('/actions/workflows/' + name);
const runMatches = (run, producer, revision) =>
  run.workflow_id === producer.id &&
  run.path === producer.path &&
  run.repository?.id === repositoryId &&
  run.head_repository?.id === repositoryId &&
  run.event === 'push' &&
  run.head_branch === 'test' &&
  run.head_sha === revision &&
  id(run.id) &&
  id(run.run_attempt);

function readReceipt(artifact) {
  if (!id(artifact?.id) || artifact.expired || artifact.size_in_bytes > limit)
    return;
  const directory = mkdtempSync(join(tmpdir(), 'groupi-qualification-'));
  const archive = join(directory, 'receipt.zip');
  try {
    writeFileSync(
      archive,
      command('gh', [
        'api',
        route + '/actions/artifacts/' + artifact.id + '/zip',
      ])
    );
    if (
      command('unzip', ['-Z1', archive], 1024).toString('utf8').trim() !==
      'groupi-browser.json'
    )
      return;
    return JSON.parse(command('unzip', ['-p', archive, 'groupi-browser.json']));
  } catch {
    // Missing or malformed diagnostic evidence remains visible.
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function only(values) {
  return values.length === 1 ? values[0] : undefined;
}

function readBrowserAttempts(run) {
  const artifacts = api('/actions/runs/' + run.id + '/artifacts?per_page=100');
  if (artifacts.total_count > 100 || run.run_attempt > 10) throw new Error();
  const browsers = Object.fromEntries(
    [...desktopBrowsers, ...mobileBrowsers].map(name => [name, []])
  );
  for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
    const response = api(
      '/actions/runs/' + run.id + '/attempts/' + attempt + '/jobs?per_page=100'
    );
    if (response.total_count > 100) throw new Error();
    for (const [browser, observations] of Object.entries(browsers)) {
      for (const retry of [false, true]) {
        const jobName =
          (retry ? 'Infrastructure retry' : 'Isolated suite') +
          ' / ' +
          browser +
          ' / verify';
        const job = only(response.jobs.filter(entry => entry.name === jobName));
        const artifactName =
          'isolated-browser-' +
          browser +
          '-' +
          attempt +
          (retry ? '-infra-retry' : '');
        const artifact = only(
          artifacts.artifacts.filter(entry => entry.name === artifactName)
        );
        if (
          retry &&
          !artifact &&
          (!job ||
            job.conclusion === 'skipped' ||
            job.steps?.every(
              step =>
                step.name !==
                  'Check hosted Docker runner before executing candidate code' ||
                step.conclusion === 'skipped'
            ))
        )
          continue;
        observations.push({
          ordinal: observations.length + 1,
          receipt: readReceipt(artifact),
          jobSucceeded: job?.conclusion === 'success',
        });
      }
    }
  }
  return browsers;
}

function runsFor(producer, revision) {
  const response = api(
    '/actions/workflows/' +
      producer.id +
      '/runs?event=push&branch=test&head_sha=' +
      revision +
      '&per_page=100'
  );
  if (response.total_count > 100) throw new Error();
  return response.workflow_runs.filter(run =>
    runMatches(run, producer, revision)
  );
}

function publicJson(url) {
  try {
    return JSON.parse(
      command('curl', [
        '--silent',
        '--show-error',
        '--fail',
        '--proto',
        '=https',
        '--connect-timeout',
        '5',
        '--max-time',
        '10',
        '--max-filesize',
        String(limit),
        url,
      ])
    );
  } catch {
    return null;
  }
}

function publicStagingIdentity() {
  // Fetch only fixed staging endpoints. The response does not control any
  // subsequent request and remains an observation until expected identity is known.
  const web = publicJson('https://test.groupi.gg/.well-known/e2e-config.json');
  const backend = publicJson(
    'https://zany-rooster-824.convex.site/.well-known/staging-identity'
  );
  return { webRevision: web?.commit, backendRevision: backend?.commit };
}

function visualFor(revision) {
  try {
    const run = only(
      runsFor(workflow('isolated-browser-visual.yml'), revision)
    );
    return run?.conclusion === 'success'
      ? 'passed'
      : run?.conclusion === 'failure'
        ? 'failed'
        : 'unverified';
  } catch {
    return 'unverified';
  }
}

async function observe() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const eventRun = event.workflow_run;
  if (
    event.repository?.id !== repositoryId ||
    !id(eventRun?.id) ||
    !sha(eventRun.head_sha)
  )
    throw new Error();
  const revision = eventRun.head_sha;
  const trigger = api('/actions/runs/' + eventRun.id);
  const suite = workflow('isolated-browser-suite.yml');
  const ciWorkflow = workflow('test.yml');
  if (
    ![suite, ciWorkflow].some(producer =>
      runMatches(trigger, producer, revision)
    )
  )
    throw new Error();

  const browserRun = only(runsFor(suite, revision));
  if (!browserRun || browserRun.status !== 'completed') return;
  const ciRun = only(runsFor(ciWorkflow, revision));
  const commit = api('/git/commits/' + revision);
  if (commit.sha !== revision || !sha(commit.tree?.sha)) throw new Error();

  const visual = visualFor(revision);
  const browsers = readBrowserAttempts(browserRun);
  const publicIdentity = publicStagingIdentity();
  const currentRevision = api('/git/ref/heads/test').object.sha;
  const policy = JSON.parse(
    readFileSync(
      new URL('../.github/browser-exceptions.json', import.meta.url),
      'utf8'
    )
  );
  const report = validateStagingReport(
    {
      revision,
      tree: commit.tree.sha,
      generation: browserRun.run_number,
      runId: browserRun.id,
      runAttempt: browserRun.run_attempt,
      kind: 'staging',
      observedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      startedAt: browserRun.created_at,
      ci: ciRun && {
        revision,
        runId: ciRun.id,
        status: ciRun.conclusion ?? 'pending',
      },
      browsers,
      publicIdentity,
      visual,
    },
    policy
  );
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    renderStagingReport(report, { count: 0 }, currentRevision)
  );
}

try {
  await observe();
} catch {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    '## Staging qualification (advisory)\n\nUnable to retrieve or verify the staging evidence. Qualification remains at zero.\n'
  );
  process.exitCode = 1;
}
