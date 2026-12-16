import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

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
  const [inventoryPath, runPath] = process.argv.slice(2);
  console.log(
    JSON.stringify(
      accountForSuite(
        readReport(inventoryPath, 'GROUPI_SUITE_INVENTORY '),
        readReport(runPath, 'GROUPI_SUITE_ATTEMPTS ')
      )
    )
  );
}
