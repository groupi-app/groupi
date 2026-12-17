import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function assessHistoricalPresence({
  baseline,
  observed,
  current,
  currentProfiles,
  trustedManifests,
}) {
  const baselineIds = new Set(baseline.map(row => row._id));
  const currentById = new Map(current.map(row => [row._id, row]));
  const profiles = new Set(currentProfiles.map(row => row._id));
  const fixtureOwners = new Set(
    trustedManifests.map(manifest => manifest.personId).filter(Boolean)
  );
  const candidates = observed
    .filter(row => !baselineIds.has(row._id))
    .sort((left, right) => (left._id < right._id ? -1 : 1));
  const report = {
    candidates: candidates.length,
    attributable: 0,
    ambiguous: 0,
    alreadyAbsent: 0,
    missingOwnershipEvidence: 0,
    profilePresent: 0,
    rowMismatch: 0,
    currentRows: current.length,
    projectedRows: current.length,
  };
  const targets = [];

  const dispositions = candidates.map((candidate, index) => {
    const ordinal = index + 1;
    const row = currentById.get(candidate._id);
    if (!row) {
      report.alreadyAbsent++;
      return { candidate: ordinal, status: 'alreadyAbsent' };
    }

    let reason;
    if (row.personId !== candidate.personId) {
      reason = 'rowMismatch';
    } else if (profiles.has(row.personId)) {
      reason = 'profilePresent';
    } else if (!fixtureOwners.has(row.personId)) {
      reason = 'missingOwnershipEvidence';
    }
    if (reason) {
      report[reason]++;
      return { candidate: ordinal, status: 'ambiguous', reason };
    }

    targets.push(row);
    return { candidate: ordinal, status: 'attributable' };
  });

  report.attributable = targets.length;
  report.ambiguous =
    report.candidates - report.alreadyAbsent - report.attributable;
  report.projectedRows -= report.attributable;
  return { report, dispositions, targets };
}

function readTable(archive, table) {
  const content = execFileSync(
    'unzip',
    ['-p', resolve(archive), `${table}/documents.jsonl`],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  return content
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [, , baseline, observed, current, ...manifests] = process.argv;
  if (!current) {
    console.error(
      'Usage: node historical-presence.mjs baseline.zip observed.zip current.zip [trusted manifest paths...]'
    );
    process.exitCode = 1;
  } else {
    try {
      const { report, dispositions } = assessHistoricalPresence({
        baseline: readTable(baseline, 'personPresence'),
        observed: readTable(observed, 'personPresence'),
        current: readTable(current, 'personPresence'),
        currentProfiles: readTable(current, 'persons'),
        trustedManifests: manifests.map(path =>
          JSON.parse(readFileSync(path, 'utf8'))
        ),
      });
      console.log(JSON.stringify({ ...report, dispositions }, null, 2));
    } catch {
      console.error(
        'Could not read the presence snapshots or fixture manifests.'
      );
      process.exitCode = 1;
    }
  }
}
