import { text } from 'node:stream/consumers';
import { Buffer } from 'node:buffer';
import process from 'node:process';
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

function versionOnly(before, after) {
  const { version: old, ...a } = JSON.parse(before);
  const { version: next, ...b } = JSON.parse(after);
  if (
    !isDeepStrictEqual(a, b) ||
    ![old, next].every(v => /^\d+\.\d+\.\d+$/.test(v))
  )
    return false;
  const previous = old.split('.').map(Number);
  const delta = next.split('.').map((value, i) => Number(value) - previous[i]);
  return delta.find(n => n !== 0) > 0;
}

const mobile = 'packages/mobile/';
const prefixes = new Map([
  [mobile + 'app.config.ts', ["version: '", "',"]],
  [mobile + 'android/app/build.gradle', ['versionName "', '"']],
  [
    mobile + 'ios/Groupi.xcodeproj/project.pbxproj',
    ['MARKETING_VERSION = ', ';'],
  ],
  [mobile + 'ios/Groupi/Info.plist', ['<string>', '</string>']],
]);
const generatedWeb = 'packages/web/lib/_generated-changelog.ts';
const stamp = /^ \* Generated: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/m;

// Reconstruct only a single Changesets insertion. Never execute candidate code.
function webMirror(before, after, previous, markdown, version, notes) {
  const heading = '# @groupi/web\n\n';
  const tail = previous.slice(heading.length);
  if (
    !previous.startsWith(heading) ||
    !tail ||
    !markdown.startsWith(heading + '## ' + version + '\n') ||
    !markdown.endsWith(tail)
  )
    return false;
  const changes = [];
  // The web generator flattens each nonblank continuation into its own
  // item. Keep note boundaries separately for release coverage.
  const summaries = [];
  let current;
  const sections = new Map([
    ['### Major Changes', 'changed'],
    ['### Minor Changes', 'added'],
    ['### Patch Changes', 'fixed'],
  ]);
  for (const line of markdown
    .slice(heading.length + version.length + 4, -tail.length)
    .split('\n')) {
    if (!line.trim()) continue;
    if (sections.has(line)) {
      changes.push({ type: sections.get(line), items: [] });
      current = undefined;
      continue;
    }
    if (!changes.length) return false;
    const bullet = line.match(/^[-*] (.+)/);
    if (bullet) {
      current = [];
      summaries.push(current);
    } else if (!current || !line.startsWith('  ')) return false;
    const item = bullet ? bullet[1].replace(/^[0-9a-f]{7}: /, '') : line.trim();
    current.push(item.trim());
    changes.at(-1).items.push(item);
  }
  for (const note of notes) {
    const lines = note.summary
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    const index = summaries.findIndex(items => isDeepStrictEqual(items, lines));
    if (index < 0) return false;
    summaries.splice(index, 1);
  }
  const marker = 'export const changelog: ChangelogEntry[] = [\n';
  if (!stamp.test(before) || !stamp.test(after) || !before.includes(marker))
    return false;
  const insertion = JSON.stringify(
    [{ version, date: '', changes }],
    null,
    2
  ).slice(2, -2);
  const expected = before
    .replace(stamp, '')
    .replace(marker, () => marker + insertion + ',\n');
  return expected === after.replace(stamp, '');
}

function releaseMirror(file, before, after, old, next) {
  if (file === generatedWeb) {
    return (
      stamp.test(before) &&
      stamp.test(after) &&
      before.replace(stamp, '') === after.replace(stamp, '')
    );
  }
  if (!prefixes.has(file)) return false;
  const [prefix, suffix] = prefixes.get(file);
  const lines = before.split('\n');
  return (
    lines
      .map((line, i) => {
        if (line.trim() !== prefix + old + suffix) return line;
        if (
          file.endsWith('.plist') &&
          lines[i - 1]?.trim() !== '<key>CFBundleShortVersionString</key>'
        )
          return line;
        return line.replace(old, next);
      })
      .join('\n') === after
  );
}

