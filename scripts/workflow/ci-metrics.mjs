export const matrix = new Set([
  'Test SDKs (22, 3.11)',
  'Test SDKs (24, 3.13)',
  'Test Browser History',
  'Quality Checks',
  'Test Builds',
  'Test Summary',
  ...[22, 24].flatMap(node =>
    [
      'Developer Portal',
      'Shared Package',
      'Convex Backend',
      'Web Package',
      'Mobile Package',
    ].map(label => `Test ${label} (${node})`)
  ),
]);

export function stats(values) {
  const count = values.length;
  values.sort((a, b) => a - b);
  return {
    count,
    median: count
      ? (values[Math.floor((count - 1) / 2)] + values[Math.floor(count / 2)]) /
        2
      : null,
    p95: values[Math.ceil(count * 0.95) - 1] ?? null,
  };
}

function elapsed(start, end) {
  const seconds = (Date.parse(end) - Date.parse(start)) / 1000;
  if (!(seconds >= 0)) throw Error('Invalid interval');
  return seconds;
}

export function summarize(runs, expected = matrix, ...alternatives) {
  const matrices = [expected, ...alternatives];
  const full = runs.filter(
    run =>
      run.event === 'pull_request' &&
      run.run_attempt === 1 &&
      run.conclusion === 'success' &&
      matrices.some(
        required =>
          run.jobs.length === required.size &&
          new Set(run.jobs.map(job => job.name)).size === required.size &&
          run.jobs.every(
            job => required.has(job.name) && job.conclusion === 'success'
          )
      )
  );
  const prs = runs.filter(run => run.event === 'pull_request');
  const firstFailures = prs
    .filter(run => run.run_attempt === 1 && run.conclusion === 'failure')
    .map(run => {
      const first = run.jobs
        .filter(job => job.name !== 'Test Summary')
        .flatMap(job =>
          (job.steps ?? [])
            .filter(step => step.conclusion === 'failure' && step.completed_at)
            .map(step => ({
              job: job.name,
              step: step.name,
              seconds: elapsed(run.created_at, step.completed_at),
            }))
        )
        .sort((a, b) => a.seconds - b.seconds)[0];
      return { id: run.id, ...(first ?? { seconds: null }) };
    });
  return {
    cancellations: prs.filter(run => run.conclusion === 'cancelled').length,
    retries: prs.reduce((total, run) => total + run.run_attempt - 1, 0),
    firstFailures,
    cacheHitRate: null,
    runIds: full.map(run => run.id),
    seconds: stats(full.map(run => elapsed(run.created_at, run.updated_at))),
    runnerMinutes: stats(
      full.map(
        run =>
          run.jobs.reduce(
            (sum, job) => sum + elapsed(job.started_at, job.completed_at),
            0
          ) / 60
      )
    ),
  };
}
