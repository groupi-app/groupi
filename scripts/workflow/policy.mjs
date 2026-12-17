import process from 'node:process';
import { createReport, printReport } from './report.mjs';
const startedAt = new Date().toISOString();
import { readFileSync, readdirSync } from 'node:fs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));

// Forward only known flags to the exact root script they describe.
const reportFlags = ['--json', '--quiet', '--explain'];
const offlineCommands = new Map([
  [
    'doctor',
    [
      'doctor.mjs',
      [
        ...reportFlags,
        '--all',
        '--web',
        '--mobile',
        '--backend',
        '--shared',
        '--pr',
      ],
    ],
  ],
  [
    'changeset:check',
    ['changeset-check.mjs', [...reportFlags, '--final', '--pre-push']],
  ],
  ['runtime:status', ['runtime.mjs status', reportFlags]],
  ['verify:quick', ['verify.mjs quick', ['--json']]],
  ['verify', ['verify.mjs standard', ['--json']]],
  ['verify:pr', ['verify.mjs pr', ['--json', '--inspect', '--kickoff']]],
  ['verify:results', ['verify.mjs results', ['--json']]],
  ['digest:preview', ['notifications.mjs', reportFlags]],
  ['watch:plan', ['watch.mjs plan', ['--json']]],
  ['watch:status', ['watch.mjs status', ['--json']]],
  ['handoff:show', ['handoff.mjs show', ['--json', '--review']]],
  ['worktree:plan', ['plan.mjs', ['--json', '--size']]],
  ['worktree:inventory', ['inventory.mjs', ['--json', '--cached']]],
]);

function offlineOptions([name, ...args], scripts) {
  const entry = offlineCommands.get(name);
  if (!entry || scripts[name] !== 'node scripts/workflow/' + entry[0])
    return false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (entry[1].includes(arg)) continue;
    if (name === 'watch:plan' || name === 'watch:status') {
      const pr = arg === '--pr' ? args[++i] : arg.match(/^--pr=(.+)$/)?.[1];
      if (!/^[1-9]\d*$/.test(pr) || !Number.isSafeInteger(Number(pr)))
        return false;
      continue;
    }
    if (
      name === 'handoff:show' &&
      arg === '--task' &&
      args[i + 1] &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(args[++i])
    )
      continue;
    if (entry[0].startsWith('verify.mjs ')) {
      const [flag, inline] = arg.split(/=(.*)/s);
      const value = inline ?? args[++i];
      if (!value) return false;
      if (flag === '--target' && ['test', 'main', 'develop'].includes(value))
        continue;
      if (flag === '--task' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)) continue;
      if (
        flag === '--suite' &&
        name === 'verify' &&
        ['affected', 'convex', 'web', 'mobile', 'shared', 'all'].includes(value)
      )
        continue;
      if (
        name === 'verify:pr' &&
        flag === '--issue' &&
        /^[1-9]\d{0,8}$/.test(value)
      )
        continue;
      if (
        flag === '--generated-for' &&
        (name === 'verify' || name === 'verify:quick') &&
        /^[a-f0-9]{64}$/.test(value)
      )
        continue;
      return false;
    }
    if (
      name === 'changeset:check' &&
      (arg === '--target' || arg.startsWith('--target='))
    ) {
      const target = arg === '--target' ? args[++i] : arg.slice(9);
      if (['test', 'main', 'develop'].includes(target)) continue;
    }
    if (
      ((name === 'worktree:inventory' && arg === '--selected') ||
        (name === 'worktree:plan' && arg === '--id')) &&
      /^[a-f0-9]{64}$/.test(args[++i])
    )
      continue;
    return false;
  }
  return true;
}

