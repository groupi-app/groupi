import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createReport, printReport } from './report.mjs';

function execute(bin, args, cwd) {
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (
      key.startsWith('GIT_') &&
      !['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'].includes(key)
    )
      delete env[key];
  return execFileSync(bin, args, {
    env,
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: bin === process.execPath ? 120000 : 5000,
    maxBuffer: 8388608,
  }).trimEnd();
}
function inventory(o) {
  const report = JSON.parse(
    execute(
      process.execPath,
      [
        join(import.meta.dirname, 'inventory.mjs'),
        '--json',
        ...(o.refresh ? [] : ['--cached']),
        ...(o.selected ? ['--selected', o.selected] : []),
      ],
      o.cwd
    )
  );
  if (
    report.exitCode !== 0 ||
    !['projects', 'worktrees', 'inventory'].includes(o.mode)
  )
    throw Error();
  const score = r => 2 * Number(r.flags.includes('Active')) + Number(r.pinned);
  report.worktrees = report.worktrees
    .filter(r => o.mode !== 'projects' || r.primary)
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        (b.lastActivityAt ?? b.commitAt ?? '').localeCompare(
          a.lastActivityAt ?? a.commitAt ?? ''
        )
    );
  if (!report.worktrees.some(r => r.id === report.selectedId))
    report.selectedId = null;
  return report;
}
function main() {
  const string = { type: 'string' },
    boolean = { type: 'boolean' };
  const { positionals, values: o } = parseArgs({
    allowPositionals: true,
    options: {
      cwd: string,
      json: boolean,
      mode: { type: 'string', default: 'worktrees' },
      selected: string,
      refresh: boolean,
      client: string,
      id: string,
      session: string,
      window: string,
      layout: string,
      create: boolean,
    },
  });
  if (!o.cwd || positionals.length !== 1) throw Error();
  if (positionals[0] === 'list') return inventory(o);
  if (positionals[0] === 'open') return open(o);
  throw Error();
}
function git(cwd, ...args) {
  return execute(
    'git',
    ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
    cwd
  );
}
function rex(...args) {
  return execute('rex', ['--autostart=false', ...args]);
}
function read(...args) {
  return JSON.parse(rex(...args));
}
function id(value, type) {
  if (
    typeof value !== 'string' ||
    !value.startsWith(type + ':') ||
    !/^[a-z]+:[a-zA-Z0-9-]+$/.test(value)
  )
    throw Error();
  return value;
}
function matches(identity, host) {
  const choices = [];
  for (const s of read('ls', '--json').sessions) {
    const session = id(s.session_id, 'session');
    const view = read('api', 'call', '-s', session, 'session.view', '{}');
    for (const win of view.windows) {
      const window = id(win.window_id, 'window');
      const labels = [];
      for (const layer of win.layers) {
        if (layer.kind === 'floating') continue;
        for (const b of layer.blocks) {
          if (
            b.host_id !== host ||
            b.creator_name !== 'com.superlogical.terminal' ||
            b.block_id === process.env.REX_BLOCK
          )
            continue;
          const p = read(
            'block',
            'call',
            '-s',
            session,
            '-b',
            id(b.block_id, 'block'),
            'process'
          );
          // Retained exits have no cwd. A live shell can also report its last exit.
          if (
            p.foreground == null &&
            p.child == null &&
            Number.isInteger(p.last_exit?.exit_code)
          )
            continue;
          const cwd = p.foreground?.cwd ?? p.child?.cwd;
          if (!cwd) throw Error();
          if (!cwd.startsWith('/')) throw Error();
          const root = realpathSync(cwd);
          if (
            root !== identity.checkout &&
            !root.startsWith(identity.checkout + '/')
          )
            continue;
          if (
            realpathSync(git(root, 'rev-parse', '--show-toplevel')) ===
            identity.checkout
          )
            labels.push(b.label);
        }
      }
      if (labels.length) choices.push({ session, window, labels });
    }
  }
  return choices;
}
const layouts = {
  development: ['Codex', 'Checks', 'Logs'],
  review: ['Reviewer', 'Git diff', 'Checks'],
  mobile: ['Codex', 'Mobile tests', 'Metro logs'],
  backend: ['Codex', 'Convex tests', 'Backend logs'],
  debugging: ['Codex', 'Diagnostics', 'Logs'],
  release: ['Codex', 'CI status', 'Release checks'],
};
function create(r, name, session) {
  const pane = label => ({
    block: {
      label,
      flavor: 'com.superlogical.terminal.shell',
      options: { cwd: r.checkout },
    },
  });
  const [left, top, bottom] = layouts[name].map(pane);
  const spec = {
    window_label:
      name === 'development'
        ? 'Workspace'
        : name === 'review'
          ? 'Code Review'
          : 'Groupi ' + name,
    layout: {
      split: {
        direction: 'horizontal',
        ratio: 0.6,
        before: left,
        after: {
          split: {
            direction: 'vertical',
            ratio: 0.55,
            before: top,
            after: bottom,
          },
        },
      },
    },
  };
  const idempotency_key = 'picker-' + r.id + '-' + name;
  if (session) {
    const created = read(
      'api',
      'call',
      '-s',
      session,
      'session.new_window',
      JSON.stringify({ ...spec, idempotency_key, session_id: session })
    );
    return { session, window: id(created.window_id, 'window') };
  }
  const created = read(
    'api',
    'call',
    'session.create',
    JSON.stringify({
      label: 'Groupi ' + r.id.slice(0, 8),
      idempotency_key,
      initial_windows: [spec],
    })
  );
  return {
    session: id(created.session_id, 'session'),
    window: id(created.initial_windows[0].window_id, 'window'),
  };
}
export function resolveSession({ cwd, client, session }) {
  if (!cwd || !session) throw Error();
  return open({
    cwd,
    client,
    session,
    mode: 'worktrees',
    refresh: true,
    resolveOnly: true,
  });
}
function open(o) {
  if (o.layout && !Object.hasOwn(layouts, o.layout)) throw Error();
  const report = inventory(o);
  const r = report.worktrees.find(
    row =>
      (o.resolveOnly || row.id === o.id) &&
      row.checkout === report.identity.checkout
  );
  if (
    !r ||
    !Array.isArray(r.tasks) ||
    r.pathStatus !== 'present' ||
    r.tasks.length > 1
  )
    throw Error();
  const { checkout, head, commonDir, target } = r;
  function verifyCheckout() {
    const branch = git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD');
    if (
      realpathSync(checkout) !== checkout ||
      git(checkout, 'rev-parse', '--show-toplevel') !== checkout
    )
      throw Error();
    if (
      git(checkout, 'rev-parse', 'HEAD') !== head ||
      realpathSync(
        git(checkout, 'rev-parse', '--path-format=absolute', '--git-common-dir')
      ) !== commonDir
    )
      throw Error();
    return branch === 'HEAD' ? null : branch;
  }
  const branch = verifyCheckout();
  if (r.tasks.length && r.branch !== branch) throw Error();
  const identity = {
    ...report.identity,
    head,
    branch,
    target,
  };
  function result(reason, metadata = {}, status = 'blocked') {
    return createReport({
      stage: 'rex-picker',
      taskId: r.tasks[0]?.taskId,
      identity,
      ...metadata,
      checks: [{ id: 'session', required: true, status, reason }],
    });
  }
  const client = id(o.client, 'client');
  const server = read('whoami', '--json');
  if (!server.host_id || server.principal.transport !== 'unix') throw Error();
  let clients;
  function connected() {
    clients = read('client', 'ls', '--json').clients;
    return clients.some(
      c =>
        c.client_id === client &&
        c.info?.kind === 'app' &&
        c.principal?.transport === 'unix' &&
        c.connection_state === 'connected'
    );
  }
  if (!connected() && !connected())
    return result('Reconnect the intended client and reopen the picker.');
  const choices = matches(identity, server.host_id);
  const candidates = choices.filter(
    c =>
      (!o.session || c.session === o.session) &&
      (!o.window || c.window === o.window)
  );

  if ((o.session || o.window) && !candidates.length)
    return result('Session changed. Refresh the picker.');
  if (o.resolveOnly) {
    if (
      verifyCheckout() !== branch ||
      !clients.some(
        c => c.client_id === client && c.session_ids?.includes(o.session)
      )
    )
      throw Error();
    return result(
      'Verified local session.',
      { session: o.session, issue: r.tasks[0]?.issue ?? null, pr: r.prStatus },
      'ready'
    );
  }
  const selected = candidates.filter(
    c => !o.layout || layouts[o.layout].every(label => c.labels.includes(label))
  );
  const sessions = new Set(candidates.map(c => c.session));
  if (sessions.size > 1 || selected.length > 1)
    return result('Choose a verified session and window.', {
      choices: candidates,
    });
  const existing = candidates[0]?.session;
  if (
    existing &&
    clients.some(
      c =>
        c.client_id !== client &&
        c.info?.kind === 'app' &&
        c.session_ids?.includes(existing)
    )
  ) {
    connected();
    return result(
      'Use the Rex app with the existing attachment and reopen the picker.'
    );
  }
  // The live session scan can outlast a checkout or branch change.
  if (verifyCheckout() !== branch) throw Error();
  let destination = selected[0];
  if (!destination) {
    if (!o.create)
      return result('Offer a separate idle layout.', { canCreate: true });
    try {
      destination = create(
        r,
        o.layout ?? 'development',
        candidates[0]?.session
      );
    } catch {
      return result('Creation uncertain. Inspect Rex before retrying.');
    }
  }
  const { session, window } = destination;
  try {
    rex(
      '-C',
      client,
      'do',
      'session.select',
      'session_id=' + session,
      'window_id=' + window
    );
  } catch {
    connected();
    return result(
      'Inspect the existing attachment in Rex and reopen the picker.',
      { session, window }
    );
  }
  return result('Selected workspace', { session, window }, 'ready');
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  try {
    printReport(main());
  } catch {
    printReport(
      createReport({
        stage: 'rex-picker',
        checks: [
          {
            id: 'picker',
            required: true,
            status: 'blocked',
            reason: 'Verify options and checkout. Refresh the picker.',
          },
        ],
      })
    );
  }
