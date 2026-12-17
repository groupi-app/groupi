// Run from a trusted copy with an external toolchain, never via target scripts.
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readState } from './state.mjs';
import { setupPrefix } from './setup-state.mjs';
import { parseArgs } from 'node:util';
import { diagnose } from './doctor.mjs';
import { createReport, printReport } from './report.mjs';

const startedAt = new Date().toISOString();
const checks = [];
let identity = {},
  client,
  setup;
function block(id, reason) {
  checks.push({ id, status: 'blocked', required: true, reason });
}
function kickoff() {
  const { values } = parseArgs({
    options: {
      client: { type: 'string' },
      checkout: { type: 'string' },
      branch: { type: 'string' },
      'common-dir': { type: 'string' },
      json: { type: 'boolean' },
      initialize: { type: 'boolean' },
      review: { type: 'boolean' },
      'trusted-head': { type: 'string' },
    },
  });
  client = values.client;
  if (
    !['codex', 'cursor', 'workmux', 't3', 'git'].includes(client) ||
    !values.checkout ||
    !values.branch ||
    !values['common-dir']
  )
    return block(
      'arguments',
      'Specify --client codex|cursor|workmux|t3|git, --checkout, --branch and --common-dir.'
    );
  const doctor = diagnose(values.checkout);
  identity = doctor.identity;
  if (
    identity.checkout !== values.checkout ||
    identity.branch !== values.branch ||
    identity.commonDir !== values['common-dir']
  )
    return block(
      'identity',
      'Select the intended checkout, branch and repository.'
    );
  if (values.review) {
    if (values.initialize)
      return block('initialization', 'Read-only review cannot initialize.');
    checks.push(
      ...doctor.checks.map(check => ({
        ...check,
        required: check.id === 'git',
      })),
      {
        id: 'initialization',
        status: 'not-applicable',
        reason: 'Read-only review.',
      }
    );
    return;
  }
  if (values.initialize) {
    if (!identity.head || values['trusted-head'] !== identity.head)
      return block(
        'identity',
        'Supply --trusted-head matching the reviewed revision.'
      );
    const result = spawnSync(
      process.execPath,
      [
        join(import.meta.dirname, 'setup.mjs'),
        '--checkout',
        identity.checkout,
        '--branch',
        identity.branch,
        '--common-dir',
        identity.commonDir,
        '--trusted-head',
        identity.head,
        '--json',
      ],
      { cwd: identity.checkout, encoding: 'utf8' }
    );
    if (result.status === null)
      return block(
        'initialization',
        'Setup interrupted. Check active processes and setup evidence before retry.'
      );
    setup = JSON.parse(result.stdout);
    if (setup.exitCode !== result.status)
      return block('initialization', 'Invalid setup result.');
    checks.push(...setup.checks);
    if (result.status !== 0)
      return block(
        'initialization',
        'Setup pending. Resolve the reported checks before retry.'
      );
    const after = diagnose(identity.checkout);
    if (
      !['commonDir', 'checkout', 'branch', 'head'].every(
        key => after.identity[key] === identity[key]
      )
    )
      return block(
        'identity',
        'Target changed during setup. Recheck the task.'
      );
    checks.push(...after.checks);
  } else checks.push(...doctor.checks);
  const prior = readState(setupPrefix(identity.checkout) + '.json');
  if (
    !checks.some(c => c.required && !['ready', 'warning'].includes(c.status)) &&
    prior?.schemaVersion === 1 &&
    prior.stage === 'setup' &&
    prior.exitCode === 0 &&
    Array.isArray(prior.pending) &&
    !prior.pending.length &&
    ['commonDir', 'checkout', 'branch', 'head'].every(
      key => prior.identity?.[key] === identity[key]
    ) &&
    ['dependencies', 'hooks', 'configuration', 'workspace'].every(id =>
      prior.checks.some(c => c.id === id && c.status === 'ready')
    )
  )
    return;

  block(
    'initialization',
    'Setup pending. Review the revision and rerun with --initialize --trusted-head <reviewed SHA>.'
  );
}
try {
  kickoff();
} catch {
  block('kickoff', 'Review kickoff arguments and setup evidence.');
}
printReport(
  createReport({ stage: 'kickoff', client, setup, startedAt, identity, checks })
);