function classify(command, policy) {
  const packages = [
    '.',
    'convex',
    ...readdirSync('packages', { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => 'packages/' + entry.name),
  ];
  const manifests = new Map();
  for (const dir of packages) {
    const path = dir + '/package.json';
    try {
      manifests.set(dir, read(path));
    } catch (error) {
      if (error.code !== 'ENOENT' || dir === '.') throw error;
    }
  }
  function script(dir, name, visited) {
    const scripts = manifests.get(dir)?.scripts;
    const key = dir + ':' + name;
    if (
      typeof scripts?.[name] !== 'string' ||
      !scripts[name] ||
      visited.has(key) ||
      scripts['pre' + name] ||
      scripts['post' + name]
    )
      return 'review';
    return inspect(scripts[name], dir, new Set([...visited, key]));
  }
  function inspect(line, dir, visited) {
    if (/[\\`$;|<>\n\r]/.test(line)) return 'review';
    const decisions = line
      .split('&&')
      .map(part => simple(part.trim(), dir, visited));
    return decisions.find(d => d !== 'allow') ?? 'allow';
  }
  function simple(part, dir, visited) {
    // Literal Git arguments at the shell boundary do not invoke a manager.
    // Keep wrappers, shell expansion and arbitrary Git options under review.
    if (
      !visited.size &&
      (/^git\s+grep\s+(?:[\w./]+|'(?!-)[^']+'|"(?!-)[^"]+")$/.test(part) ||
        /^git\s+commit\s+-m\s+(?:'[^']+'|"[^"]+")$/.test(part))
    )
      return 'allow';
    if (/[()]/.test(part)) return 'review';
    if (policy.validation.includes(part)) return 'allow';
    // Accept quoting of literal word fragments only. No shell evaluation.
    part = part.replace(/'([\w@.:/-]*)'|"([\w@.:/-]*)"/g, (_, a, b) => a ?? b);
    if (/['"]/.test(part)) return 'review';
    const words = part.split(/\s+/);
    const executable = words.shift();
    if (['npm', 'yarn', 'npx'].includes(executable)) return 'prohibited';
    if (['pnpx', 'convex'].includes(executable) && words.includes('deploy'))
      return 'remote';
    if (executable === 'convex' && words[0] === 'dev') return 'remote';
    if (
      ['next', 'turbo', 'expo', 'vite'].includes(executable) &&
      policy.runtime.includes(words[0])
    )
      return 'runtime';
    if (executable === 'turbo') {
      if (
        !['lint', 'type-check', 'test:run', 'test:coverage'].includes(
          words[0]
        ) ||
        words.length > 2
      )
        return 'review';
      const targets = [...manifests].filter(
        ([path, m]) =>
          path !== '.' &&
          m.scripts?.[words[0]] &&
          (!words[1] || words[1] === '--filter=' + m.name)
      );
      const task = read('turbo.json').tasks[words[0]];
      if (!targets.length || !task || task.dependsOn?.length) return 'review';
      return (
        targets
          .map(([path]) => script(path, words[0], visited))
          .find(d => d !== 'allow') ?? 'allow'
      );
    }
    if (executable !== 'pnpm') return 'review';
    if (words[0] === '--filter') {
      words.shift();
      const filter = words.shift();
      dir = [...manifests].find(([, m]) => m.name === filter)?.[0];
      if (!dir) return 'review';
    }
    if (dir === 'convex' && words.join(' ') === '--dir .. generate')
      return script('.', 'generate', visited);
    // pnpm owns the bare doctor command. Only run invokes our script.
    if (words[0] === 'doctor') return 'review';
    if (words[0] === 'run') words.shift();
    if (
      words.length > 1 &&
      dir === '.' &&
      offlineOptions(words, manifests.get(dir).scripts)
    )
      return script(dir, words[0], visited);
    if (words[0] === 'exec')
      return simple(words.slice(1).join(' '), dir, visited);
    if (['publish', 'convex:deploy', 'convex:dev', 'deploy'].includes(words[0]))
      return 'remote';
    if (policy.runtime.includes(words[0]?.split(':')[0])) return 'runtime';
    return words.length === 1 && dir
      ? script(dir, words[0], visited)
      : 'review';
  }
  return inspect(command, '.', new Set());
}

function report(args) {
  const policy = read('.agents/rules/command-policy.json');
  if (args[0] === '--no-generation') {
    args.shift();
    policy.validation = policy.validation.filter(
      command => command !== 'node scripts/convex-codegen.mjs'
    );
  }
  if (policy.schemaVersion !== 1) throw Error('Unsupported policy');
  if (args.length) {
    const decision =
      args.length === 2 && args[0] === '--command'
        ? classify(args[1], policy)
        : 'review';
    return {
      decision,
      reason: policy.decisions[decision],
      checks: [
        {
          id: 'command',
          required: true,
          status: decision === 'allow' ? 'ready' : 'blocked',
          reason: policy.decisions[decision],
        },
      ],
    };
  }
  const docs = readFileSync('.agents/rules/scripts.md', 'utf8');
  const checks = Object.entries(policy.examples).map(([command, expected]) => {
    const actual = classify(command, policy);
    const published = docs.includes(
      '- `' + command + '` → **' + expected + '**'
    );
    return {
      id: command,
      expected,
      actual,
      published,
      status: actual === expected && published ? 'ready' : 'failed',
    };
  });
  for (const path of ['AGENTS.md', 'docs/agents/workflow.md']) {
    const text = readFileSync(path, 'utf8');
    checks.push({
      id: path,
      status:
        text.includes('command-policy.json') &&
        text.includes(
          'Local runtime starts, previews, builds and Convex dev/deploy remain blocked.'
        )
          ? 'ready'
          : 'failed',
    });
  }
  return {
    checks: checks.map(c => ({
      ...c,
      required: true,
      reason:
        c.status === 'ready'
          ? 'Policy matches guidance.'
          : 'Policy and published guidance disagree.',
    })),
    enforcement: 'configured only',
  };
}

const args = process.argv.slice(2);
const json = args[0] === '--json';
if (json) args.shift();
let result;
try {
  result = report(args);
} catch {
  result = {
    decision: 'review',
    reason:
      'Policy or workspace unavailable. Verify the checkout and policy version.',
    checks: [
      {
        id: 'policy',
        status: 'error',
        reason: 'Cannot read policy or workspace.',
      },
    ],
  };
}
printReport(
  createReport({
    stage: 'policy',
    startedAt,
    identity: { checkout: process.cwd() },
    ...result,
  }),
  json ? ['--json'] : []
);
