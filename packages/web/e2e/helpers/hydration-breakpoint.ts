import type { Page } from '@playwright/test';

// React's production 418 formatter marks the mismatch before the generic
// hydration exception unwinds the fiber stack. Match the distinctive call.
const hydrationFormatter =
  /\b418\s*,[^;\n]{0,180}?["']text["']\s*:\s*["']HTML["']/;
const regions = ['shell', 'header', 'main', 'footer', 'unknown'] as const;
type Region = (typeof regions)[number];

export async function observeHydrationRegion(page: Page, origin: string) {
  const session = await page.context().newCDPSession(page);
  let region: Region | undefined;
  let breakpointInstalled = false;

  session.on('Debugger.scriptParsed', event => {
    if (
      breakpointInstalled ||
      !event.url.startsWith(origin + '/_next/static/chunks/') ||
      !event.url.endsWith('.js')
    )
      return;

    void (async () => {
      const { scriptSource } = await session.send('Debugger.getScriptSource', {
        scriptId: event.scriptId,
      });
      const match = hydrationFormatter.exec(scriptSource);
      if (!match || breakpointInstalled) return;
      breakpointInstalled = true;
      const lines = scriptSource.slice(0, match.index).split('\n');
      await session.send('Debugger.setBreakpointByUrl', {
        url: event.url,
        lineNumber: lines.length - 1,
        columnNumber: lines.at(-1)!.length,
      });
    })().catch(() => undefined);
  });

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

  await session.send('Debugger.enable');
  return () => {
    const observed = region;
    region = undefined;
    return observed;
  };
}
