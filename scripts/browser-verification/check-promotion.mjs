import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { shaPattern } from './observation.mjs';
import { decidePromotion } from './promotion.mjs';

function git(args) {
  return execFileSync('git', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    .toString()
    .trim();
}

function treeOf(revision) {
  if (!shaPattern.test(revision ?? '')) throw new Error();
  return git(['rev-parse', revision + '^{tree}']);
}

function resolveHistory(db) {
  return db
    .prepare(
      'SELECT id, kind, revision, status, report FROM observations ORDER BY rowid'
    )
    .all()
    .map(({ id, kind, revision, status, report }) => {
      const evidence = report === null ? {} : JSON.parse(report);
      let sourceTree = evidence.sourceTree;
      if (!shaPattern.test(sourceTree ?? '')) {
        try {
          sourceTree = treeOf(revision);
        } catch {
          sourceTree = null;
        }
      }
      return {
        ...evidence,
        id,
        kind,
        revision,
        status: status ?? 'pending',
        sourceTree,
      };
    });
}

function check() {
  if (
    process.env.GITHUB_REPOSITORY !== 'groupi-app/groupi' ||
    process.env.GITHUB_EVENT_NAME !== 'merge_group'
  )
    throw new Error();
  const { merge_group: group } = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')
  );
  if (
    group?.base_ref !== 'refs/heads/main' ||
    !shaPattern.test(group.base_sha ?? '') ||
    !shaPattern.test(group.head_sha ?? '') ||
    group.head_sha !== process.env.GITHUB_SHA ||
    !/^refs\/heads\/gh-readonly-queue\/main\/[a-zA-Z0-9_./-]+$/.test(
      group.head_ref ?? ''
    )
  )
    throw new Error();
  git(['check-ref-format', group.head_ref]);
  git(['fetch', '--no-tags', 'origin', group.head_ref]);
  if (git(['rev-parse', 'FETCH_HEAD']) !== group.head_sha) throw new Error();
  git(['merge-base', '--is-ancestor', group.base_sha, group.head_sha]);

  const tree = treeOf(group.head_sha);
  const anchor = process.env.GROUPI_PROMOTION_ACTIVATION;
  if (!anchor) return { status: 'observation', tree };
  const configPath = process.env.GROUPI_VERIFICATION_CONFIG ?? '';
  if (!isAbsolute(configPath)) throw new Error();
  const { stateDirectory } = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!isAbsolute(stateDirectory ?? '')) throw new Error();
  const db = new DatabaseSync(join(stateDirectory, 'observations.sqlite'), {
    readOnly: true,
  });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    return {
      ...decidePromotion({
        history: resolveHistory(db),
        anchor,
        tree,
        now: Date.now(),
      }),
      tree,
    };
  } finally {
    db.close();
  }
}

try {
  const { status, tree, evidence } = check();
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    '## Browser promotion\n\nCandidate tree `' +
      tree +
      '` · **' +
      status +
      '**' +
      (/^(?:candidate|staging)-\d+$/.test(evidence ?? '')
        ? ' · Evidence `' + evidence + '`'
        : '') +
      '\n'
  );
  if (status !== 'verified') process.exitCode = 1;
} catch {
  console.error(
    'Unable to establish the prospective merge tree or trusted observation history.'
  );
  process.exitCode = 1;
}
