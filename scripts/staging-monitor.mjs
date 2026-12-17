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

  const report = await withIdleRollout(async ({ generation, pair }) => {
    const first = await probe(pair).catch(() => undefined);
    const attempts = [outcome(first)];
    if (first?.transient === true && attempts[0] === 'public-unavailable') {
      await wait();
      attempts.push(outcome(await probe(pair).catch(() => undefined)));
    }

    const status = attempts.at(-1) === 'healthy' ? 'healthy' : 'unhealthy';
    const report = { status, evidence, attempts, advancesQualification: false };
    // Publish an unhealthy observation even if the issue writer fails. For
    // recovery, finish the incident updates before advertising healthy staging.
    if (status === 'unhealthy') {
      await publish(report, generation);
      const reason = attempts.at(-1);
      if (!(await incidents.open()).includes(reason))
        await incidents.create(reason, evidence);
    } else {
      for (const reason of await incidents.open())
        await incidents.recover(reason, evidence);
      await publish(report, generation);
    }
    return report;
  });

  return report ?? { status: 'deferred', advancesQualification: false };
}
