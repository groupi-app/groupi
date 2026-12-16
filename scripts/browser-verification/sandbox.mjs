import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, createReadStream, openSync } from 'node:fs';

const dockerEnv = { PATH: process.env.PATH, HOME: process.env.HOME };

export function sandboxConfig(config) {
  const { image, network } = config.sandbox ?? {};
  if (
    !/^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image ?? '') ||
    !/^groupi-verification-[a-z0-9-]+$/.test(network ?? '')
  )
    throw new Error('Pinned sandbox image and dedicated network required');
  return { image, network };
}

export function runCandidate({ sandbox, archive, script, env, timeout }) {
  const name = 'groupi-candidate-' + randomUUID();
  const args = [
    'run',
    '--rm',
    '--interactive',
    '--name',
    name,
    '--pull=never',
    '--log-driver=none',
    '--network',
    sandbox.network,
    '--user',
    '65534:65534',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true',
    '--read-only',
    '--pids-limit=512',
    '--cpus=2',
    '--memory=8g',
    '--shm-size=512m',
    '--tmpfs',
    '/tmp:rw,exec,nosuid,nodev,size=6g,mode=1777',
    '--entrypoint',
    '/bin/sh',
    ...Object.keys(env).map(key => '--env=' + key),
    sandbox.image,
    '-ceu',
    'umask 077; mkdir /tmp/source /tmp/home; cd /tmp/source; tar -xf -; ' +
      script,
  ];
  const input = openSync(archive, 'r');
  const stop = () => {
    try {
      execFileSync('docker', ['rm', '-f', name], {
        env: dockerEnv,
        stdio: 'ignore',
        timeout: 10_000,
      });
    } catch {}
  };
  try {
    const result = new Promise((resolve, reject) => {
      const child = execFile(
        'docker',
        args,
        { env: { ...dockerEnv, ...env }, timeout, maxBuffer: 32 * 1024 * 1024 },
        (error, stdout) => {
          stop();
          if (error) reject(new Error('Candidate sandbox execution failed'));
          else resolve(stdout);
        }
      );
      child.stdin?.on('error', () => {});
      // Archive input goes only to the container. No host path is mounted.
      const source = createReadStream(archive, { fd: input });
      source.on('error', error => child.stdin?.destroy(error));
      source.pipe(child.stdin);
    });
    return { result, stop };
  } catch (error) {
    closeSync(input);
    throw error;
  }
}
