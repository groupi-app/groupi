import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const expiryMs = 2 * 60 * 60 * 1000;
export const sweepIntervalMs = 30 * 60 * 1000;
const channels = 'discord,email,push,webhook';
const identifier = /^[a-zA-Z0-9_-]{1,128}$/;
const revisionPattern = /^[0-9a-f]{40}$/;
const kinds = ['backend', 'web'];

function ensure(condition, reason) {
  if (!condition) throw new Error(reason);
}

function canonicalOrigin(value, suffix) {
  const url = new URL(value);
  return (
    value === url.origin &&
    url.protocol === 'https:' &&
    url.port === '' &&
    url.hostname.endsWith(suffix)
  );
}

export function openLifecycle({ database, adapter, projects, now = Date.now }) {
  ensure(
    kinds.every(kind => identifier.test(projects[kind] ?? '')),
    'Dedicated preview projects required'
  );
  const db = new DatabaseSync(database);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS runs (
      runId TEXT PRIMARY KEY, requestId TEXT UNIQUE NOT NULL,
      kind TEXT NOT NULL, revision TEXT NOT NULL, generation INTEGER,
      status TEXT NOT NULL, expiresAt INTEGER, backendId TEXT, webId TEXT,
      backendPending INTEGER NOT NULL DEFAULT 0, webPending INTEGER NOT NULL DEFAULT 0,
      credentialPending INTEGER NOT NULL DEFAULT 0,
      fixtureRetired INTEGER NOT NULL DEFAULT 0, receipt TEXT
    );
  `);

  const get = runId =>
    db.prepare('SELECT * FROM runs WHERE runId = ?').get(runId);
  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function requireOwned(kind, resource, run) {
    ensure(
      kinds.includes(kind) &&
        resource &&
        resource.target === 'preview' &&
        resource.owner === run.runId &&
        resource.project === projects[kind] &&
        identifier.test(resource.id ?? ''),
      'Resource ownership not established'
    );
  }

  async function admit(request) {
    const claim = await adapter.authorize(request);
    ensure(
      claim &&
        identifier.test(claim.id ?? '') &&
        revisionPattern.test(claim.revision ?? '') &&
        (claim.kind === 'candidate' ||
          (claim.kind === 'staging' &&
            Number.isSafeInteger(claim.generation) &&
            claim.generation > 0)),
      'Trusted immutable request required'
    );
    return transaction(() => {
      const existing = db
        .prepare('SELECT * FROM runs WHERE requestId = ?')
        .get(claim.id);
      if (existing) {
        ensure(
          existing.revision === claim.revision &&
            existing.kind === claim.kind &&
            existing.generation === (claim.generation ?? null),
          'Conflicting request'
        );
        return { runId: existing.runId, status: existing.status };
      }
      const runId = randomUUID();
      let status = 'queued';
      if (claim.kind === 'staging') {
        const { latest } = db
          .prepare(
            "SELECT max(generation) AS latest FROM runs WHERE kind = 'staging'"
          )
          .get();
        ensure(latest !== claim.generation, 'Conflicting staging generation');
        if (latest > claim.generation) status = 'superseded';
        else
          db.prepare(
            "UPDATE runs SET status = 'superseded' WHERE kind = 'staging' AND status = 'queued'"
          ).run();
      }
      db.prepare(
        'INSERT INTO runs (runId, requestId, kind, revision, generation, status) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        runId,
        claim.id,
        claim.kind,
        claim.revision,
        claim.generation ?? null,
        status
      );
      return { runId, status };
    });
  }

  function active(runId) {
    const run = get(runId);
    ensure(
      run?.status === 'active' && now() < run.expiresAt,
      'Preview lease ended'
    );
    return run;
  }

  async function provision(runId) {
    const started = transaction(() => {
      ensure(get(runId)?.status === 'queued', 'Run is not queued');
      const { count } = db
        .prepare(
          "SELECT count(*) AS count FROM runs WHERE status IN ('active','cleaning')"
        )
        .get();
      if (count >= 2) return false;
      db.prepare(
        "UPDATE runs SET status = 'active', expiresAt = ? WHERE runId = ?"
      ).run(now() + expiryMs, runId);
      return true;
    });
    if (!started) return { runId, status: 'queued' };

    try {
      await adapter.preflight?.('backend', active(runId));
      const run = active(runId);
      db.prepare('UPDATE runs SET backendPending = 1 WHERE runId = ?').run(
        runId
      );
      const backend = await adapter.acquire('backend', run);
      requireOwned('backend', backend, run);
      db.prepare(
        "UPDATE runs SET backendId = ?, backendPending = 0 WHERE runId = ? AND status = 'active'"
      ).run(backend.id, runId);
      ensure(
        backend.revision === run.revision &&
          canonicalOrigin(backend.origin, '.convex.cloud'),
        'Backend identity mismatch'
      );
      const webConfig = { backendUrl: backend.origin };
      await adapter.preflight?.('web', active(runId), webConfig);
      active(runId);
      db.prepare('UPDATE runs SET webPending = 1 WHERE runId = ?').run(runId);
      const web = await adapter.acquire('web', run, webConfig);
      requireOwned('web', web, run);
      db.prepare(
        "UPDATE runs SET webId = ?, webPending = 0 WHERE runId = ? AND status = 'active'"
      ).run(web.id, runId);
      ensure(
        web.revision === run.revision &&
          canonicalOrigin(web.origin, '.vercel.app'),
        'Web identity mismatch'
      );
      active(runId);
      await adapter.prepare?.(run, { backend, web });
      active(runId);
      const proof = await adapter.inspect(run, {
        backendId: backend.id,
        webId: web.id,
      });
      requireOwned('backend', proof.backend, run);
      requireOwned('web', proof.web, run);
      ensure(
        proof.backend.id === backend.id &&
          proof.backend.origin === backend.origin &&
          proof.backend.healthy === true &&
          proof.backend.sourceRevision === run.revision &&
          proof.web.id === web.id &&
          proof.web.origin === web.origin &&
          proof.web.immutable === true &&
          proof.web.revision === run.revision &&
          proof.web.backendUrl === backend.origin,
        'Preview readiness mismatch'
      );
      ensure(
        proof.isolation?.runId === runId &&
          proof.isolation.expiresAt === run.expiresAt &&
          [...proof.isolation.channels].sort().join(',') === channels,
        'Delivery isolation not established'
      );
      active(runId);
      db.prepare('UPDATE runs SET credentialPending = 1 WHERE runId = ?').run(
        runId
      );
      const credentials = await adapter.credentials(run, backend);
      ensure(
        credentials?.owner === runId &&
          credentials.expiresAt === run.expiresAt &&
          typeof credentials.fixtureKey === 'string' &&
          credentials.fixtureKey.length > 0,
        'Fixture credential mismatch'
      );
      active(runId);
      return {
        status: 'ready',
        runId,
        revision: run.revision,
        expiresAt: run.expiresAt,
        webOrigin: web.origin,
        backendUrl: backend.origin,
        credentials: { fixtureKey: credentials.fixtureKey },
      };
    } catch (failure) {
      const receipt = await finish(runId);
      const error = new Error(
        receipt.status === 'confirmed'
          ? 'Preview provisioning failed'
          : 'Preview provisioning and cleanup failed'
      );
      error.code =
        failure?.code === 'ISOLATION_UNVERIFIED'
          ? 'ISOLATION_UNVERIFIED'
          : 'PROVISION_FAILED';
      throw error;
    }
  }

  async function audit(runId) {
    const run = active(runId);
    const counts = await adapter.auditDelivery(run);
    active(runId);
    return { status: 'verified', runId, counts };
  }

  async function finish(runId) {
    const run = transaction(() => {
      const current = get(runId);
      ensure(current, 'Unknown run');
      if (['active', 'queued', 'superseded'].includes(current.status)) {
        db.prepare("UPDATE runs SET status = 'cleaning' WHERE runId = ?").run(
          runId
        );
      }
      return get(runId);
    });
    if (run.receipt) return JSON.parse(run.receipt);
    try {
      // Fence active callers before retirement. Late provider creates are
      // accounted for by durable acquisition intents.
      await adapter.fence(run);
      await adapter.revoke(run);
      if (run.credentialPending && !run.fixtureRetired) {
        ensure(
          (await adapter.retireFixtures(run)) === true,
          'Fixture retirement unconfirmed'
        );
        db.prepare('UPDATE runs SET fixtureRetired = 1 WHERE runId = ?').run(
          runId
        );
      }
      const resources = await adapter.inventory(run);
      const seen = new Set();
      for (const resource of resources) {
        const { kind } = resource;
        requireOwned(kind, resource, run);
        ensure(
          !seen.has(kind) &&
            (!run[kind + 'Id'] || run[kind + 'Id'] === resource.id),
          'Conflicting resource ownership'
        );
        seen.add(kind);
        // Record resources whose create responses were lost before deleting.
        db.prepare(
          `UPDATE runs SET ${kind}Id = ?, ${kind}Pending = 0 WHERE runId = ?`
        ).run(resource.id, runId);
      }
      for (const resource of resources)
        await adapter.destroy(resource.kind, run, resource.id);
      const recorded = get(runId);
      const proof = await adapter.confirmCleanup(recorded);
      ensure(
        proof?.credentialsRevoked === true &&
          proof.deploymentsAbsent === true &&
          identifier.test(proof.evidenceId ?? ''),
        'Independent cleanup evidence missing'
      );
      const receipt = {
        status: 'confirmed',
        runId,
        revision: run.revision,
        confirmedAt: now(),
        evidenceId: proof.evidenceId,
        backendId: recorded.backendId,
        webId: recorded.webId,
      };
      db.prepare(
        "UPDATE runs SET status = 'closed', receipt = ? WHERE runId = ? AND receipt IS NULL"
      ).run(JSON.stringify(receipt), runId);
      return JSON.parse(get(runId).receipt);
    } catch {
      const current = get(runId);
      return current.receipt
        ? JSON.parse(current.receipt)
        : { status: 'unconfirmed', runId };
    }
  }

  async function sweep() {
    const rows = db
      .prepare(
        "SELECT runId FROM runs WHERE status = 'cleaning' OR (status = 'active' AND expiresAt <= ?)"
      )
      .all(now());
    return Promise.all(rows.map(({ runId }) => finish(runId)));
  }

  return { admit, provision, audit, finish, sweep, close: () => db.close() };
}
