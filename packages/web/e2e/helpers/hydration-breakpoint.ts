import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import type { Page } from '@playwright/test';

// React's production 418 formatter marks the mismatch before the generic
// hydration exception unwinds the fiber stack. Match the distinctive call.
const hydrationFormatter =
  /\b418\s*,[^;\n]{0,180}?["']text["']\s*:\s*["']HTML["']/;
const regions = ['shell', 'header', 'main', 'footer', 'unknown'] as const;
type Region = (typeof regions)[number];

async function findBreakpoints(directory: string) {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  const locations = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    const file = join(entry.parentPath, entry.name);
    const source = await readFile(file, 'utf8');
    const match = hydrationFormatter.exec(source);
    if (!match) continue;
    const lines = source.slice(0, match.index).split('\n');
    locations.push({
      path: relative(directory, file).split(sep).join('/'),
      lineNumber: lines.length - 1,
      columnNumber: lines.at(-1)!.length,
    });
  }
  return locations;
}

// Scan the isolated build once per worker, without attaching callbacks to browser script parsing.
let productionBreakpoints: ReturnType<typeof findBreakpoints> | undefined;

export async function observeHydrationRegion(page: Page, origin: string) {
  const directory = resolve(import.meta.dirname, '../../.next/static/chunks');
  productionBreakpoints ??= findBreakpoints(directory).catch(() => []);
  const locations = await productionBreakpoints;
  if (!locations.length) return undefined;

  const session = await page
    .context()
    .newCDPSession(page)
    .catch(() => undefined);
  if (!session) return undefined;
  let region: Region | undefined;

  session.on('Debugger.paused', event => {
    void (async () => {
      try {
        const frame = event.callFrames[0];
        if (!frame || !event.hitBreakpoints?.length) return;
        const { result } = await session.send('Debugger.evaluateOnCallFrame', {
          callFrameId: frame.callFrameId,
          expression: `(() => {
            for (let fiber = arguments[0]; fiber; fiber = fiber.return) {
              switch (fiber.type) {
                case 'header': return 'header';
                case 'main': return 'main';
                case 'footer': return 'footer';
                case 'html':
                case 'head':
                case 'body': return 'shell';
              }
            }
            return 'unknown';
          })()`,
          returnByValue: true,
          throwOnSideEffect: true,
        });
        region = regions.find(candidate => candidate === result.value);
      } finally {
        await session.send('Debugger.resume');
      }
    })().catch(() => undefined);
  });

  try {
    await session.send('Debugger.enable');
    for (const { path, lineNumber, columnNumber } of locations) {
      await session.send('Debugger.setBreakpointByUrl', {
        url: new URL('/_next/static/chunks/' + path, origin).href,
        lineNumber,
        columnNumber,
      });
    }
  } catch {
    await session.detach().catch(() => undefined);
    return undefined;
  }
  return () => {
    const observed = region;
    region = undefined;
    return observed;
  };
}
