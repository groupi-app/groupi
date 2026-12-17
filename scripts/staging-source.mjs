import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

export function stagingSource(commit, { afterWebBuild = false } = {}) {
  if (!/^[a-f0-9]{40}$/.test(commit) || git('rev-parse', 'HEAD') !== commit)
    throw new Error(
      'The staging source revision must match the exact checkout'
    );
  const generatedWebFiles = [
    ':(exclude)packages/web/lib/_generated-changelog.ts',
    ':(exclude)packages/web/styles/_generated-tokens.css',
  ];
  if (
    git(
      'status',
      '--porcelain',
      '--untracked-files=normal',
      '--',
      ...(afterWebBuild ? generatedWebFiles : [])
    )
  )
    throw new Error('Staging source requires a clean checkout');
  return { commit, fingerprint: git('rev-parse', 'HEAD^{tree}') };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const source = stagingSource(process.argv[2]);
    writeFileSync(
      new URL('../convex/staging/source.ts', import.meta.url),
      "import type { StagingSource } from './identity';\n\n" +
        'export const source: StagingSource = {\n' +
        `  commit: '${source.commit}',\n  fingerprint: '${source.fingerprint}',\n};\n`
    );
    console.log(JSON.stringify(source));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
