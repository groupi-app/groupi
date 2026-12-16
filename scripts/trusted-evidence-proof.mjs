import { createHash } from 'node:crypto';

const schema = {
  repositoryId: isPositiveInteger,
  workflowId: isPositiveInteger,
  runId: isPositiveInteger,
  runAttempt: isPositiveInteger,
  source: isGitObject,
  policy: isGitObject,
  tests: isGitObject,
  observedAt: value =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value.replace('Z', '.000Z'),
  manifestDigest: value =>
    typeof value === 'string' && /^[a-f0-9]{64}$/.test(value),
};

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isGitObject(value) {
  return typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
}

function makeRecord(previous, observation) {
  if (
    !observation ||
    Object.keys(observation).length !== Object.keys(schema).length ||
    !Object.entries(schema).every(
      ([key, validate]) =>
        Object.hasOwn(observation, key) && validate(observation[key])
    )
  ) {
    throw new Error('Invalid evidence observation');
  }

  const record = {
    version: 1,
    previous,
    observation: Object.fromEntries(
      Object.keys(schema).map(key => [key, observation[key]])
    ),
  };
  const digest = createHash('sha256')
    .update(JSON.stringify(record))
    .digest('hex');
  return { ...record, digest };
}

function attemptKey({ repositoryId, runId, runAttempt }) {
  return `${repositoryId}/${runId}/${runAttempt}`;
}

// These inputs come exclusively from the trusted observer and its own storage.
export function appendEvidence(records, observation) {
  const previous = records.at(-1)?.digest ?? null;
  const record = makeRecord(previous, observation);
  const existing = records.find(
    entry => attemptKey(entry.observation) === attemptKey(observation)
  );
  if (!existing) return [...records, record];

  const retry = makeRecord(existing.previous, observation);
  if (retry.digest !== existing.digest) {
    throw new Error('Conflicting evidence for existing attempt');
  }
  return records;
}

// The checkpoint must come from a separately trusted source. A digest supplied
// alongside candidate records cannot establish their provenance.
export function recoverEvidence(records, trustedCheckpoint) {
  if (!Array.isArray(records) || records.length === 0 || !trustedCheckpoint) {
    throw new Error('Missing evidence or trusted checkpoint');
  }
  const recovered = [];
  const attempts = new Set();
  let previous = null;
  for (const entry of records) {
    const record = makeRecord(previous, entry.observation);
    const key = attemptKey(record.observation);
    if (
      entry.version !== record.version ||
      entry.previous !== previous ||
      entry.digest !== record.digest ||
      attempts.has(key)
    ) {
      throw new Error('Invalid evidence history');
    }
    recovered.push(record);
    attempts.add(key);
    previous = record.digest;
  }
  if (previous !== trustedCheckpoint) {
    throw new Error('Evidence does not match the trusted checkpoint');
  }
  return recovered;
}
