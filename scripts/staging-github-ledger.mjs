import { Buffer } from 'node:buffer';
import { verifyReleaseEvidence } from './protected-release-claim.mjs';

const branch = {
  repositoryNameWithOwner: 'groupi-app/groupi',
  branchName: 'shared-test-ledger',
};
const path = 'releases.json';
const oid = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{40}$/.test(value) &&
  value !== '0'.repeat(40);

export function validMonitor(monitor) {
  if (!oid(monitor?.generation)) return false;
  const { generation, status, report } = monitor;
  const record = { generation, status };
  if (['published', 'complete'].includes(status)) {
    const { evidence, attempts } = report ?? {};
    const allowed = [
      'healthy',
      'public-unavailable',
      'pair-unverified',
      'configuration-drift',
      'probe-incomplete',
    ];
    if (
      !Number.isSafeInteger(evidence) ||
      evidence < 1 ||
      !Array.isArray(attempts) ||
      !(
        attempts.length === 1 ||
        (attempts.length === 2 && attempts[0] === 'public-unavailable')
      ) ||
      !attempts.every(reason => allowed.includes(reason))
    )
      return false;
    record.report = {
      status: attempts.at(-1) === 'healthy' ? 'healthy' : 'unhealthy',
      evidence,
      attempts,
      advancesQualification: false,
    };
  } else if (!['pending', 'uncertain'].includes(status)) return false;
  return JSON.stringify(record) === JSON.stringify(monitor);
}

function validHistory(history) {
  const positive = value => Number.isSafeInteger(value) && value > 0;
  const seen = new Set();
  return (
    Array.isArray(history) &&
    history.every((entry, index) => {
      const {
        revision,
        requestKind,
        approvalId,
        runId,
        runAttempt,
        checkpoint,
        status,
        pair,
      } = entry;
      if (
        !oid(revision) ||
        !['automatic', 'manual', 'corrective'].includes(requestKind) ||
        ![approvalId, runId, runAttempt].every(positive) ||
        typeof checkpoint !== 'string' ||
        !/^[0-9a-f]{64}$/.test(checkpoint)
      )
        return false;
      for (const key of [revision, 'approval-' + approvalId, 'run-' + runId]) {
        if (seen.has(key)) return false;
        seen.add(key);
      }
      const record = {
        revision,
        requestKind,
        approvalId,
        runId,
        runAttempt,
        checkpoint,
        status,
      };
      if (status === 'held') {
        if (index !== history.length - 1) return false;
      } else {
        if (!['verified', 'recovered', 'reconciled'].includes(status))
          return false;
        record.pair = publicPair(pair);
        if (Object.hasOwn(entry, 'monitor')) {
          if (!validMonitor(entry.monitor)) return false;
          if (
            index !== history.length - 1 &&
            (entry.monitor.status !== 'complete' ||
              (entry.monitor.report.status === 'unhealthy' &&
                history[index + 1].requestKind !== 'corrective'))
          )
            return false;
          record.monitor = entry.monitor;
        }
      }
      return JSON.stringify(entry) === JSON.stringify(record);
    })
  );
}
export async function read(transport) {
  try {
    const snapshot = await transport.readHead({ ...branch, path });
    const history = JSON.parse(snapshot.contents);
    if (
      oid(snapshot.oid) &&
      validHistory(history) &&
      JSON.stringify(history) === snapshot.contents
    )
      return { head: snapshot.oid, history };
  } catch {
    // Never expose provider diagnostics.
  }
  throw new Error('Protected ledger unavailable');
}

export async function commit(transport, state) {
  const contents = JSON.stringify(state.history);
  if (!oid(state.head) || !validHistory(JSON.parse(contents)))
    throw new Error('Invalid release history');
  try {
    const result = await transport.createCommitOnBranch({
      branch: { ...branch },
      expectedHeadOid: state.head,
      message: { headline: 'Record Shared TEST release state' },
      fileChanges: {
        additions: [
          { path, contents: Buffer.from(contents).toString('base64') },
        ],
      },
    });
    const latest = await read(transport);
    if (
      latest.head !== state.head &&
      latest.head === result.commit.oid &&
      JSON.stringify(latest.history) === contents
    ) {
      state.head = latest.head;
      return;
    }
  } catch {
    // A conflict or lost acknowledgement cannot confer writer authority.
  }
  throw new Error('Unconfirmed ledger update');
}

