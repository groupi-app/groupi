import process from 'node:process';
import { randomUUID } from 'node:crypto';
import {
  readdirSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, isAbsolute, dirname, basename } from 'node:path';

// Relative nested names (tasks/<id>/association.json) only. Callbacks are synchronous.
export function stateDir() {
  const base = process.env.XDG_STATE_HOME || join(homedir(), '.local/state');
  if (!isAbsolute(base)) throw Error('Absolute state directory required');
  return join(base, 'groupi');
}
function check(path, directory, owned = true) {
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st) return false;
  if (
    (directory ? !st.isDirectory() : !st.isFile() || st.nlink !== 1) ||
    (owned && (st.uid !== process.getuid() || st.mode & 0o077))
  )
    throw Error('Unsafe state path');
  return true;
}
function location(name, create) {
  const parts = name.split('/');
  if (!parts.every(p => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(p)))
    throw Error('Unsafe state name');
  const root = stateDir();
  const path = join(root, name);
  let current = '/';
  for (const part of dirname(path).split('/').filter(Boolean)) {
    current = join(current, part);
    if (
      !check(current, true, current === root || current.startsWith(root + '/'))
    ) {
      if (!create) return null;
      mkdirSync(current, { mode: 0o700 });
    }
  }
  check(path, false);
  return path;
}
export function readState(name) {
  const path = location(name, false);
  if (!path || !check(path, false)) return null;
  const value = JSON.parse(readFileSync(path, 'utf8'));
  if (value === null) throw Error('Invalid state');
  return value;
}
export function writeState(name, value) {
  const path = location(name, true);
  const tmp = join(dirname(path), basename(path) + '.' + randomUUID());
  writeFileSync(tmp, JSON.stringify(value), {
    mode: 0o600,
    flag: 'wx',
    flush: true,
  });
  try {
    renameSync(tmp, path);
  } catch (e) {
    unlinkSync(tmp);
    throw e;
  }
}
export function withLock(name, fn) {
  const path = location(name + '.lock', true);
  writeFileSync(path, JSON.stringify({ pid: process.pid, at: Date.now() }), {
    mode: 0o600,
    flag: 'wx',
  });
  try {
    return fn();
  } finally {
    unlinkSync(path);
  }
}
export function listState(name) {
  const path = location(name + '/placeholder', false);
  return path ? readdirSync(dirname(path)) : [];
}
