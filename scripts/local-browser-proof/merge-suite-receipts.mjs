import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { accountForSuite } from './suite-report.mjs';
import { uniqueFailureDiagnostics } from './failure-diagnostic.mjs';
import { complete } from './receipt.mjs';

const parts = ['shared', 'permissions', 'remaining'];
const marker = 'GROUPI_SUITE_INVENTORY ';
const hash = /^[a-f0-9]{64}$/;

export function readJson(path, inventory = false) {
  try {
    const text = readFileSync(path, 'utf8');
    if (text.length > 1024 * 1024) return null;
    if (!inventory) return JSON.parse(text);
    const lines = text.split('\n').filter(line => line.startsWith(marker));
    if (lines.length === 1) return JSON.parse(lines[0].slice(marker.length));
  } catch {
    // Missing or malformed reports cannot establish completeness.
  }
  return null;
}

export function validExpected(ids) {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.every(id => typeof id === 'string' && hash.test(id)) &&
    new Set(ids).size === ids.length
  );
}

export function mergeSuiteReceipts(
  results,
  browser,
  revision,
  code,
  expectedParts = parts.length
) {
  const receipts = results.map(({ receipt }) =>
    receipt?.browser === browser &&
    receipt.revision === revision &&
    receipt.mode === 'suite' &&
    receipt.scenario === 'normal' &&
    receipt.releaseEligible === false
      ? receipt
      : null
  );
  const template = receipts.find(Boolean);
  if (!template) return null;

  const expected =
    results
      .map(({ full }) => full)
      .find(validExpected)
      ?.slice()
      .sort() ?? [];
  const baseline = JSON.stringify(expected);
  const selected = new Set();
  const observed = new Map();
  let valid = results.length === expectedParts && expected.length > 0;
  for (const [index, receipt] of receipts.entries()) {
    const { full } = results[index];
    const inventory = receipt?.inventory;
    if (
      !validExpected(full) ||
      JSON.stringify(full.slice().sort()) !== baseline
    ) {
      valid = false;
    }
    if (
      !validExpected(inventory?.expectedCases) ||
      !inventory.cases ||
      typeof inventory.cases !== 'object' ||
      Array.isArray(inventory.cases)
    ) {
      valid = false;
      continue;
    }
    if (!['passed', 'failed', 'flaky'].includes(inventory.status))
      valid = false;
    for (const id of inventory.expectedCases) {
      if (selected.has(id)) valid = false;
      selected.add(id);
    }
    for (const [id, attempts] of Object.entries(inventory.cases)) {
      if (observed.has(id) || !inventory.expectedCases.includes(id)) {
        valid = false;
        continue;
      }
      observed.set(id, attempts);
    }
  }
  const inventory = accountForSuite(expected, Object.fromEntries(observed));
  if (
    !valid ||
    selected.size !== expected.length ||
    expected.some(id => !selected.has(id))
  ) {
    inventory.status = 'incomplete';
  }
  const failures = uniqueFailureDiagnostics(
    receipts.flatMap(receipt => receipt?.inventory?.failures ?? []),
    inventory.cases
  );
  if (failures.length) inventory.failures = failures;

  const all = field =>
    receipts.length === expectedParts &&
    receipts.every(receipt => receipt?.[field] === true);
  const sum = field =>
    receipts.reduce((total, receipt) => total + (receipt?.[field] ?? 0), 0);
  const blocked = receipts.find(
    receipt =>
      receipt &&
      !['passed', 'failed', 'flaky', 'incomplete'].includes(receipt.status)
  );
  return {
    ...template,
    inventory,
    status: blocked?.status ?? (code === 130 ? 'cancelled' : inventory.status),
    phase: blocked?.phase ?? 'browser',
    exitCode: code,
    backendExitCode: null,
    suiteExitCode: receipts.some(receipt => receipt?.suiteExitCode == null)
      ? null
      : (receipts.find(receipt => receipt.suiteExitCode !== 0)?.suiteExitCode ??
        0),
    isolated: all('isolated'),
    discarded: all('discarded'),
    captureVerified: all('captureVerified'),
    fixtureRetired: all('fixtureRetired'),
    elapsedSeconds: sum('elapsedSeconds'),
    startupSeconds: sum('startupSeconds'),
    preparationSeconds: sum('preparationSeconds'),
  };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [scratch, output, browser, revision, code] = process.argv.slice(2);
  const results = parts.map(part => ({
    receipt: readJson(join(scratch, part + '.json')),
    full: readJson(join(scratch, part + '.inventory'), true),
  }));
  const receipt = mergeSuiteReceipts(results, browser, revision, Number(code));
  if (receipt) writeFileSync(output, JSON.stringify(receipt));
  process.exitCode =
    receipt && complete(receipt) && receipt.exitCode === 0 ? 0 : 1;
}
