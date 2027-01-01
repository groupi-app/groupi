import { Buffer } from 'node:buffer';
import { read } from './staging-github-ledger.mjs';

const branch = {
  repositoryNameWithOwner: 'groupi-app/groupi',
  branchName: 'shared-test-ledger',
};
const repositoryId = 645521167;
const path = 'releases.json';
const target = { ...branch, path };
const maxBytes = 512 * 1024;
const validOid = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{40}$/.test(value) &&
  value !== '0'.repeat(40);

// Read the file through the commit tree so it cannot resolve against a
// different branch generation. The dedicated branch contains only this file.
const snapshot = `query SharedTestLedger {
  repository(owner: "groupi-app", name: "groupi") {
    databaseId nameWithOwner
    ref(qualifiedName: "refs/heads/shared-test-ledger") {
      id name prefix
      target {
        oid
        ... on Commit {
          tree {
            entries {
              name mode
              object { ... on Blob { byteSize isBinary isTruncated text } }
            }
          }
        }
      }
    }
  }
}`;
const update = `mutation SharedTestUpdate($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid } }
}`;

function requireProof(condition) {
  if (!condition) throw new Error('Unverified ledger transport');
}

export function stagingGitHubTransport({ fetcher, token, verifyHead }) {
  requireProof(
    typeof fetcher === 'function' &&
      typeof verifyHead === 'function' &&
      typeof token === 'string' &&
      /^[A-Za-z0-9_.-]+$/.test(token)
  );

  async function request(query, variables = {}) {
    try {
      const response = await fetcher('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ query, variables }),
      });
      requireProof(response.status === 200 && response.redirected === false);
      const result = await response.json();
      requireProof(!Object.hasOwn(result, 'errors') && result.data);
      return result.data;
    } catch {
      throw new Error('Unconfirmed GitHub ledger request');
    }
  }

  async function verifiedHead() {
    const { repository } = await request(snapshot);
    const ref = repository?.ref;
    const entries = ref?.target?.tree?.entries;
    const file = entries?.[0];
    const blob = file?.object;
    requireProof(
      repository?.databaseId === repositoryId &&
        repository.nameWithOwner === branch.repositoryNameWithOwner &&
        ref?.prefix === 'refs/heads/' &&
        ref.name === branch.branchName &&
        typeof ref.id === 'string' &&
        ref.id.trim() &&
        validOid(ref.target?.oid) &&
        Array.isArray(entries) &&
        entries.length === 1 &&
        file?.name === path &&
        file.mode === 0o100644 &&
        blob?.isBinary === false &&
        blob.isTruncated === false &&
        typeof blob.text === 'string' &&
        blob.byteSize === Buffer.byteLength(blob.text) &&
        blob.byteSize <= maxBytes
    );
    const head = { oid: ref.target.oid, contents: blob.text, refId: ref.id };
    try {
      requireProof(
        (await verifyHead({ ...target, repositoryId, ...head })) === true
      );
    } catch {
      throw new Error('Untrusted ledger head');
    }
    return head;
  }

  return {
    async readHead(input) {
      requireProof(JSON.stringify(input) === JSON.stringify(target));
      const { oid, contents } = await verifiedHead();
      return { oid, contents };
    },
    async createCommitOnBranch(input) {
      const expectedHeadOid = input?.expectedHeadOid;
      const contents = input?.fileChanges?.additions?.[0]?.contents;
      requireProof(
        validOid(expectedHeadOid) &&
          typeof contents === 'string' &&
          contents.length <= 4 * Math.ceil(maxBytes / 3)
      );
      const bytes = Buffer.from(contents, 'base64');
      const text = bytes.toString('utf8');
      const message = { headline: 'Record Shared TEST release state' };
      const fileChanges = { additions: [{ path, contents }] };
      requireProof(
        bytes.length <= maxBytes &&
          Buffer.from(text).toString('base64') === contents &&
          JSON.stringify(input) ===
            JSON.stringify({ branch, expectedHeadOid, message, fileChanges })
      );
      // Apply the ledger's canonical schema even to direct transport calls.
      const proposed = await read({
        readHead: () => ({ oid: expectedHeadOid, contents: text }),
      });
      requireProof(proposed.history.length > 0);
      // Recheck authority before sending a mutation. Never substitute a
      // newly observed tip for the caller's original compare-and-swap key.
      const head = await verifiedHead();
      requireProof(head.oid === expectedHeadOid);
      const prior = await read({ readHead: () => head });
      requireProof(
        proposed.history.length >= prior.history.length &&
          proposed.history.length <= prior.history.length + 1 &&
          prior.history.every((record, index) => {
            const candidate = proposed.history[index];
            return Object.entries(record).every(([key, value]) => {
              if (
                index === proposed.history.length - 1 &&
                (key === 'monitor' || (key === 'status' && value === 'held'))
              )
                return true;
              return JSON.stringify(value) === JSON.stringify(candidate[key]);
            });
          })
      );
      const result = await request(update, {
        input: {
          branch: { id: head.refId },
          expectedHeadOid,
          message,
          fileChanges,
        },
      });
      const oid = result.createCommitOnBranch?.commit?.oid;
      requireProof(validOid(oid) && oid !== expectedHeadOid);
      return { commit: { oid } };
    },
  };
}
