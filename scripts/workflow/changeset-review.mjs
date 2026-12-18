import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readState, writeState, withLock } from './state.mjs';

const hash = input =>
  createHash('sha256').update(JSON.stringify(input)).digest('hex');

function validateChoices(file, comparison) {
  const choices = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(choices) || !choices.length)
    throw Error('Supply a nonempty list of proposals');
  const normalized = choices.map(({ summary, releases }) => {
    if (
      typeof summary !== 'string' ||
      !/[\p{L}]{3}/u.test(summary) ||
      [...summary].some(char => char.charCodeAt(0) < 32) ||
      /^(fix|update|placeholder|todo|tbd|test|changes?)\W*$/i.test(
        summary.trim()
      )
    )
      throw Error('Describe each user-visible change');
    const entries = Object.entries(releases).sort();
    if (
      !entries.length ||
      entries.some(
        ([pkg, bump]) =>
          !comparison.affected.includes(pkg) ||
          !['patch', 'minor', 'major'].includes(bump)
      )
    )
      throw Error('Check affected package names and patch/minor/major bumps');
    return { summary: summary.trim(), releases: Object.fromEntries(entries) };
  });
  if (
    comparison.missing.some(
      pkg => !normalized.some(choice => Object.hasOwn(choice.releases, pkg))
    )
  )
    throw Error('Include all missing packages in the review');
  return normalized;
}

function batchIdentity(identity, comparison, choices) {
  const { target, material, linked } = comparison;
  const key = hash([
    identity.checkout,
    identity.commonDir,
    identity.branch ?? identity.head,
    target,
  ]);
  const file = 'changesets/' + key + '.json';

  const ids = choices.map(choice =>
    hash([
      key,
      choice,
      linked,
      Object.keys(choice.releases).map(pkg => material[pkg]),
    ])
  );
  if (new Set(ids).size !== ids.length) throw Error('Duplicate proposal');
  return { file, ids };
}

// A matching receipt describes a past review. It never authorizes a write.
export function approval(identity, comparison) {
  const { notes, missing, unknown } = comparison;
  if (missing.length || unknown.length || notes.some(n => n.error))
    return 'unverified';
  if (!notes.length) return 'not-applicable';
  const choices = notes.map(({ summary, releases }) => ({
    summary,
    releases: Object.fromEntries(Object.entries(releases).sort()),
  }));
  const { file, ids } = batchIdentity(identity, comparison, choices);
  const saved = readState(file);
  return saved?.schemaVersion === 1 &&
    Array.isArray(saved.ids) &&
    saved.ids.length === ids.length &&
    ids.every(id => saved.ids.includes(id))
    ? 'matched'
    : 'unverified';
}

export function review(identity, comparison, options) {
  const choices = validateChoices(options.proposals, comparison);
  const { file, ids } = batchIdentity(identity, comparison, choices);
  const digest = hash(ids);
  return withLock(file, () => {
    const saved = readState(file);
    if (saved && (saved.schemaVersion !== 1 || !Array.isArray(saved.ids)))
      throw Error('Invalid review receipt');
    const confirmation = options['record-confirmation'];
    if (confirmation !== undefined && confirmation !== digest)
      throw Error('Review changed. Confirm the current batch.');
    const confirmed = confirmation ? ids : (saved?.ids ?? []);
    if (confirmation) writeState(file, { schemaVersion: 1, ids });
    return {
      digest,
      pending: choices.filter((_, i) => !confirmed.includes(ids[i])),
      reused: ids.filter(id => confirmed.includes(id)).length,
    };
  });
}

export function reminder(identity, comparison) {
  const { target, material, notes, missing, unknown, linked } = comparison;
  const file =
    'changesets/remind-' +
    hash([identity.checkout, identity.commonDir, identity.branch, target]) +
    '.json';
  const digest =
    missing.length || unknown.length || notes.some(n => n.error)
      ? hash([material, notes, missing, unknown, linked])
      : null;
  return withLock(file, () => {
    const saved = readState(file);
    if (saved && saved.schemaVersion !== 1)
      throw Error('Invalid reminder state');
    if ((saved?.digest ?? null) === digest) return false;
    writeState(file, { schemaVersion: 1, digest });
    return !!digest;
  });
}
