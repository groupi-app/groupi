import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as convex from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import type { ConvexId } from './types';
import type {
  ApplicationAnswers,
  ApplicationQuestion,
} from '../utils/application-questions';

type EventArgs = { eventId: ConvexId<'events'> };
type AdmissionPreview = {
  status:
    | 'disabled'
    | 'unlinked'
    | 'ineligible'
    | 'unavailable'
    | 'eligible'
    | 'member'
    | 'pending';
  guildName?: string;
  guildIcon?: string | null;
  admissionMode?: 'direct' | 'approval';
  event?: {
    title: string;
    description: string | null;
    imageUrl: string | null;
    chosenDateTime: number | null;
    chosenEndDateTime: number | null;
    timezone: string;
    organizer: string | null;
  };
  questions?: ApplicationQuestion[];
};

// Keep the standalone package independent of the workspace backend. Apps with
// their own Convex SDK pass their generated API and provider hooks below.
const references = {
  users: {
    queries: {
      getCurrentUserData: makeFunctionReference<
        'query',
        { _traceId?: string },
        { user: { _id: string } } | null
      >('users/queries:getCurrentUserData'),
    },
  },
  discord: {
    admission: {
      preview: makeFunctionReference<'action', EventArgs, AdmissionPreview>(
        'discord/admission:preview'
      ),
      join: makeFunctionReference<'action', EventArgs, unknown>(
        'discord/admission:join'
      ),
      apply: makeFunctionReference<
        'action',
        EventArgs & { answers: ApplicationAnswers },
        unknown
      >('discord/admission:apply'),
    },
  },
};

export function createDiscordEventAdmissionHooks(
  backend: typeof references,
  hooks: {
    useQuery: typeof convex.useQuery;
    useAction: typeof convex.useAction;
  }
) {
  function useDiscordEventAdmission(eventId: ConvexId<'events'>) {
    const check = hooks.useAction(backend.discord.admission.preview);
    const account = hooks.useQuery(
      backend.users.queries.getCurrentUserData,
      {}
    );
    const userId = account?.user._id;
    const scope = useMemo(() => ({ eventId, userId }), [eventId, userId]);
    const active = useRef<typeof scope | null>(null);
    const request = useRef<symbol | null>(null);
    const [state, setState] = useState<{
      scope: typeof scope;
      preview: AdmissionPreview | null;
      error: string | null;
    } | null>(null);
    const refresh = useCallback(async () => {
      if (!scope.userId || active.current !== scope) return;
      const id = Symbol();
      request.current = id;
      setState(null);
      try {
        const preview = await check({ eventId: scope.eventId });
        if (id === request.current) setState({ scope, preview, error: null });
      } catch {
        if (id === request.current)
          setState({
            scope,
            preview: null,
            error: "Couldn't verify Discord access. Please try again.",
          });
      }
    }, [check, scope]);
    useLayoutEffect(() => {
      active.current = scope;
      void refresh();
      return () => {
        active.current = null;
        request.current = null;
      };
    }, [scope, refresh]);
    const visible = state?.scope === scope ? state : null;
    const joinAction = hooks.useAction(backend.discord.admission.join);
    const applyAction = hooks.useAction(backend.discord.admission.apply);
    const busy = useRef<typeof scope | null>(null);
    const [submission, setSubmission] = useState<typeof scope | null>(null);
    async function submit(action: () => Promise<unknown>) {
      if (
        visible?.preview?.status !== 'eligible' ||
        !userId ||
        active.current !== scope ||
        busy.current === scope
      )
        throw new Error('Please check access and try again.');
      busy.current = scope;
      setSubmission(scope);
      try {
        await action();
      } catch {
        const error =
          "Couldn't confirm your access. Check Discord and try again.";
        if (active.current === scope) {
          request.current = null;
          setState({ scope, preview: null, error });
        }
        throw new Error(error);
      } finally {
        if (active.current === scope) {
          busy.current = null;
          setSubmission(null);
        }
      }
      if (active.current !== scope)
        throw new Error(
          'The account or Event changed. Please check access again.'
        );
      void refresh();
    }
    return {
      join: () => submit(() => joinAction({ eventId })),
      apply: (answers: ApplicationAnswers) =>
        submit(() => applyAction({ eventId, answers })),
      submitting: submission === scope,
      preview: visible?.preview ?? null,
      loading: !visible && account !== null,
      error: visible?.error ?? null,
      refresh,
    };
  }
  return { useDiscordEventAdmission };
}

export const { useDiscordEventAdmission } = createDiscordEventAdmissionHooks(
  references,
  convex
);
