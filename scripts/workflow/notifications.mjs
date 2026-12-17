import process from 'node:process';
import { text } from 'node:stream/consumers';
import { createReport, printReport } from './report.mjs';

import { shaPattern } from './base.mjs';
import { parseArgs } from 'node:util';

function requireValid(ok) {
  if (!ok) throw Error();
}
function validateEvent(e, head) {
  requireValid(
    e.head === head &&
      ['review', 'comment', 'check', 'conflict', 'queue'].includes(e.kind) &&
      [
        'failed',
        'passed',
        'pending',
        'requested',
        'approved',
        'removed',
        'received',
      ].includes(e.status)
  );
  for (const v of [e.id, e.check ?? e.kind, e.cause ?? e.kind]) {
    requireValid(
      typeof v === 'string' &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(v) &&
        !/gh[pousr]_|github_pat_|bearer|password|secret|token|xox[baprs]-|sk-|[a-z0-9]{40}/i.test(
          v
        )
    );
  }
  requireValid(
    [undefined, 'pending', 'delivered', 'failed', 'unknown'].includes(e.outcome)
  );
  requireValid(
    [
      undefined,
      'production-failure',
      'destructive',
      'ready',
      'acceptance',
      'completion',
      'housekeeping',
    ].includes(e.signal)
  );
}

function classify(e) {
  if (
    e.status === 'failed' &&
    ['production-failure', 'destructive'].includes(e.signal)
  )
    return 'critical';
  if (['failed', 'requested', 'removed'].includes(e.status)) return 'blocker';
  if (['ready', 'acceptance'].includes(e.signal)) return 'readiness';
  if (['passed', 'approved'].includes(e.status)) return 'activity';
  return 'silent';
}

function group(e, level, change) {
  if (change === 'recovery' || e.signal === 'completion') return 'completion';
  if (e.signal === 'housekeeping') return 'housekeeping';
  if (e.signal === 'acceptance') return 'acceptance';
  if (
    level === 'readiness' ||
    (e.kind === 'review' && e.status === 'requested')
  )
    return 'review';
  if (['critical', 'blocker'].includes(level)) return 'intervention';
  return null;
}

function preview(input) {
  for (const v of [input.focus, input.allowCriticalOvernight, input.mobile])
    requireValid(v === undefined || typeof v === 'boolean');
  if (input.at !== undefined)
    requireValid(new Date(input.at).toISOString() === input.at);
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  });
  const { hour, minute, weekday } = Object.fromEntries(
    clock
      .formatToParts(new Date(input.at ?? Date.now()))
      .map(({ type, value }) => [type, value])
  );
  const quiet = Number(hour) >= 22 || Number(hour) < 8;
  function route(level, change, outcome) {
    if (outcome === 'delivered') return 'silent';
    if (outcome === 'unknown') return 'hold';
    if (change === 'duplicate') return 'silent';
    if (change === 'recovery') level = 'readiness';
    if (level === 'silent') return 'silent';
    if (level === 'activity') return 'feed';
    if (
      input.focus ||
      (quiet &&
        !(level === 'critical' && input.allowCriticalOvernight === true))
    )
      return 'queued';
    return level === 'readiness' ? 'notice' : 'immediate';
  }
  const decisions = [];
  const seen = new Set();
  const incidents = new Map();
  const current = new Map();
  const reports = input.reports ?? [input];
  requireValid(Array.isArray(reports));
  for (const { watch, schemaVersion, stage } of reports) {
    requireValid(schemaVersion === 1 && stage === 'watch');
    const { repository, pr, head } = watch;
    requireValid(
      repository === 'groupi-app/groupi' &&
        Number.isSafeInteger(pr) &&
        pr > 0 &&
        typeof head === 'string' &&
        shaPattern.test(head) &&
        ['open', 'merged', 'closed'].includes(watch.state) &&
        Array.isArray(watch.events)
    );
    current.set(pr, watch.state === 'open' ? head : null);
    for (const e of watch.events) {
      validateEvent(e, head);
      const identity = {
        repository,
        pr,
        head,
        check: e.check ?? e.kind,
        cause: e.cause ?? e.kind,
      };
      const key = JSON.stringify(identity);
      const replay = JSON.stringify([key, e.id, e.status, e.signal, e.outcome]);
      if (seen.has(replay)) continue;
      seen.add(replay);
      const prior = incidents.get(key);
      const level = classify(e);
      const resolved = ['passed', 'approved'].includes(e.status);
      const change =
        prior?.status === e.status && prior.signal === e.signal
          ? 'duplicate'
          : resolved && prior?.reported
            ? 'recovery'
            : prior
              ? 'update'
              : 'new';
      const outcome =
        e.outcome ?? (change === 'duplicate' ? prior.outcome : 'pending');
      const decision = {
        group: group(e, level, change),
        outcome,
        ...identity,
        signal: e.signal,
        level,
        status: e.status,
        change,
        route: route(level, change, outcome),
      };
      decisions.push(decision);
      incidents.set(key, {
        ...decision,
        group: change === 'duplicate' ? prior.group : decision.group,
        reported: !resolved && (prior?.reported || outcome === 'delivered'),
      });
    }
  }
  const groups = {};
  if (
    !input.focus &&
    hour === '09' &&
    minute === '00' &&
    !['Sun', 'Sat'].includes(weekday)
  ) {
    for (const {
      group,
      check,
      cause,
      pr,
      repository,
      head,
      outcome,
    } of incidents.values()) {
      if (
        !group ||
        current.get(pr) !== head ||
        ['unknown', 'delivered'].includes(outcome)
      )
        continue;
      (groups[group] ??= []).push({
        repository,
        pr,
        head,
        check,
        cause,
        outcome,
      });
    }
  }
  const digest = Object.keys(groups).length ? groups : null;
  const checks = decisions.map(d => ({
    id: '#' + d.pr + ' ' + d.check,
    status: ['failed', 'unknown'].includes(d.outcome) ? 'warning' : 'ready',
    reason: [d.cause, d.change, d.level, d.route, d.outcome].join(' '),
  }));
  checks.push({
    id: 'digest',
    status: 'ready',
    reason: digest ? JSON.stringify(digest) : 'Suppressed',
  });
  return createReport({
    stage: 'digest',
    channel: 'local',
    mobile: input.mobile === true ? 'simulated' : 'unavailable',
    decisions,
    digest,
    checks,
  });
}
try {
  parseArgs({
    options: {
      json: { type: 'boolean' },
      quiet: { type: 'boolean' },
      explain: { type: 'boolean' },
    },
  });
  const raw = process.stdin.isTTY ? '' : await text(process.stdin);
  printReport(preview(JSON.parse(raw)));
} catch {
  printReport(
    createReport({
      stage: 'digest',
      checks: [
        {
          id: 'input',
          status: 'blocked',
          required: true,
          reason: 'Provide a valid watch report.',
        },
      ],
    })
  );
}
