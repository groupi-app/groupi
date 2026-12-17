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
import { pathToFileURL } from 'node:url';
import { desktopBrowsers, mobileBrowsers } from './staging-qualification.mjs';
import { classifyReceipt } from './browser-verification/diagnostics.mjs';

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
  if (!id(artifact?.id)) return { reason: 'missing' };
  if (artifact.expired) return { reason: 'expired' };
  if (artifact.size_in_bytes > limit) return { reason: 'too large' };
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
      return { reason: 'invalid archive' };
    return {
      receipt: JSON.parse(
        command('unzip', ['-p', archive, 'groupi-browser.json'])
      ),
    };
  } catch {
    return { reason: 'unreadable' };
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
          ...readReceipt(artifact),
          jobConclusion: job?.conclusion,
          jobSteps: job?.steps,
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

export function selectSourceRuns({
  trigger,
  revision,
  suite,
  ciWorkflow,
  readVisualWorkflow,
  listRuns,
}) {
  let visualWorkflow;
  try {
    visualWorkflow = readVisualWorkflow();
  } catch {
    // Suite and CI observations can proceed without visual workflow metadata.
  }
  if (
    ![suite, ciWorkflow, visualWorkflow]
      .filter(Boolean)
      .some(producer => runMatches(trigger, producer, revision))
  )
    throw new Error();

  const browserRun = only(listRuns(suite));
  if (browserRun?.status !== 'completed') return;

  const ciRun = only(listRuns(ciWorkflow));
  let visual = 'unverified';
  try {
    const visualRun = visualWorkflow && only(listRuns(visualWorkflow));
    if (visualRun?.status === 'completed') {
      if (visualRun.conclusion === 'success') visual = 'passed';
      if (visualRun.conclusion === 'failure') visual = 'failed';
    }
  } catch {
    // A visual lookup failure still permits a suite observation.
  }

  return { browserRun, ciRun, visual };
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
  const sources = selectSourceRuns({
    trigger,
    revision,
    suite: workflow('isolated-browser-suite.yml'),
    ciWorkflow: workflow('test.yml'),
    readVisualWorkflow: () => workflow('isolated-browser-visual.yml'),
    listRuns: producer => runsFor(producer, revision),
  });
  if (!sources) return;
  const { browserRun, ciRun, visual } = sources;
  const commit = api('/git/commits/' + revision);
  if (commit.sha !== revision || !sha(commit.tree?.sha)) throw new Error();

  const browsers = readBrowserAttempts(browserRun);
  const publicIdentity = publicStagingIdentity();
  const currentRevision = api('/git/ref/heads/test').object.sha;
  const policy = JSON.parse(
    readFileSync(
      new URL('../.github/browser-exceptions.json', import.meta.url),
      'utf8'
    )
  );
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    renderAdvisoryReport({
      revision,
      tree: commit.tree.sha,
      currentRevision,
      browserRun,
      ciRun,
      browsers,
      publicIdentity,
      visual,
      policy,
    })
  );
}

const receiptReasons = new Set([
  'missing',
  'expired',
  'too large',
  'invalid archive',
  'unreadable',
]);
const conclusions = new Set([
  'success',
  'failure',
  'cancelled',
  'skipped',
  'timed_out',
  'neutral',
  'action_required',
  'startup_failure',
  'stale',
]);
const conclusion = value => (conclusions.has(value) ? value : 'unavailable');

