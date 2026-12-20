import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { classifyReceipt } from '../browser-verification/diagnostics.mjs';
import {
  mergeSuiteReceipts,
  readJson,
  validExpected,
} from './merge-suite-receipts.mjs';
import { complete } from './receipt.mjs';

const lanes = {
  desktop: ['shared-desktop', 'auth'],
  narrow: ['shared-narrow', 'accessibility'],
  events: ['events', 'permissions'],
};

const webkitLanes = {
  ...lanes,
  desktop: ['shared-desktop', 'permissions'],
  events: ['events', 'auth'],
};

// Only bounded, schema-checked diagnostic data may leave a runner. Recheck
// at the receiver. A missing or suppressed job output must block the merge.
function validate(lane, results, browser, revision) {
  if (
    !Object.hasOwn(lanes, lane) ||
    !Array.isArray(results) ||
    results.length !== lanes[lane].length
  )
    throw Error();
  return results.map(({ full, receipt }) => {
    if (
      !validExpected(full) ||
      classifyReceipt(receipt, { browser, revision }).status === 'unsafe' ||
      receipt.injected ||
      receipt.diagnosticOnly ||
      !Number.isInteger(receipt.exitCode) ||
      !Object.hasOwn(receipt, 'suiteExitCode')
    )
      throw Error();
    return { full, receipt };
  });
}

export function pack(scratch, lane, browser, revision, code) {
  const plan = browser === 'webkit' ? webkitLanes : lanes;
  const results = plan[lane].map(part => ({
    full: readJson(join(scratch, part + '.inventory'), true),
    receipt: readJson(join(scratch, part + '.json')),
  }));
  const value = JSON.stringify({
    lane,
    code,
    results: validate(lane, results, browser, revision),
  });
  if (value.length > 60000) throw Error();
  return value;
}

export function combine(inputs, browser, revision) {
  let code = 0;
  const results = Object.keys(lanes).flatMap(lane => {
    const raw = inputs[lane];
    if (typeof raw !== 'string' || raw.length > 60000) throw Error();
    const data = JSON.parse(raw);
    if (data.lane !== lane || ![0, 1, 130].includes(data.code)) throw Error();
    code = Math.max(code, data.code);
    return validate(lane, data.results, browser, revision);
  });
  const attempts = new Set(results.map(r => r.receipt.attempt));
  if (attempts.size !== results.length) throw Error();
  if (
    results.some(
      ({ receipt }) =>
        receipt.exitCode !== 0 ||
        receipt.suiteExitCode !== 0 ||
        !complete(receipt)
    )
  )
    code ||= 1;
  return mergeSuiteReceipts(
    results,
    browser,
    revision,
    code,
    Object.values(lanes).flat().length
  );
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const [mode, scratch, lane, browser, revision, code] =
      process.argv.slice(2);
    if (mode === 'pack') {
      const value = pack(scratch, lane, browser, revision, Number(code));
      appendFileSync(process.env.GITHUB_OUTPUT, 'bundle=' + value + '\n');
    } else if (mode === 'combine') {
      const inputs = Object.fromEntries(
        Object.keys(lanes).map(k => [k, process.env['LANE_' + k.toUpperCase()]])
      );
      const result = combine(
        inputs,
        process.env.BROWSER,
        process.env.PROOF_REVISION
      );
      writeFileSync(process.env.PROOF_RECEIPT, JSON.stringify(result));
      if (!complete(result) || result.exitCode !== 0) process.exitCode = 1;
    } else throw Error();
  } catch {
    process.stderr.write('Unable to verify all browser partitions.\n');
    process.exitCode = 1;
  }
}
