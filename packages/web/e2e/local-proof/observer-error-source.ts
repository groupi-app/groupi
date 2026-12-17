import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { fileURLToPath } from 'node:url';

const modules = [
  ['EVENT_HEADER', '/components/event-header.tsx'],
  ['EVENT_MEMBERS', '/components/member-list.tsx'],
  ['EVENT_POSTS', '/components/post-feed.tsx'],
  ['EVENT_DATA', '/context/event-data-context.tsx'],
  ['EVENT_ROUTE', '/app/(event)/event/'],
  ['EVENT_SETTINGS', '/features/event-settings/'],
  ['ADDON_RUNTIME', '/features/addons/runtime/'],
  ['GROUP_HISTORY', '/features/group-events/group-event-history-boundary.'],
  ['AUTH_LAYOUT', '/components/auth/AuthenticatedLayout.'],
  ['CONVEX_PROVIDER', '/providers/convex-provider.'],
  ['VISIBILITY_PROVIDER', '/providers/visibility-provider.'],
  ['GLOBAL_USER', '/context/global-user-context.'],
  ['REACT', '/node_modules/react-dom'],
  ['CONVEX_CLIENT', '/node_modules/convex/'],
  ['BETTER_AUTH', '/node_modules/@convex-dev/better-auth/'],
  ['MOTION', '/node_modules/framer-motion/'],
] as const;

/** Resolve an in-memory stack against local build output and emit a fixed identifier. */
export function observerErrorSource(stack: string | undefined) {
  if (!stack) return 'UNRESOLVED';
  let dependency: (typeof modules)[number][0] | undefined;
  for (const match of stack.matchAll(
    /http:\/\/localhost:3000\/_next\/static\/chunks\/([\w.-]+\.js):(\d+):(\d+)/g
  )) {
    const [, chunk, line, column] = match;
    try {
      const path = fileURLToPath(
        new URL('../../.next/static/chunks/' + chunk + '.map', import.meta.url)
      );
      const map = new SourceMap(JSON.parse(readFileSync(path, 'utf8')));
      const entry = map.findEntry(Number(line) - 1, Number(column) - 1);
      if (!('originalSource' in entry)) continue;
      const sourceModule = modules.find(([, source]) =>
        entry.originalSource.includes(source)
      );
      if (!sourceModule) continue;
      if (sourceModule[1].startsWith('/node_modules/')) {
        dependency ??= sourceModule[0];
      } else return sourceModule[0];
    } catch {
      // Map absence or a frame outside a mapped module leaves it unresolved.
    }
  }
  return dependency ?? 'UNRESOLVED';
}
