import { createHash } from 'node:crypto';
import { readState, writeState } from './state.mjs';
const file = 'watches/managed.json';
const digest = history =>
  createHash('sha256').update(JSON.stringify(history)).digest('hex');

export function history() {
  const record = readState(file);
  if (record === null) return [];
  if (
    record.schemaVersion !== 1 ||
    !Array.isArray(record.history) ||
    record.digest !== digest(record.history)
  )
    throw Error();
  return record.history;
}
export function append(entries, entry) {
  const updated = [...entries, entry];
  writeState(file, {
    schemaVersion: 1,
    history: updated,
    digest: digest(updated),
  });
}
export function managedStatus(pr, entries = history()) {
  const active = new Map();
  for (const entry of entries) {
    if (entry.command === 'pause') active.set(entry.scope, entry);
    if (entry.command === 'resume') active.delete(entry.scope);
  }
  return {
    pause: active.get('all') ?? active.get('pr:' + pr) ?? null,
    workflows: [...active.values()].filter(e =>
      e.scope.startsWith('workflow:')
    ),
    nativeControl:
      'Unsupported here. Check Watch under Linked items on the parent T3 thread.',
    nextEligibleRun: null,
  };
}
