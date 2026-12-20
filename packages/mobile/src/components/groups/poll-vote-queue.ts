import { useCallback, useSyncExternalStore } from 'react';
import { ConvexError } from 'convex/values';
import type { Id } from 'convex/_generated/dataModel';
import type * as hooks from '@/hooks/use-group-polls';

type Poll = NonNullable<ReturnType<typeof hooks.usePoll>>;
type Vote = { selections: string[]; revision: number };
type Intent = { selections: string[] } | { remove: true };
type Snapshot = {
  draft: Vote | null;
  receipt: Vote | null;
  status: 'idle' | 'saving' | 'retry' | 'removing' | 'paused';
  message: string;
};
type Writers = {
  submit: ReturnType<typeof hooks.useSubmitPollVote>;
  remove: ReturnType<typeof hooks.useRemovePollVote>;
};

const initial: Snapshot = {
  draft: null,
  receipt: null,
  status: 'idle',
  message: '',
};

// Keep the revision paired with the choices that a new edit builds on.
export function visibleVote(poll: Poll, state: Snapshot): Vote {
  return (
    state.draft ??
    (state.receipt && state.receipt.revision > poll.voteRevision
      ? state.receipt
      : { selections: poll.selections, revision: poll.voteRevision })
  );
}

function createQueue(
  toolId: Id<'groupTools'>,
  version: number,
  isCurrent: () => boolean
) {
  let snapshot = initial;
  let queued: { intent: Intent; baseRevision: number } | null = null;
  let attempt: { selections: string[]; expectedRevision: number } | null = null;
  let editGeneration = 0;
  const listeners = new Set<() => void>();

  function publish(update: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...update };
    listeners.forEach(listener => listener());
  }

  async function drain(writers: Writers) {
    if (
      !isCurrent() ||
      snapshot.status === 'saving' ||
      snapshot.status === 'removing'
    )
      return;
    if (!attempt && !queued) return;
    publish({ status: 'saving', message: '' });
    let removing = false;
    try {
      while (isCurrent() && (attempt || queued)) {
        if (!attempt && queued) {
          const { intent, baseRevision } = queued;
          queued = null;
          const expectedRevision = Math.max(
            baseRevision,
            snapshot.receipt?.revision ?? 0
          );
          if ('remove' in intent) {
            removing = true;
            publish({ status: 'removing' });
            await writers.remove({ toolId, expectedRevision });
            publish({
              receipt: { selections: [], revision: expectedRevision + 1 },
              draft: null,
              status: 'idle',
              message: 'Vote removed.',
            });
            return;
          }
          attempt = { selections: intent.selections, expectedRevision };
        }
        if (!attempt) return;
        const write = attempt;
        const { revision } = await writers.submit({
          toolId,
          version,
          ...write,
        });
        attempt = null;
        publish({ receipt: { revision, selections: write.selections } });
      }
      if (queued) {
        publish({ status: 'paused' });
      } else {
        publish({ draft: null, status: 'idle', message: 'Vote saved.' });
      }
    } catch (error) {
      if (removing) {
        publish({
          draft: null,
          status: 'idle',
          message: 'Vote could not be removed. Review your vote and try again.',
        });
      } else if (
        error instanceof ConvexError &&
        error.data?.code === 'CONFLICT'
      ) {
        editGeneration += 1;
        attempt = null;
        queued = null;
        publish({
          draft: null,
          status: 'idle',
          message:
            'Your saved vote changed. Review your choices and try again.',
        });
      } else {
        publish({ status: 'retry', message: 'Vote could not be saved.' });
      }
    }
  }

  function enqueue(intent: Intent, baseRevision: number, writers: Writers) {
    if (!isCurrent() || snapshot.status === 'removing') return;
    editGeneration += 1;
    queued = { intent, baseRevision };
    publish({
      draft: {
        selections: 'remove' in intent ? [] : intent.selections,
        revision: baseRevision,
      },
    });
    if (!attempt) void drain(writers);
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    notify: () => listeners.forEach(listener => listener()),
    enqueue,
    prepareRemoval(baseRevision: number, writers: Writers) {
      const generation = editGeneration;
      return () => {
        if (generation === editGeneration) {
          enqueue({ remove: true }, baseRevision, writers);
        }
      };
    },
    retry: drain,
  };
}

type Queue = ReturnType<typeof createQueue>;
// The provider supplies a stable callback for each authenticated session.
// Screen subscriptions can come and go while an attempt or receipt is still needed.
const sessions = new WeakMap<
  () => boolean,
  Map<string, { version: number; queue: Queue }>
>();

export function usePollVoteQueue(
  poll: Poll,
  isCurrentSession: () => boolean,
  canWriteForSession: () => boolean
) {
  const { _id: toolId, version } = poll;
  const getQueue = useCallback(() => {
    const entry = sessions.get(isCurrentSession)?.get(toolId);
    return entry?.version === version ? entry.queue : undefined;
  }, [isCurrentSession, toolId, version]);

  const subscribe = useCallback(
    (listener: () => void) => {
      let polls = sessions.get(isCurrentSession);
      if (!polls) {
        polls = new Map();
        sessions.set(isCurrentSession, polls);
      }
      const existing = polls.get(toolId);
      if (!existing || existing.version < version) {
        const queue = createQueue(
          toolId,
          version,
          () => canWriteForSession() && getQueue() === queue
        );
        polls.set(toolId, { version, queue });
        existing?.queue.notify();
      }
      const queue = getQueue();
      return queue?.subscribe(listener) ?? (() => {});
    },
    [getQueue, isCurrentSession, canWriteForSession, toolId, version]
  );

  const snapshot = useSyncExternalStore(
    subscribe,
    () => getQueue()?.getSnapshot() ?? initial
  );
  return { snapshot, getQueue };
}
