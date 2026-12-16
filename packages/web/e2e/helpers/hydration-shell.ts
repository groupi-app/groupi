import type { Page } from '@playwright/test';

const masks = [
  'preserved',
  'header',
  'main',
  'footer',
  'mixed',
  'replaced',
  'unobserved',
] as const;
type Mask = (typeof masks)[number];

/** Record identities of the static app landmarks as the parser creates them. */
export async function observeHydrationShell(page: Page, origin: string) {
  let firstMask: Mask | undefined;
  try {
    await page.exposeBinding(
      '__groupiObserveHydrationShell',
      ({ frame }, value: unknown) => {
        if (frame !== page.mainFrame() || !frame.url().startsWith(origin + '/'))
          return;
        firstMask ??= masks.find(mask => mask === value);
      }
    );
    await page.addInitScript(expectedOrigin => {
      if (window.top !== window || location.origin !== expectedOrigin) return;
      const report = (
        window as Window & {
          __groupiObserveHydrationShell?: (mask: string) => Promise<void>;
        }
      ).__groupiObserveHydrationShell;
      const landmarks = ['header', 'main', 'footer'];
      let snapshot: Element[] | undefined;
      const observer = new MutationObserver(() => {
        const shell = document.querySelector(
          'body > div.flex.flex-col.min-h-screen'
        );
        const found = landmarks.map(tag =>
          shell?.querySelector(':scope > ' + tag)
        );
        if (found.every(node => node !== undefined && node !== null)) {
          snapshot = found;
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true });

      function record(event: ErrorEvent) {
        const message = event.message;
        if (
          !/minified react error #418\b/i.test(message) ||
          !/args(?:%5B%5D|\[\])=HTML(?:[&\s]|$)/i.test(message)
        )
          return;

        observer.disconnect();
        window.removeEventListener('error', record);
        const replaced = landmarks.filter(
          (_, index) => !snapshot?.[index].isConnected
        );
        const mask = !snapshot
          ? 'unobserved'
          : replaced.length === 3
            ? 'replaced'
            : replaced.length === 2
              ? 'mixed'
              : (replaced[0] ?? 'preserved');
        void report?.(mask).catch(() => undefined);
      }
      window.addEventListener('error', record);
    }, origin);
  } catch {
    return undefined;
  }
  return () => firstMask;
}
