const reasons = new Set([
  'public-unavailable',
  'pair-unverified',
  'configuration-drift',
  'probe-incomplete',
]);

function outcome(result) {
  if (result?.status === 'healthy') return 'healthy';
  return reasons.has(result?.reason) ? result.reason : 'probe-incomplete';
}

export async function monitorStaging({
  withIdleRollout,
  probe,
  publish,
  incidents,
  evidence,
  wait = () => new Promise(resolve => setTimeout(resolve, 5000)),
}) {
  if (!Number.isSafeInteger(evidence) || evidence < 1)
    throw new Error('A trusted monitoring run ID is required');

  const report = await withIdleRollout(
    async ({ generation, pair, current }) => {
      const first = await probe(pair).catch(() => undefined);
      const attempts = [outcome(first)];
      if (first?.transient === true && attempts[0] === 'public-unavailable') {
        await wait();
        if (current && !(await current())) return null;
        attempts.push(outcome(await probe(pair).catch(() => undefined)));
      }

      if (current && !(await current())) return null;
      const status = attempts.at(-1) === 'healthy' ? 'healthy' : 'unhealthy';
      const report = {
        status,
        evidence,
        attempts,
        advancesQualification: false,
      };
      // Publish an unhealthy observation even if the issue writer fails. For
      // recovery, finish the incident updates before advertising healthy staging.
      if (status === 'unhealthy') {
        await publish(report, generation);
        const reason = attempts.at(-1);
        await incidents.record(reason, evidence);
      } else {
        await incidents.recover(evidence);
        await publish(report, generation);
      }
      return report;
    }
  );

  return report ?? { status: 'deferred', advancesQualification: false };
}

const repository = 'groupi-app/groupi';
const marker = reason => `<!-- shared-test-monitor:${reason} -->`;

export function githubIncidents({ github, botId, beforeWrite }) {
  if (!Number.isSafeInteger(botId) || botId < 1)
    throw new Error('Trusted issue writer required');

  async function trustedIssues() {
    try {
      const issues = await github.list(repository);
      return issues.filter(
        issue =>
          issue.repository_url ===
            'https://api.github.com/repos/' + repository &&
          issue.user?.id === botId &&
          !issue.pull_request &&
          typeof issue.body === 'string'
      );
    } catch {
      throw new Error('Staging incident inventory unavailable');
    }
  }

  async function open() {
    const found = new Map();
    for (const issue of await trustedIssues()) {
      if (issue.state === 'closed') continue;
      for (const reason of reasons) {
        if (issue.body.split('\n')[0] !== marker(reason)) continue;
        if (
          issue.state !== 'open' ||
          found.has(reason) ||
          !Number.isSafeInteger(issue.number) ||
          issue.number < 1
        )
          throw new Error('Ambiguous staging incident');
        found.set(reason, issue);
      }
    }
    return found;
  }

  async function write(reason, issue, evidence, recovered) {
    if (!reasons.has(reason) || !Number.isSafeInteger(evidence) || evidence < 1)
      throw new Error('Invalid incident evidence');
    const link = `https://github.com/${repository}/actions/runs/${evidence}`;
    const event = (recovered ? 'Recovered' : 'Failed') + ' ' + link;
    const history = (issue?.body ?? '')
      .split('\n')
      .filter(line =>
        /^Failed https:\/\/github\.com\/groupi-app\/groupi\/actions\/runs\/[1-9]\d*$/.test(
          line
        )
      );
    if (history.includes(event)) return;
    const body = [
      marker(reason),
      'Review the monitoring run and verify both web targets and the backend before resuming releases.',
      ...history,
      event,
    ].join('\n');
    const state = recovered ? 'closed' : 'open';
    await beforeWrite?.();
    try {
      if (issue) await github.update(repository, issue.number, { body, state });
      else
        await github.create(repository, {
          title: 'Shared TEST incident: ' + reason,
          body,
        });
    } catch {
      // A lost response and a failed write look identical. Never retry blindly.
    }
    const matches = (await trustedIssues()).filter(
      candidate =>
        candidate.body.split('\n')[0] === marker(reason) &&
        (candidate.state === 'open' || candidate.number === issue?.number)
    );
    if (
      matches.length !== 1 ||
      !Number.isSafeInteger(matches[0].number) ||
      matches[0].number < 1 ||
      matches[0].state !== state ||
      matches[0].body !== body ||
      (issue && matches[0].number !== issue.number)
    )
      throw new Error('Staging incident write unverified');
  }

  return {
    async record(reason, evidence) {
      await write(reason, (await open()).get(reason), evidence, false);
    },
    async recover(evidence) {
      for (const [reason, issue] of await open())
        await write(reason, issue, evidence, true);
    },
  };
}