function describeAttempt(attempt, index, browser, revision, policy) {
  const { receipt, reason } = attempt;
  const job = conclusion(attempt.jobConclusion);
  const prefix =
    '- ' + browser + ' attempt ' + (index + 1) + ' (GitHub job: ' + job + '): ';
  if (reason)
    return [
      prefix +
        'receipt ' +
        (receiptReasons.has(reason) ? reason : 'unavailable') +
        '.',
    ];
  const result = classifyReceipt(receipt, {
    revision,
    browser,
    policy,
    runnerUnavailable:
      attempt.jobSteps?.some(
        step =>
          (step.name === 'Record hosted Docker runner unavailable' &&
            step.conclusion === 'success') ||
          (step.name ===
            'Check hosted Docker runner before executing candidate code' &&
            step.conclusion === 'failure')
      ) === true,
    exitCode: job === 'success',
  });
  if (result.status === 'unsafe')
    return [prefix + 'receipt withheld after validation.'];
  const executed = Object.keys(result.cases).length;
  const expected = receipt.inventory.expectedCases.length;
  const resultLabel =
    {
      failed: 'product failure',
      flaky: 'flake',
      infrastructure: 'runner unavailable',
      investigate:
        receipt.status === 'passed'
          ? 'pass claim needs investigation'
          : receipt.status,
    }[result.status] ?? result.status;
  return [
    prefix +
      resultLabel +
      '; ' +
      executed +
      '/' +
      expected +
      ' listed cases observed in ' +
      receipt.elapsedSeconds +
      ' seconds.',
    '  - Receipt reports: ' +
      [
        receipt.isolated ? 'isolated' : 'isolation unverified',
        receipt.captureVerified
          ? 'delivery captured'
          : 'delivery capture unverified',
        receipt.fixtureRetired
          ? 'fixture retired'
          : 'fixture retirement unconfirmed',
        receipt.discarded ? 'stack discarded' : 'stack disposal unconfirmed',
      ].join(', ') +
      '.',
    ...result.findings.map(
      finding =>
        '  - Case `' +
        finding.caseId +
        '`: ' +
        finding.kind +
        (finding.issue
          ? ' ([deferral #' +
            finding.issue +
            '](https://github.com/groupi-app/groupi/issues/' +
            finding.issue +
            '))'
          : '') +
        '.'
    ),
  ];
}

export function renderAdvisoryReport({
  revision,
  tree,
  currentRevision,
  browserRun,
  ciRun,
  browsers,
  publicIdentity,
  visual,
  policy,
}) {
  if (!sha(revision) || !sha(tree) || !id(browserRun?.id)) throw new Error();
  const observedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const elapsed =
    (Date.parse(observedAt) - Date.parse(browserRun.created_at)) / 1000;
  const publicRevision = value =>
    sha(value)
      ? '`' +
        value +
        '` (' +
        (value === revision ? 'matches source' : 'differs from source') +
        ')'
      : 'unavailable';
  const lines = [
    '## Staging qualification (advisory)',
    '',
    '**Unqualified.** Streak 0/10. Production enforcement is inactive.',
    '',
    'Independent browser inventory, safety, cleanup, hosted configuration and smoke evidence remain unverified.',
    '',
    '- Source revision `' +
      revision +
      '`, tree `' +
      tree +
      '`. Staging head ' +
      (currentRevision === revision
        ? 'matched at observation'
        : 'differed or was unavailable') +
      '.',
    '- Observed at `' + observedAt + '`.',
    '- [Browser workflow and receipts](https://github.com/groupi-app/groupi/actions/runs/' +
      browserRun.id +
      ').',
    '- CI: ' +
      (ciRun && !ciRun.conclusion ? 'pending' : conclusion(ciRun?.conclusion)) +
      (id(ciRun?.id)
        ? ' ([CI run](https://github.com/groupi-app/groupi/actions/runs/' +
          ciRun.id +
          '))'
        : '') +
      '.',
    '- Public identity claims: staging web ' +
      publicRevision(publicIdentity?.webRevision) +
      ', staging backend ' +
      publicRevision(publicIdentity?.backendRevision) +
      '.',
    '- Advisory visual workflow: ' +
      (['passed', 'failed'].includes(visual) ? visual : 'unverified') +
      '.',
  ];
  if (elapsed >= 0)
    lines.push(
      '- Time to advisory report: ' +
        Math.ceil(elapsed) +
        ' seconds (25-minute target).'
    );
  for (const [heading, projects] of [
    ['Required desktop projects', desktopBrowsers],
    ['Advisory mobile emulation', mobileBrowsers],
  ]) {
    lines.push('', '### ' + heading, '');
    for (const browser of projects) {
      const attempts = browsers[browser] ?? [];
      if (!attempts.length)
        lines.push('- ' + browser + ': no attempt observed.');
      for (const [index, attempt] of attempts.entries())
        lines.push(
          ...describeAttempt(attempt, index, browser, revision, policy)
        );
    }
  }
  lines.push(
    '',
    '[Rollout and recovery guide](https://github.com/groupi-app/groupi/blob/main/docs/staging-rollout.md)'
  );
  return lines.join('\n') + '\n';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await observe();
  } catch {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      '## Staging qualification (advisory)\n\nUnable to retrieve or verify the staging evidence. Qualification remains at zero.\n'
    );
    process.exitCode = 1;
  }
}
