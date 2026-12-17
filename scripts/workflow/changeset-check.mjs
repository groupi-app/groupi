import { createReport, printReport } from './report.mjs';
import { createHash } from 'node:crypto';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { resolveBase, eventPR, git, shaPattern } from './base.mjs';

const notePath = /^\.changeset\/(?!readme\.md$)[^/.][^/]*\.md$/i;
const exempt =
  /^(docs|scripts|tests?|\.github|\.husky|\.agents|\.codex)\/|\.(md|mdx)$|\.(spec|test)\.[^/]+$|\/(tests?|__tests__|_generated)\//;
function parseNote(text, known) {
  const match = text
    .replaceAll('\r\n', '\n')
    .trim()
    .match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n([\s\S]*)$/);
  if (!match) throw Error('Expected Changesets front matter and summary');
  const releases = new Map();
  for (const row of match[1].split('\n')) {
    if (/^\s*(#|$)/.test(row)) continue;
    const entry = row.match(
      /^(['"]?)([@\w./-]+)\1\s*:\s*(['"]?)(patch|minor|major)\3(?:\s+#.*)?\s*$/
    );
    if (
      !entry ||
      (!entry[1] && entry[2].startsWith('@')) ||
      !known.has(entry[2]) ||
      releases.has(entry[2])
    )
      throw Error(
        'Unknown or duplicate package, invalid bump or unsupported YAML'
      );
    releases.set(entry[2], entry[4]);
  }
  if (!releases.size) throw Error('No releases');
  const summary = match[2].trim();
  if (
    !/\p{L}{3}/u.test(summary) ||
    /^(todo|tbd|fix|update|placeholder|test|changes?)\W*$/i.test(summary)
  )
    throw Error('Describe the user-visible change');
  return { releases: Object.fromEntries(releases), summary };
}
function withoutScripts(content) {
  const manifest = JSON.parse(content);
  delete manifest.scripts;
  return manifest;
}

function compare(cwd, comparison) {
  const { mergeBase, base, head, workingTree } = comparison;
  const revisions = workingTree ? [mergeBase] : [mergeBase, head];
  const paths = (...args) =>
    git(cwd, ...args)
      .split('\0')
      .filter(Boolean);
  const diff = (...flags) =>
    paths('diff', '--name-only', '-z', ...flags, ...revisions, '--');
  const extra = workingTree
    ? paths('ls-files', '--others', '--exclude-standard', '-z')
    : [];
  const changed = new Set([...diff('--no-renames'), ...extra]);
  const read = file => {
    if (!workingTree) return git(cwd, 'show', head + ':' + file);
    const path = join(cwd, file);
    if (realpathSync(path) !== path || !lstatSync(path).isFile())
      throw Error('Expected ordinary file');
    return readFileSync(path, 'utf8');
  };
  const packages = new Map();
  for (const file of paths(
    'ls-tree',
    '-rz',
    '--name-only',
    head,
    '--',
    'convex/package.json',
    'packages'
  )) {
    if (!/^(convex|packages\/[^/]+)\/package.json$/.test(file)) continue;
    packages.set(dirname(file), JSON.parse(read(file)).name);
  }
  const affected = new Set(),
    exemptions = [],
    unknown = [];
  for (const file of changed) {
    if (notePath.test(file)) continue;
    if (
      exempt.test(file) ||
      (file === 'package.json' &&
        isDeepStrictEqual(
          withoutScripts(git(cwd, 'show', mergeBase + ':package.json')),
          withoutScripts(read(file))
        ))
    ) {
      exemptions.push(file);
      continue;
    }
    const pkg = packages.get(file.match(/^(convex|packages\/[^/]+)\//)?.[1]);
    if (pkg) affected.add(pkg);
    else unknown.push(file);
  }
  // Git rename detection does not consider untracked files or copies
  // introduced independently on the destination after the branch diverged.
  const existing = new Set(),
    blobs = new Set();
  for (const rev of new Set([base, mergeBase])) {
    for (const record of paths('ls-tree', '-rz', rev, '--', '.changeset')) {
      const file = record.slice(record.indexOf('\t') + 1);
      if (!notePath.test(file)) continue;
      existing.add(file);
      blobs.add(record.split('\t')[0].split(' ')[2]);
    }
  }
  const notes = [];
  for (const file of [...diff('--find-renames', '--diff-filter=A'), ...extra]) {
    if (!notePath.test(file) || existing.has(file)) continue;
    try {
      const text = read(file);
      const oid = createHash('sha1')
        .update('blob ' + Buffer.byteLength(text) + '\0')
        .update(text)
        .digest('hex');
      if (blobs.has(oid)) continue;
      notes.push({
        file,
        ...parseNote(text, new Set(packages.values())),
      });
    } catch (error) {
      notes.push({ file, error: error.message });
    }
  }
  const missing = [...affected].filter(
    pkg => !notes.some(note => note.releases?.[pkg])
  );
  return {
    ...comparison,
    affected: [...affected],
    mixed: affected.size > 0 && exemptions.length + unknown.length > 0,
    exemptions,
    unknown,
    notes,
    missing,
  };
}

function pushedHeads(input) {
  const heads = [];
  for (const line of input.trim().split('\n')) {
    const [local, head, remote, previous, ...rest] = line.split(/\s+/);
    if (
      !local ||
      !remote ||
      rest.length ||
      !shaPattern.test(head) ||
      !shaPattern.test(previous)
    )
      throw Error('Invalid pre-push input');
    if (!/^0+$/.test(head)) heads.push({ head, remote });
  }
  return heads;
}

function run() {
  const checks = [],
    comparisons = [];
  let identity;
  const add = (
    id,
    status,
    reason,
    nextAction = 'Review the proposed package coverage and summary.'
  ) =>
    checks.push({
      id,
      status,
      required: true,
      reason,
      affectedWork: 'Release notes',
      nextAction,
      evidenceAgeMs: null,
    });
  try {
    const { values } = parseArgs({
      options: {
        target: { type: 'string' },
        final: { type: 'boolean' },
        json: { type: 'boolean' },
        'pre-push': { type: 'boolean' },
        quiet: { type: 'boolean' },
        explain: { type: 'boolean' },
      },
    });
    const cwd = realpathSync(
      git(process.cwd(), 'rev-parse', '--show-toplevel').trim()
    );
    identity = {
      checkout: cwd,
      commonDir: realpathSync(
        git(
          cwd,
          'rev-parse',
          '--path-format=absolute',
          '--git-common-dir'
        ).trim()
      ),
      branch: git(cwd, 'branch', '--show-current').trim() || null,
      head: git(cwd, 'rev-parse', 'HEAD').trim(),
    };
    const pr = eventPR();
    const heads = values['pre-push']
      ? pushedHeads(readFileSync(0, 'utf8'))
      : [{}];
    if (!heads.length) add('push', 'not-applicable', 'Only deleting refs.');
    for (const [index, { head, remote }] of heads.entries()) {
      const id = remote ? 'push-' + index : 'preview';
      try {
        const base = resolveBase({ cwd, ...values, pr, head });
        const result = compare(cwd, base);
        comparisons.push({ ...result, remote });
        const { unknown, missing, notes, affected, mixed } = result;
        add(
          id + '-base',
          pr ? 'ready' : 'warning',
          [
            remote,
            base.target,
            base.base,
            'head',
            base.head,
            'merge base',
            base.mergeBase,
            base.freshness,
            base.promotion ? 'promotion' : '',
          ]
            .filter(Boolean)
            .join(' '),
          'Verify exact PR revisions before final readiness.'
        );
        if (unknown.length)
          add(
            id + '-impact',
            'blocked',
            'Unclassified paths: ' + unknown.join(', '),
            'Classify user impact.'
          );
        for (const n of notes)
          add(
            id + '-' + n.file,
            n.error ? 'failed' : 'ready',
            n.error ?? JSON.stringify(n.releases) + ' ' + n.summary
          );
        if (mixed)
          add(
            id + '-mixed',
            'warning',
            'Mixed change. Verify the exempt portion separately.'
          );
        if (missing.length)
          add(
            id + '-coverage',
            'failed',
            'Missing new changeset for ' + missing.join(', ')
          );
        else if (!affected.length && !unknown.length)
          add(
            id + '-coverage',
            'not-applicable',
            'No product changes detected. Only docs, tests, tooling, generated files or notes.'
          );
      } catch (error) {
        add(
          id,
          'blocked',
          error.message,
          'Confirm revisions, target and complete history.'
        );
      }
    }
  } catch (error) {
    add(
      'inputs',
      'blocked',
      error.message,
      'Check Git checkout and command arguments.'
    );
  }
  return createReport({ stage: 'changeset', identity, checks, comparisons });
}
printReport(run());
