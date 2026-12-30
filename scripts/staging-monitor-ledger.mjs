import { read, commit, publicPair } from './staging-github-ledger.mjs';

const held = monitor => ['pending', 'published'].includes(monitor?.status);

export function stagingMonitorLedger({
  transport,
  projectId,
  readPair,
  verifyExclusiveWriters,
  verifyOwnerReconciliation,
}) {
  async function requireControl() {
    if ((await verifyExclusiveWriters()) !== true)
      throw new Error('Monitoring control unavailable');
  }

  return {
    async reconcile(expectedHead) {
      const state = await read(transport);
      const release = state.history.at(-1);
      if (!projectId || state.head !== expectedHead || !held(release?.monitor))
        throw new Error('No matching held monitor');
      const { generation } = release.monitor;
      if (
        (await verifyOwnerReconciliation({
          head: state.head,
          projectId,
          generation,
          release: structuredClone(release),
        })) !== true
      )
        throw new Error('Monitoring recovery unverified');
      await requireControl();
      release.monitor = { generation, status: 'uncertain' };
      await commit(transport, state);
    },
    async acquire() {
      const state = await read(transport);
      const release = state.history.at(-1);
      if (!release || release.status === 'held' || held(release.monitor))
        return { status: 'busy' };

      const generation = state.head;
      release.monitor = { generation, status: 'pending' };
      await requireControl();
      try {
        await commit(transport, state);
      } catch (error) {
        // A competing claim or lost reply can never grant ownership.
        const winner = (await read(transport)).history.at(-1);
        if (winner?.status === 'held') return { status: 'busy' };
        if (held(winner?.monitor)) return { status: 'uncertain' };
        throw error;
      }
      let pair;
      try {
        const { revision, checkpoint, status } = release;
        pair = structuredClone(
          await readPair({
            generation,
            projectId,
            revision,
            checkpoint,
            status,
          })
        );
        if (
          !projectId ||
          JSON.stringify(publicPair(pair, projectId)) !==
            JSON.stringify(release.pair) ||
          pair.smoke?.passkeyRpId !== 'test.groupi.gg' ||
          typeof pair.smoke.emailDelivery !== 'boolean' ||
          typeof pair.smoke.discordDelivery !== 'boolean'
        )
          throw new Error();
      } catch {
        throw new Error('Unverified monitoring pair');
      }
      let head = state.head;

      async function current() {
        const latest = await read(transport);
        const monitor = latest.history.at(-1)?.monitor;
        if (
          latest.head !== head ||
          monitor?.generation !== generation ||
          !held(monitor)
        )
          throw new Error('Monitoring lease lost');
        await requireControl();
        return latest;
      }

      return {
        status: 'acquired',
        generation,
        pair,
        async currentGeneration() {
          await current();
          return generation;
        },
        async publish(report, expectedGeneration) {
          const latest = await current();
          const monitor = latest.history.at(-1).monitor;
          if (expectedGeneration !== generation || monitor.status !== 'pending')
            throw new Error('Invalid monitoring publication');
          Object.assign(monitor, {
            status: 'published',
            report: structuredClone(report),
          });
          await commit(transport, latest);
          head = latest.head;
          return true;
        },
        async release() {
          const latest = await current();
          const monitor = latest.history.at(-1).monitor;
          if (monitor.status !== 'published')
            throw new Error('Unpublished monitoring result');
          monitor.status = 'complete';
          await commit(transport, latest);
        },
      };
    },
  };
}
