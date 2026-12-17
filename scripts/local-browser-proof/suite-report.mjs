import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { uniqueFailureDiagnostics } from './failure-diagnostic.mjs';

const caseId = /^[a-f0-9]{64}$/;
const outcomes = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'];

export function accountForSuite(expected, observed) {
  const ids = Array.isArray(expected)
    ? expected.filter(id => typeof id === 'string' && caseId.test(id))
    : [];
  const inventory = new Set(ids);
  const entries = Object.entries(observed ?? {});
  const cases = Object.fromEntries(
    entries.filter(
      ([id, attempts]) =>
        inventory.has(id) &&
        Array.isArray(attempts) &&
        attempts.length > 0 &&
        attempts.length <= 3 &&
        attempts.every(outcome => outcomes.includes(outcome))
    )
  );
  const complete =
    inventory.size > 0 &&
    inventory.size === expected.length &&
    inventory.size === entries.length &&
    entries.length === Object.keys(cases).length;
  let status = 'incomplete';
  if (complete) {
    const sequences = Object.values(cases);
    status = sequences.some(attempts => attempts.at(-1) !== 'passed')
      ? 'failed'
      : sequences.some(attempts => attempts.length > 1)
        ? 'flaky'
        : 'passed';
  }
  return { status, expectedCases: [...inventory].sort(), cases };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const readReport = (path, marker) => {
    try {
      const lines = readFileSync(path, 'utf8')
        .split('\n')
        .filter(line => line.startsWith(marker));
      if (lines.length === 1) return JSON.parse(lines[0].slice(marker.length));
    } catch {
      // A missing or malformed report is incomplete evidence.
    }
  };
  function readInterruptedAttempts(path) {
    const cases = new Map();
    try {
      for (const line of readFileSync(path, 'utf8').split('\n')) {
        if (!line.startsWith('GROUPI_SUITE_CASE ')) continue;
        try {
          const [id, retry, outcome] = JSON.parse(
            line.slice('GROUPI_SUITE_CASE '.length)
          );
          if (
            typeof id !== 'string' ||
            !caseId.test(id) ||
            !outcomes.includes(outcome)
          )
            continue;
          const attempts = cases.get(id) ?? [];
          if (retry === attempts.length && retry < 3) {
            attempts.push(outcome);
            cases.set(id, attempts);
          }
        } catch {
          // A truncated attempt cannot establish a result.
        }
      }
    } catch {
      // A missing output file contains no attempts.
    }
    return Object.fromEntries(cases);
  }
  const [inventoryPath, runPath] = process.argv.slice(2);
  const finalized = readReport(runPath, 'GROUPI_SUITE_ATTEMPTS ');
  const report = accountForSuite(
    readReport(inventoryPath, 'GROUPI_SUITE_INVENTORY '),
    finalized ?? readInterruptedAttempts(runPath)
  );
  if (!finalized) report.status = 'incomplete';
  const failures = [];
  const marker = 'GROUPI_SUITE_FAILURE ';
  try {
    for (const line of readFileSync(runPath, 'utf8').split('\n')) {
      if (!line.startsWith(marker)) continue;
      try {
        failures.push(JSON.parse(line.slice(marker.length)));
      } catch {
        // Ignore an interrupted or malformed diagnostic.
      }
    }
  } catch {
    // No browser output was produced.
  }
  const safeFailures = uniqueFailureDiagnostics(failures, report.cases);
  if (safeFailures.length) report.failures = safeFailures;
  console.log(JSON.stringify(report));
}