export function publicPair(pair, projectId) {
  const { web, backend } = pair ?? {};
  if (
    web?.projectId !== projectId ||
    typeof web?.deploymentId !== 'string' ||
    !/^dpl_[a-zA-Z0-9]{1,100}$/.test(web.deploymentId) ||
    backend?.deploymentId !== 'zany-rooster-824' ||
    ![web.commit, web.fingerprint, backend.commit, backend.fingerprint].every(
      oid
    )
  )
    throw new Error('Invalid release pair');
  const identity = ({ commit, fingerprint, deploymentId }) => ({
    commit,
    fingerprint,
    deploymentId,
  });
  return { web: identity(web), backend: identity(backend) };
}
export function stagingGitHubLedger({
  transport,
  readEvidence,
  clock,
  projectId,
  currentTest,
  verifyExclusiveWriters,
  verifyOwnerReconciliation,
}) {
  async function requireControl(revision) {
    if (
      (await verifyExclusiveWriters()) !== true ||
      (revision && (await currentTest()) !== revision)
    )
      throw new Error('Release control unavailable');
  }
  let active = false;
  let claim;
  let admitted;
  let pending;
  return {
    async reconcile(expectedHead) {
      const state = await read(transport);
      const held = state.history.at(-1);
      if (
        active ||
        !projectId ||
        state.head !== expectedHead ||
        held?.status !== 'held'
      )
        throw new Error('No matching held release');
      const proof = await verifyOwnerReconciliation({
        head: state.head,
        claim: { ...held },
        projectId,
      });
      const pair = publicPair(proof, projectId);
      await requireControl();
      Object.assign(held, { status: 'reconciled', pair });
      await commit(transport, state);
    },
    async withExclusiveRollout(action, confirmRecovery) {
      if (active) throw new Error('Release already active');
      active = true;
      try {
        const outcome = await action();
        if (['verified', 'recovered'].includes(outcome?.status)) {
          if (!admitted) throw new Error('Missing release claim');
          await requireControl(
            outcome.status === 'verified'
              ? claim.history.at(-1).revision
              : undefined
          );
          const pair =
            outcome.status === 'verified'
              ? pending?.pair
              : publicPair(outcome.recovery, projectId);
          if (!pair) throw new Error('Missing verified pair');
          const confirmRetention =
            outcome.status === 'verified'
              ? pending.confirmRetention
              : confirmRecovery;
          if (confirmRetention && confirmRetention() !== true)
            return {
              status: 'owner-review',
              phase: 'publication',
              advisory: true,
              candidateRevision: claim.history.at(-1).revision,
            };
          Object.assign(claim.history.at(-1), { pair, status: outcome.status });
          await commit(transport, claim);
        }
        return outcome;
      } finally {
        active = false;
        claim = undefined;
        admitted = undefined;
        pending = undefined;
      }
    },
    async claim(revision, request) {
      if (!active || claim) throw new Error('Invalid claim scope');
      claim = {};
      claim = await read(transport);
      if (claim.history.at(-1)?.status === 'held')
        throw new Error('Release held');
      const monitor = claim.history.at(-1)?.monitor;
      if (
        monitor &&
        (monitor.status !== 'complete' ||
          (monitor.report.status === 'unhealthy' &&
            request?.kind !== 'corrective'))
      )
        throw new Error('Monitoring hold');
      const evidence = structuredClone(await readEvidence(revision));
      await requireControl(revision);
      const {
        approvalId,
        runId,
        runAttempt,
        requestKind,
        revision: approved,
        projectId: project,
      } = verifyReleaseEvidence({ ...evidence, now: clock() });
      if (
        approved !== revision ||
        project !== projectId ||
        requestKind !== request?.kind
      )
        throw new Error('Invalid release target');
      if (
        claim.history.some(
          entry =>
            entry.approvalId === approvalId ||
            entry.revision === revision ||
            entry.runId === runId
        )
      )
        return false;
      claim.history.push({
        revision,
        requestKind,
        approvalId,
        runId,
        runAttempt,
        checkpoint: evidence.checkpoint,
        status: 'held',
      });
      await commit(transport, claim);
      await requireControl(revision);
      admitted = verifyReleaseEvidence({ ...evidence, now: clock() });
      return true;
    },
    releaseBinding() {
      if (!admitted) throw new Error('Missing release approval');
      const { revision, requestKind, approvalId, runId, runAttempt } = admitted;
      return { revision, requestKind, approvalId, runId, runAttempt };
    },
    approvesSource(candidate, configuration) {
      return Boolean(
        admitted &&
          admitted.revision === candidate.revision &&
          admitted.tree === candidate.tree &&
          admitted.configuration.web === configuration.web &&
          admitted.configuration.backend === configuration.backend
      );
    },
    async publish(revision, pair, confirmRetention) {
      if (
        !admitted ||
        pair?.kind !== admitted.requestKind ||
        pending ||
        revision !== claim.history.at(-1).revision
      )
        throw new Error('Invalid publication');
      pending = { pair: publicPair(pair, projectId), confirmRetention };
      return true;
    },
  };
}
