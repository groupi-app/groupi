import console from 'node:console';
import process from 'node:process';
import { randomUUID } from 'node:crypto';

export function createReport({
  stage,
  checks,
  identity,
  taskId = null,
  ...metadata
}) {
  const openGates = checks
    .filter(
      c =>
        ['error', 'failed', 'cancelled'].includes(c.status) ||
        (c.required &&
          !['ready', 'warning', 'not-applicable'].includes(c.status))
    )
    .map(c => c.id);
  const has = status => checks.some(c => c.status === status);
  const exitCode = has('error')
    ? 3
    : has('failed')
      ? 1
      : openGates.length
        ? 2
        : 0;
  return {
    ...metadata,
    schemaVersion: 1,
    runId: randomUUID(),
    taskId,
    stage,
    identity,
    finishedAt: new Date().toISOString(),
    exitCode,
    checks,
    openGates,
  };
}

export function printReport(report, args = process.argv.slice(2)) {
  process.exitCode = report.exitCode;
  if (args.includes('--json')) {
    console.log(JSON.stringify(report));
    return;
  }
  const quiet = args.includes('--quiet');
  const id = report.identity;
  if (!quiet && id?.checkout)
    console.log(id.checkout, id.branch ?? 'detached', id.head);
  for (const check of report.checks) {
    if (quiet && ['ready', 'not-applicable'].includes(check.status)) continue;
    console.log(`[${check.status}] ${check.id} — ${check.reason}`);
    if (args.includes('--explain') && check.nextAction)
      console.log(`  ${check.affectedWork}: ${check.nextAction}`);
  }
}