function compare(cwd, comparison, localReview, pr, enforce) {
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
  const realpathChecked = file => {
    const path = join(cwd, file);
    if (realpathSync(path) !== path || !lstatSync(path).isFile())
      throw Error('Expected ordinary file');
    return path;
  };
  const read = file => {
    if (!workingTree) return git(cwd, 'show', head + ':' + file);
    return readFileSync(realpathChecked(file), 'utf8');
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
  const material = Object.create(null);
  const prior = new Map(
    localReview
      ? paths('ls-tree', '-rz', mergeBase, '--', 'convex', 'packages').map(
          row => [row.slice(row.indexOf('\t') + 1), row.split('\t')[0]]
        )
      : []
  );
  const consumed = [];
  if (
    pr?.user?.type === 'Bot' &&
    pr.user.login === 'github-actions[bot]' &&
    pr.base.ref === 'main' &&
    pr.head.ref === 'changeset-release/main' &&
    pr.head.repo.full_name === pr.base.repo.full_name
  ) {
    for (const file of diff('--no-renames', '--diff-filter=D').filter(f =>
      notePath.test(f)
    )) {
      const text = git(cwd, 'show', mergeBase + ':' + file);
      // Changesets can consume empty metadata alongside actual releases.
      const note = /^---\r?\n---\s*$/.test(text)
        ? { releases: {} }
        : parseNote(text, new Set(packages.values()));
      consumed.push({ file, ...note });
    }
  }
  if (consumed.length && !consumed.some(n => Object.keys(n.releases).length))
    throw Error('No release notes');
  const versioned = new Set();
  const webNotes = consumed.filter(n => n.releases['@groupi/web']);
  const webManifest = 'packages/web/package.json';
  const webLog = 'packages/web/CHANGELOG.md';
  const original = file => git(cwd, 'show', mergeBase + ':' + file);
  const ordinary = file =>
    [head, mergeBase].every(rev =>
      /^100644 blob /.test(git(cwd, 'ls-tree', rev, '--', file))
    );
  const webRelease =
    webNotes.length &&
    changed.has(webManifest) &&
    changed.has(webLog) &&
    packages.get('packages/web') === '@groupi/web' &&
    versionOnly(original(webManifest), read(webManifest));
  const mobileManifest = 'packages/mobile/package.json';
  let mirroredVersions;
  if (
    changed.has(mobileManifest) &&
    consumed.some(n => n.releases['@groupi/mobile']) &&
    packages.get('packages/mobile') === '@groupi/mobile'
  ) {
    const before = git(cwd, 'show', mergeBase + ':' + mobileManifest);
    const after = read(mobileManifest);
    if (versionOnly(before, after))
      mirroredVersions = [
        JSON.parse(before).version,
        JSON.parse(after).version,
      ];
  }
  for (const file of changed) {
    if (notePath.test(file)) {
      if (enforce && !consumed.some(n => n.file === file)) {
        if (!/^100(644|755) blob /.test(git(cwd, 'ls-tree', head, '--', file)))
          throw Error('Unexpected release note deletion or file type: ' + file);
        if (git(cwd, 'ls-tree', mergeBase, '--', file))
          parseNote(read(file), new Set(packages.values()));
      }
      continue;
    }
    if (
      exempt.test(file) ||
      /^packages\/web\/e2e\/fixtures\/[^/]+\.fixture\.ts$/.test(file) ||
      (file === generatedWeb &&
        webRelease &&
        ordinary(file) &&
        ordinary(webLog) &&
        webMirror(
          original(file),
          read(file),
          original(webLog),
          read(webLog),
          JSON.parse(read(webManifest)).version,
          webNotes
        )) ||
      (mirroredVersions &&
        (prefixes.has(file) || (!webNotes.length && file === generatedWeb)) &&
        ordinary(file) &&
        releaseMirror(
          file,
          git(cwd, 'show', mergeBase + ':' + file),
          read(file),
          ...mirroredVersions
        )) ||
      file === 't3.json' ||
      file === '.cursor/worktrees.json' ||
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
    if (
      pkg &&
      file.endsWith('/package.json') &&
      packages.get(dirname(file)) === pkg &&
      consumed.some(note => Object.hasOwn(note.releases, pkg)) &&
      versionOnly(git(cwd, 'show', mergeBase + ':' + file), read(file))
    ) {
      versioned.add(pkg);
      exemptions.push(file);
      continue;
    }
    if (pkg) {
      affected.add(pkg);
      if (localReview) {
        const stat = lstatSync(join(cwd, file), { throwIfNoEntry: false });
        const digest = stat
          ? createHash('sha256')
              .update(readFileSync(realpathChecked(file)))
              .digest('hex')
          : null;
        (material[pkg] ??= []).push([
          file,
          prior.get(file),
          stat?.mode,
          digest,
        ]);
      }
    } else unknown.push(file);
  }
  if (
    enforce &&
    consumed.some(note =>
      Object.keys(note.releases).some(pkg => !versioned.has(pkg))
    )
  )
    throw Error('Consumed release note has no matching version bump');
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
    linked:
      changed.has('.changeset/config.json') ||
      paths('ls-tree', '--name-only', head, '--', '.changeset/config.json')
        .length
        ? (JSON.parse(read('.changeset/config.json')).linked ?? [])
        : [],
    material: localReview
      ? Object.fromEntries(
          Object.entries(material).map(([pkg, items]) => [
            pkg,
            createHash('sha256')
              .update(JSON.stringify(items.sort()))
              .digest('hex'),
          ])
        )
      : undefined,
    affected: [...affected],
    mixed: affected.size > 0 && exemptions.length + unknown.length > 0,
    exemptions,
    consumed,
    exemptionReason: consumed.length
      ? 'Release automation consumed existing notes. Only matching version changes are exempt.'
      : exemptions.length
        ? 'Docs, tests, tooling or generated output with no independent product impact expected.'
        : null,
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
    if (!/^0+$/.test(head)) heads.push({ head, remote, previous });
  }
  return heads;
}

// CI supplies only the repository-controlled grant to the trusted base checker.
function exceptionReason(pr) {
  if (!pr)
    return (
      process.env.SKIP_CHANGESET === '1' && process.env.CHANGESET_REASON?.trim()
    );
  if (!pr.labels?.some(label => label.name === 'skip-changeset')) return;
  const grant = JSON.parse(process.env.GROUPI_CHANGESET_EXEMPTION || 'null');
  if (
    grant?.pr === pr.number &&
    grant.target === pr.base.ref &&
    grant.head === pr.head.sha &&
    typeof grant.reason === 'string'
  )
    return grant.reason.trim();
}

async function run() {
  const checks = [],
    comparisons = [];
  let identity, batch, remind;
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
        proposals: { type: 'string' },
        approvals: { type: 'boolean' },
        remind: { type: 'boolean' },
        'record-confirmation': { type: 'string' },
        final: { type: 'boolean' },
        enforce: { type: 'boolean' },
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
    if (
      [
        values.final,
        values['pre-push'],
        values.remind,
        values.approvals,
        values.proposals !== undefined,
      ].filter(Boolean).length > 1
    )
      throw Error('Incompatible comparison modes');
    if (values.enforce && !values.final && !values['pre-push'])
      throw Error('Expected push or final mode');
    const pr = eventPR();
    const exemption = values.enforce && exceptionReason(pr);

    if (pr && values['pre-push']) throw Error('Cannot mix PR and push input');
    if (values['record-confirmation'] !== undefined && !values.proposals)
      throw Error('Specify proposals for confirmation');
    if (
      (values.proposals || values.remind) &&
      (pr || values['pre-push'] || values.final || process.env.CI)
    )
      throw Error('Review is local only');
    const heads = values['pre-push']
      ? pushedHeads(await text(process.stdin))
      : [{}];
    if (!heads.length) add('push', 'not-applicable', 'Only deleting refs.');
    for (const [index, { head, remote, previous }] of heads.entries()) {
      const id = remote ? 'push-' + index : 'preview';
      try {
        const destination = remote?.match(
          /^refs\/heads\/(main|test|develop)$/
        )?.[1];
        const base = resolveBase({
          cwd,
          ...values,
          target: destination ?? values.target,
          pr,
          head,
        });
        if (destination && previous !== base.base)
          throw Error('Direct push destination does not match the local base');
        const result = compare(
          cwd,
          base,
          values.proposals || values.remind || values.approvals,
          pr,
          values.enforce
        );
        if (values.approvals) {
          if (pr || !base.workingTree)
            throw Error('Inspect approvals in a local checkout');
          const { approval } = await import('./changeset-review.mjs');
          result.approval = approval(identity, result);
        }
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
            exemption ? 'not-applicable' : 'failed',
            'Missing new changeset for ' +
              missing.join(', ') +
              (exemption ? ' — Explicit exception: ' + exemption : '')
          );
        else if (!affected.length && !unknown.length)
          add(
            id + '-coverage',
            'not-applicable',
            result.exemptionReason ??
              'No product changes detected. Only docs, tests, tooling, generated files or notes.'
          );
        if (values.remind) {
          const { reminder } = await import('./changeset-review.mjs');
          remind = reminder(identity, result);
        }
        if (values.proposals) {
          try {
            const { review } = await import('./changeset-review.mjs');
            batch = review(identity, result, values);
            add(
              'review',
              'warning',
              JSON.stringify(batch) + ' — Confirm before creating any notes.'
            );
          } catch (error) {
            add('review', 'blocked', error.message);
          }
        }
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
  return createReport({
    stage: 'changeset',
    identity,
    checks,
    comparisons,
    batch,
    remind,
  });
}
printReport(await run());
