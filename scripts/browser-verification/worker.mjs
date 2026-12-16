import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { openLifecycle } from './lifecycle.mjs';
import { makeProviders } from './providers.mjs';

process.umask(0o077);

function run(command, args, cwd, env) {
  return execFileSync(command, args, {
    cwd,
    env,
    timeout: 600_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function pushBackend({ run: lease, backend, deployKey }) {
  const checkout = mkdtempSync(join(tmpdir(), 'groupi-disposable-'));
  try {
    const archive = join(checkout, 'source.tar');
    run(
      'git',
      ['archive', '--format=tar', '-o', archive, lease.revision],
      config.repository,
      cleanEnv
    );
    run('tar', ['-xf', archive], checkout, cleanEnv);
    const moduleName = 'convex/disposableVerificationRevision.ts';
    writeFileSync(
      join(checkout, moduleName),
      "import { internalQuery } from './_generated/server';\n" +
        `export const read = internalQuery({ args: {}, handler: () => '${lease.revision}' });\n`,
      { flag: 'wx' }
    );
    run(
      'corepack',
      ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'],
      checkout,
      cleanEnv
    );
    if (['.env', '.env.local'].some(name => existsSync(join(checkout, name)))) {
      throw new Error('Deployment checkout contains a target environment file');
    }
    run(
      'corepack',
      ['pnpm', 'exec', 'convex', 'deploy', '--typecheck', 'disable'],
      checkout,
      {
        ...cleanEnv,
        CONVEX_SELF_HOSTED_URL: backend.origin,
        CONVEX_SELF_HOSTED_ADMIN_KEY: deployKey,
      }
    );
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}

const cleanEnv = { PATH: process.env.PATH, CI: 'true' };
let config;
let lifecycle;
try {
  const [action, input, output] = process.argv.slice(2);
  const configPath = process.env.GROUPI_VERIFICATION_CONFIG;
  if (!isAbsolute(configPath ?? ''))
    throw new Error('Trusted worker config required');
  config = JSON.parse(readFileSync(configPath, 'utf8'));
  if (
    ![config.stateDirectory, config.repository].every(path =>
      isAbsolute(path ?? '')
    )
  ) {
    throw new Error('Absolute repository and state paths required');
  }
  mkdirSync(config.stateDirectory, { recursive: true, mode: 0o700 });
  const canonicalCommit = sha =>
    /^[0-9a-f]{40}$/.test(sha ?? '') &&
    run(
      'git',
      ['rev-parse', '--verify', sha + '^{commit}'],
      config.repository,
      cleanEnv
    )
      .toString()
      .trim() === sha;
  const adapter = makeProviders({
    config,
    tokens: {
      convex: process.env.GROUPI_DISPOSABLE_CONVEX_TOKEN,
      vercel: process.env.GROUPI_DISPOSABLE_VERCEL_TOKEN,
      fixtureSeed: process.env.GROUPI_DISPOSABLE_FIXTURE_SEED,
    },
    // Input is restricted to the trusted worker caller. Never use raw webhook input.
    authorize: async claim =>
      canonicalCommit(claim?.revision) ? claim : undefined,
    pushBackend,
  });
  lifecycle = openLifecycle({
    database: join(config.stateDirectory, 'runs.sqlite'),
    adapter,
    projects: config.projects,
  });
  let result;
  switch (action) {
    case 'admit':
      if (!isAbsolute(input ?? ''))
        throw new Error('Trusted request file required');
      result = await lifecycle.admit(JSON.parse(readFileSync(input, 'utf8')));
      break;
    case 'provision': {
      if (!isAbsolute(output ?? ''))
        throw new Error('Private output path required');
      let privateResult;
      try {
        privateResult = await lifecycle.provision(input);
      } catch (error) {
        result = {
          status:
            error.code === 'ISOLATION_UNVERIFIED'
              ? 'isolation-unverified'
              : 'provision-failed',
        };
        process.exitCode = 1;
        break;
      }
      result = { status: privateResult.status, runId: privateResult.runId };
      if (privateResult.status === 'ready') {
        try {
          writeFileSync(output, JSON.stringify(privateResult), {
            flag: 'wx',
            mode: 0o600,
          });
        } catch {
          await lifecycle.finish(input);
          throw new Error('Private handoff failed');
        }
      }
      break;
    }
    case 'audit':
      result = await lifecycle.audit(input);
      break;
    case 'finish':
      result = await lifecycle.finish(input);
      break;
    case 'sweep':
      result = await lifecycle.sweep();
      break;
    default:
      throw new Error('Unknown operation');
  }
  process.stdout.write(JSON.stringify(result) + '\n');
  if ([result].flat().some(entry => entry.status === 'unconfirmed'))
    process.exitCode = 1;
} catch {
  // Child-process and provider errors can contain keys or response payloads.
  process.stderr.write(
    'Disposable preview operation failed. Check trusted configuration and cleanup state.\n'
  );
  process.exitCode = 1;
} finally {
  lifecycle?.close();
}
