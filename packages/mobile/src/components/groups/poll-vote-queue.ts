import { useCallback, useSyncExternalStore } from 'react';
import { ConvexError } from 'convex/values';
import type { Id } from 'convex/_generated/dataModel';
import type * as hooks from '@/hooks/use-group-polls';

type Poll = NonNullable<ReturnType<typeof hooks.usePoll>>;
type Vote = { selections: string[]; revision: number };
type Intent = { selections: string[] } | { removeAtRevision: number };
type Snapshot = {
  draft: string[] | null;
  receipt: Vote | null;
  status: 'idle' | 'saving' | 'retry' | 'removing';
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

function createQueue(
  toolId: Id<'groupTools'>,
  version: number,
  isCurrent: () => boolean
) {
  let snapshot = initial;
  let queued: { intent: Intent; baseRevision: number } | null = null;
  let attempt: { selections: string[]; expectedRevision: number } | null = null;
  let observedRevision = 0;
  let editGeneration = 0;
  const listeners = new Set<() => void>();

  function publish(update: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...update };
    listeners.forEach(listener => listener());
  }

  function selections(poll: Poll) {
    return (
      snapshot.draft ??
      (snapshot.receipt && snapshot.receipt.revision > poll.voteRevision
        ? snapshot.receipt.selections
        : poll.selections)
    );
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
          if ('removeAtRevision' in intent) {
            const expectedRevision = Math.max(
              intent.removeAtRevision,
              snapshot.receipt?.revision ?? 0
            );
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
      publish({ draft: null, status: 'idle', message: 'Vote saved.' });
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

  function enqueue(intent: Intent, writers: Writers) {
    if (!isCurrent() || snapshot.status === 'removing') return;
    editGeneration += 1;
    queued = { intent, baseRevision: observedRevision };
    publish({ draft: 'removeAtRevision' in intent ? [] : intent.selections });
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
    observe(revision: number) {
      observedRevision = Math.max(observedRevision, revision);
    },
    selections,
    enqueue,
    prepareRemoval(writers: Writers) {
      const generation = editGeneration;
      const removeAtRevision = observedRevision;
      return () => {
        if (generation === editGeneration) {
          enqueue({ removeAtRevision }, writers);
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

export function usePollVoteQueue(poll: Poll, isCurrentSession: () => boolean) {
  const { _id: toolId, version, voteRevision } = poll;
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
          () => isCurrentSession() && getQueue() === queue
        );
        polls.set(toolId, { version, queue });
        existing?.queue.notify();
      }
      const queue = getQueue();
      queue?.observe(voteRevision);
      return queue?.subscribe(listener) ?? (() => {});
    },
    [getQueue, isCurrentSession, toolId, version, voteRevision]
  );

  const snapshot = useSyncExternalStore(
    subscribe,
    () => getQueue()?.getSnapshot() ?? initial
  );
  return { snapshot, getQueue };
}
