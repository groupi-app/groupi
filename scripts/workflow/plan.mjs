import console from 'node:console';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inspectTarget, git, probe } from './inventory.mjs';
import { createReport, printReport } from './report.mjs';

const digest = value =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
function category(path) {
  if (/(^|\/)\.env|\.(pem|key)$/i.test(path)) return 'environment';
  if (/\.(db|sql|sqlite\d?)(-|$)/i.test(path)) return 'database';
  if (/(^|\/)assets\//i.test(path)) return 'assets';
  if (/(^|\/)node_modules\//.test(path)) return 'dependencies';
  if (/(^|\/)(\.turbo|\.cache|\.next\/cache)\//.test(path)) return 'cache';
  if (/(^|\/)(dist|coverage|\.next)\//.test(path)) return 'artifacts';
  return 'other';
}
function ignoredData(row) {
  const raw =
    row.pathStatus === 'present'
      ? git(
          row.checkout,
          'ls-files',
          '--others',
          '--ignored',
          '--exclude-standard',
          '-z'
        )
      : null;
  if (raw === null) return { categories: ['unknown'], fingerprint: null };
  const paths = raw.split('\0').filter(Boolean);
  return {
    categories: [...new Set(paths.map(category))].sort(),
    fingerprint: digest(paths),
  };
}
function estimate(root, requested) {
  const caveat =
    'Apparent bytes only. Shared files, clones and hard links may inflate totals. Reclaimed space is not guaranteed.';
  if (!requested) return { bytes: null, caveat };
  let bytes = 0;
  const byCategory = {};
  function walk(folder) {
    for (const name of readdirSync(join(root, folder))) {
      const path = join(folder, name);
      if (path === '.git') continue;
      const s = lstatSync(join(root, path));
      if (s.isDirectory()) walk(path);
      else {
        bytes += s.size;
        const key = category(path);
        byCategory[key] = (byCategory[key] ?? 0) + s.size;
      }
    }
  }
  try {
    walk('');
    return { bytes, byCategory, caveat, measuredAt: new Date().toISOString() };
  } catch {
    return { bytes: null, caveat };
  }
}

// Only process working directories are requested. Do not collect commands.
function processes(row) {
  if (row.pathStatus !== 'present') return 'unknown';
  const raw = probe(
    'lsof',
    ['-nP', '-a', '-u', String(process.getuid()), '-d', 'cwd', '-F0pfn'],
    process.cwd()
  );
  if (!raw?.endsWith('\0')) return 'unknown';
  const paths = raw
    .split('\0')
    .filter(f => f.startsWith('n'))
    .map(f => f.slice(1));
  if (
    !paths.length ||
    paths.some(p => !p.startsWith('/')) ||
    paths.length !== raw.split('\0').filter(f => f.trim() === 'fcwd').length
  )
    return 'unknown';
  return paths.some(p => p === row.checkout || p.startsWith(row.checkout + '/'))
    ? 'busy'
    : 'idle';
}

const rules = {
  merged: [7, 'review merged work'],
  closed: [30, 'review closed unmerged work — risk of data loss'],
  none: [60, 'request ownership review before treating as abandoned'],
};

function plan() {
  const args = process.argv.slice(2);
  const pos = args.indexOf('--id');
  if (pos < 0) throw Error();
  const id = args.splice(pos, 2)[1];
  if (
    !/^[a-f0-9]{64}$/.test(id) ||
    args.some(a => !['--json', '--online', '--size'].includes(a))
  )
    throw Error();
  const row = inspectTarget(id, args.includes('--online'));
  const {
    host,
    commonDir,
    checkout,
    branch,
    head,
    locked,
    pinned,
    pathStatus,
    statusHash,
  } = row;
  const ignored = ignoredData(row);

  const identity = {
    id,
    host,
    commonDir,
    checkout,
    branch,
    head,
    target: row.target,
    baseSha: row.baseSha ?? null,
    repository: row.repository ?? null,
  };
  const size = estimate(
    checkout,
    args.includes('--size') && pathStatus === 'present'
  );
  const processStatus = processes(row);
  const risks = [];
  if (row.primary) risks.push('primary');
  if (locked) risks.push('locked');
  if (pinned !== false) risks.push(pinned ? 'pinned' : 'pins unavailable');
  if (row.dirty !== false) risks.push(row.dirty ? 'dirty' : 'status unknown');
  if (row.unpublished !== 0 || row.ahead > 0)
    risks.push('unpublished or unknown commits');
  if (ignored.categories.length) risks.push('ignored data');
  if (pathStatus !== 'present')
    risks.push('check volume availability and locks');
  if (processStatus !== 'idle') risks.push('processes ' + processStatus);
  if (!row.tasksAvailable || !row.rexAvailable || row.ambiguous)
    risks.push('uncertain ownership or activity');
  if (row.flags.includes('Active') || row.flags.includes('Waiting'))
    risks.push('active or waiting');
  const pr = {
    status: row.prStatus,
    number: row.pr ?? null,
    mergeCommit: row.mergeCommit ?? null,
    updatedAt: row.prUpdatedAt ?? null,
    mergedAt: row.mergedAt ?? null,
  };
  const rule = rules[row.prStatus];
  if (
    !rule ||
    row.multiplePRs ||
    (row.prStatus !== 'none' && (!row.baseSha || !row.prUpdatedAt))
  )
    risks.push('open or uncertain PR');
  const newest = Math.max(
    Date.parse(row.lastActivityAt),
    Date.parse(row.commitAt),
    Date.parse(row.mergedAt) || 0,
    Date.parse(row.prUpdatedAt) || 0
  );
  const inactiveDays = Math.floor((Date.now() - newest) / 86400000);
  if (!Number.isFinite(inactiveDays) || inactiveDays < 0)
    risks.push('inactivity unknown');
  else if (rule && inactiveDays < rule[0]) risks.push('recent activity');
  if (Date.now() - Date.parse(row.observedAt) > 60000)
    risks.push('stale scan, refresh required');
  const activity = {
    tasks: row.tasks,
    sessions: row.sessions,
    commitAt: row.commitAt,
    lastActivityAt: row.lastActivityAt,
    inactiveDays,
    processStatus,
  };
  const statusFingerprint = digest([
    statusHash,
    ignored,
    identity,
    locked,
    pinned,
    pathStatus,
    pr,
    activity,
    row.unpublished,
    row.upstream,
    row.ahead,
    row.behind,
    risks,
  ]);
  const review =
    pathStatus === 'missing'
      ? 'inspect missing registration'
      : risks.length
        ? 'protected'
        : rule[1];
  return createReport({
    stage: 'worktree-plan',
    identity,
    locked,
    pinned,
    pathStatus,
    ignored,
    risks,
    activity,
    pr,
    observedAt: row.observedAt,
    statusFingerprint,
    dirty: row.dirty,
    unpublished: row.unpublished,
    authorized: false,
    review,
    operation: risks.length
      ? null
      : ['git', 'worktree', 'remove', '--', checkout],
    impact:
      'Removing a checkout can permanently lose local files. Preserve branches, sessions and conversations.',
    cacheReview: 'Separate approval required. No cache removal proposed.',
    size,
    checks: [
      {
        id: 'preview',
        status: 'warning',
        reason:
          'Read-only preview. Refresh before review. Explicit approval required for each target and operation.',
      },
    ],
  });
}
try {
  const report = plan();
  if (!process.argv.includes('--json'))
    console.log(JSON.stringify(report, null, 2));
  printReport(report);
} catch {
  printReport(
    createReport({
      stage: 'worktree-plan',
      checks: [
        {
          id: 'target',
          required: true,
          status: 'blocked',
          reason:
            'Select one current inventory --id. Refresh registrations and check options.',
        },
      ],
    })
  );
}
