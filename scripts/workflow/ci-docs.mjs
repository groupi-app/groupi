import process from 'node:process';
import { eventPR, git, resolveBase } from './base.mjs';
import { createReport, printReport } from './report.mjs';

const { BASE: base, GITHUB_SHA: tested } = process.env;
const cwd = process.cwd();
function rehearse() {
  const pr = eventPR();
  if (
    !pr ||
    pr.base.sha !== base ||
    pr.merge_commit_sha !== tested ||
    pr.head.sha === tested ||
    git(cwd, 'rev-parse', 'HEAD').trim() !== tested
  )
    throw Error('Expected PR merge');
  const comparison = resolveBase({ pr });
  const result = (status, reason) => ({
    id: 'documentation-integrity',
    required: true,
    status,
    reason,
  });
  if (comparison.target !== 'test' || comparison.mergeBase !== base)
    return result('not-applicable', 'Only current test branches qualify');
  const diff = revision =>
    git(
      cwd,
      'diff',
      '--raw',
      '--no-abbrev',
      '-z',
      '--no-renames',
      '--ignore-submodules=none',
      base,
      revision,
      '--'
    );
  const changes = diff(tested);
  const entries = changes.split('\0').slice(0, -1);
  const guides = [];
  const fallback = result('not-applicable', 'Outside reviewed prose changes');
  if (!entries.length || changes !== diff(comparison.head)) return fallback;
  for (let i = 0; i < entries.length; i += 2) {
    const path = entries[i + 1];
    if (
      !/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M$/.test(entries[i]) ||
      !/^docs\/group-(event-applications|persistent-forms|persistent-lists|polls)\.md$/.test(
        path
      )
    )
      return fallback;
    guides.push(path);
  }
  for (const path of guides) {
    const text = git(cwd, 'cat-file', 'blob', tested + ':' + path);
    if (
      !/^# \S/.test(text) ||
      !text.endsWith('\n') ||
      /[^\P{Cc}\n]|\uFFFD|^ {4}|^={7}|^>{7}|^---$|<|\[|`{3}|~{3}/mu.test(text)
    )
      return result('failed', 'Invalid or unsupported prose in ' + path);
  }
  return result('ready', 'Reviewed prose only');
}
let check;
try {
  check = rehearse();
} catch {
  check = {
    id: 'documentation-integrity',
    required: true,
    status: 'blocked',
    reason: 'Cannot verify PR comparison or content',
  };
}
printReport(
  createReport({
    stage: 'ci-docs-rehearsal',
    base,
    tested,
    candidate: check.status === 'ready',
    fullVerificationRequired: true,
    checks: [check],
  })
);
