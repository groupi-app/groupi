import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { recoverEvidence } from './trusted-evidence-proof.mjs';

function gitObject(...args) {
  try {
    return execFileSync(
      'git',
      ['--no-replace-objects', '--no-lazy-fetch', 'cat-file', ...args],
      {
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      }
    );
  } catch {
    throw new Error(
      'Evidence object missing, unreadable, or over the size limit'
    );
  }
}

function readEvidence(commit, checkpoint, mode) {
  if (
    !/^[a-f0-9]{40}$/.test(commit ?? '') ||
    !/^[a-f0-9]{64}$/.test(checkpoint ?? '')
  ) {
    throw new Error(
      'Expected an immutable commit ID and a trusted checkpoint digest'
    );
  }
  if (gitObject('-t', commit).toString().trim() !== 'commit') {
    throw new Error('Expected an immutable commit object');
  }

  const ledger = gitObject('blob', `${commit}:ledger.json`);
  const records = recoverEvidence(JSON.parse(ledger), checkpoint);
  const manifests = Object.create(null);
  for (const {
    observation: { manifestDigest },
  } of records) {
    if (Object.hasOwn(manifests, manifestDigest)) continue;

    const bytes = gitObject(
      'blob',
      `${commit}:manifests/${manifestDigest}.json`
    );
    if (createHash('sha256').update(bytes).digest('hex') !== manifestDigest) {
      throw new Error('Manifest digest mismatch');
    }
    manifests[manifestDigest] =
      mode === '--raw-manifests' ? bytes.toString('utf8') : JSON.parse(bytes);
  }
  return { commit, checkpoint, records, manifests };
}

try {
  const [commit, checkpoint, mode] = process.argv.slice(2);
  process.stdout.write(
    JSON.stringify(readEvidence(commit, checkpoint, mode)) + '\n'
  );
} catch (error) {
  // JSON parser errors can contain data from the manifest.
  const message =
    error instanceof SyntaxError
      ? 'Evidence contains invalid JSON'
      : error.message;
  process.stderr.write(message + '\n');
  process.exitCode = 1;
}
