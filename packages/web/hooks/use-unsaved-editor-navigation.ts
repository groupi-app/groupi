'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  getNavigationHistoryIndex,
  getBrowserHistoryIndex,
  getNavigationHistoryScope,
  subscribeNavigationHistory,
} from '@/lib/navigation-history';

/** Protect a draft before Next's popstate handler can unmount its page. */
export function useUnsavedEditorNavigation(
  dirty: boolean,
  requestLeave: (leave: () => void, source: 'link' | 'history') => void,
  warnBeforeUnload = dirty
) {
  const router = useRouter();
  const [untrackedHistory, setUntrackedHistory] = useState(false);
  const requestRef = useRef(requestLeave);
  const allowedLeave = useRef(false);
  useLayoutEffect(() => {
    requestRef.current = requestLeave;
  });
  useLayoutEffect(() => {
    if (!dirty) {
      allowedLeave.current = false;
      return;
    }
    const originalIndex = getNavigationHistoryIndex();
    const originalBrowserIndex = getBrowserHistoryIndex();
    const originalScope = getNavigationHistoryScope();
    let restoring = false;
    let afterRestoration: (() => void) | undefined;
    function distanceFromEditor() {
      const currentState = window.history.state;
      // The tracker stamps the traversed entry before notifying us. Prefer
      // that same-document position over Navigation API fields, which can
      // still expose the previous entry while popstate is being delivered.
      if (getNavigationHistoryScope(currentState) === originalScope) {
        const currentIndex = getNavigationHistoryIndex(currentState);
        if (originalIndex !== undefined && currentIndex !== undefined)
          return currentIndex - originalIndex;
      }
      const currentBrowserIndex = getBrowserHistoryIndex();
      if (
        originalBrowserIndex !== undefined &&
        currentBrowserIndex !== undefined
      )
        return currentBrowserIndex - originalBrowserIndex;
    }

    function requestNavigation(
      navigate: () => void,
      source: 'link' | 'history'
    ) {
      requestRef.current(() => {
        if (allowedLeave.current) return;
        allowedLeave.current = true;
        navigate();
      }, source);
    }

    function restored() {
      restoring = false;
      afterRestoration?.();
      afterRestoration = undefined;
    }

    function click(event: MouseEvent) {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor =
        event.target instanceof Element ? event.target.closest('a') : null;
      if (
        !anchor ||
        anchor.hasAttribute('download') ||
        (anchor.target && anchor.target !== '_self')
      )
        return;
      const destination = new URL(anchor.href, window.location.href);
      if (!['http:', 'https:'].includes(destination.protocol)) return;
      if (
        destination.pathname === window.location.pathname &&
        destination.search === window.location.search &&
        destination.origin === window.location.origin
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      requestNavigation(() => {
        if (destination.origin === window.location.origin)
          router.push(
            destination.pathname + destination.search + destination.hash
          );
        else window.location.assign(destination.href);
      }, 'link');
    }
    function unload(event: BeforeUnloadEvent) {
      if (allowedLeave.current || !warnBeforeUnload) return;
      event.preventDefault();
      event.returnValue = '';
    }
    function pop(event: PopStateEvent) {
      if (allowedLeave.current) return;
      event.stopImmediatePropagation();
      const distance = distanceFromEditor();
      if (restoring) {
        if (distance) window.history.go(-distance);
        else restored();
        return;
      }
      if (distance === 0) {
        setUntrackedHistory(false);
        return;
      }
      if (distance === undefined) {
        // History API cannot reveal the direction or document boundary of an
        // untracked entry. Keep the mounted draft and explain the limitation;
        // never guess, probe, overwrite entries, or silently unmount the editor.
        setUntrackedHistory(true);
        const targetState = event.state;
        requestNavigation(() => {
          window.dispatchEvent(
            new PopStateEvent('popstate', { state: targetState })
          );
        }, 'history');
        return;
      }
      setUntrackedHistory(false);
      restoring = true;
      // Show the decision only after the original entry is restored, so even an
      // immediate Discard cannot unmount the draft during restoration.
      afterRestoration = () =>
        requestNavigation(() => window.history.go(distance), 'history');
      window.history.go(-distance);
    }
    document.addEventListener('click', click, true);
    window.addEventListener('beforeunload', unload);
    const unsubscribeHistory = subscribeNavigationHistory(pop);
    return () => {
      document.removeEventListener('click', click, true);
      window.removeEventListener('beforeunload', unload);
      unsubscribeHistory();
    };
  }, [dirty, warnBeforeUnload, router]);
  return dirty && untrackedHistory
    ? 'This browser cannot safely restore an untracked history entry. Your draft is preserved, but the address may show your attempted destination. Use the opposite browser history button to return before continuing.'
    : undefined;
}
