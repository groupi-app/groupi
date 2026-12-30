import { githubIncidents, monitorStaging } from './staging-monitor.mjs';
import { probeStaging } from './staging-monitor-probe.mjs';

async function ledgerCall(operation, message = 'Monitoring lease unverified') {
  try {
    return await operation();
  } catch {
    throw new Error(message);
  }
}

export function scheduledMonitor({
  acquire,
  github,
  botId,
  evidence,
  fetcher,
  compatible,
  wait,
}) {
  if (typeof fetcher !== 'function')
    throw new Error('A read-only monitoring transport is required');
  let lease;
  let generation;
  const stale = new Error('Stale monitoring generation');
  const current = async () =>
    (await ledgerCall(() => lease.currentGeneration())) === generation;
  async function beforeWrite() {
    if (!(await current())) throw stale;
  }
  return monitorStaging({
    evidence,
    wait,
    probe: pair => probeStaging(pair, { fetcher, compatible }),
    incidents: githubIncidents({ github, botId, beforeWrite }),
    async withIdleRollout(task) {
      lease = await ledgerCall(acquire);
      if (!lease || ['busy', 'uncertain'].includes(lease.status)) return null;
      generation = lease.generation;
      const { pair } = lease;
      if (
        lease.status !== 'acquired' ||
        typeof generation !== 'string' ||
        !generation.trim() ||
        !pair
      )
        throw new Error('Invalid monitoring lease');
      let report;
      try {
        await beforeWrite();
        report = await task({ generation, pair, current });
      } catch (error) {
        if (error !== stale) throw error;
      }
      // An exception leaves the durable lease held for reconciliation.
      await ledgerCall(() => lease.release());
      return report;
    },
    async publish(report, generation) {
      await beforeWrite();
      const message = 'Staging health publication unverified';
      if (
        (await ledgerCall(() => lease.publish(report, generation), message)) !==
        true
      )
        throw new Error(message);
    },
  });
}
