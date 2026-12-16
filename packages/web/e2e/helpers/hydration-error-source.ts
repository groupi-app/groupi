import { readFileSync } from 'node:fs';
import { createRequire, SourceMap } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const chunkRoot = fileURLToPath(
  new URL('../../.next/static/chunks/', import.meta.url)
);
const require = createRequire(import.meta.url);
const reactSourcePattern =
  /(?:^|\/)(react-dom(?:-experimental)?)\/cjs\/react-dom-client\.production\.js$/;
const markers = [
  ['canHydrateInstance', 'host-element'],
  ['canHydrateTextInstance', 'host-text'],
  ['canHydrateHydrationBoundary', 'boundary-marker'],
  ['ssrFormState', 'form-marker'],
  ['JSCompiler_temp && nextHydratableInstance', 'unclaimed-node'],
] as const;
type CallSite = (typeof markers)[number][1];

export function reactHydrationCallSite(
  source: string,
  originalLine: number
): CallSite | undefined {
  const lines = source.split('\n');
  const recent = lines.slice(Math.max(0, originalLine - 45), originalLine + 1);
  const line = recent.at(-1);
  if (
    !line?.includes('throwOnHydrationMismatch(') ||
    line.trimStart().startsWith('function ')
  )
    return undefined;

  for (const context of recent.reverse()) {
    const marker = markers.find(([needle]) => context.includes(needle));
    if (marker) return marker[1];
  }
}

const localReactSources = new Map<string, string>();
const localChunkMaps = new Map<string, SourceMap>();

function getLocalReactSource(variant: string) {
  if (!localReactSources.has(variant)) {
    const path = require.resolve(
      `next/dist/compiled/${variant}/cjs/react-dom-client.production.js`
    );
    localReactSources.set(variant, readFileSync(path, 'utf8'));
  }
  return localReactSources.get(variant);
}

/** Use only candidate-build artifacts. No stack, URL, or source reaches the receipt. */
export function observeHydrationCallSite(
  stack: string | undefined,
  origin: string
) {
  if (!stack) return undefined;
  for (const match of stack.matchAll(
    /(https?:\/\/[^\s()]+\.js):(\d+):(\d+)/g
  )) {
    const [, url, line, column] = match;
    const prefix = origin + '/_next/static/chunks/';
    if (!url.startsWith(prefix)) continue;
    const chunk = url.slice(prefix.length);
    if (
      !/^(?:[\w.-]+\/)*[\w.-]+\.js$/.test(chunk) ||
      chunk.split('/').includes('..')
    )
      continue;

    try {
      if (!localChunkMaps.has(chunk)) {
        localChunkMaps.set(
          chunk,
          new SourceMap(
            JSON.parse(readFileSync(join(chunkRoot, chunk + '.map'), 'utf8'))
          )
        );
      }
      const map = localChunkMaps.get(chunk)!;
      const entry = map.findEntry(Number(line) - 1, Number(column) - 1);
      if (!('originalSource' in entry)) continue;
      const reactSource = entry.originalSource.match(reactSourcePattern);
      if (!reactSource) continue;
      const { sources, sourcesContent } = map.payload;
      const source =
        sourcesContent?.[sources.indexOf(entry.originalSource)] ??
        getLocalReactSource(reactSource[1]);
      const site = source && reactHydrationCallSite(source, entry.originalLine);
      if (site) return site;
    } catch {
      // Missing maps and production bundles that cannot be mapped stay unattributed.
    }
  }
}
