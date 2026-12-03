import type { useMutation, useQuery } from 'convex/react';
import type { FunctionArgs, FunctionReference } from 'convex/server';
import { useRef, useState } from 'react';

interface OrganizerApi {
  groupEvents: {
    queries: { getEventContext: FunctionReference<'query'> };
    organizerQueries: { getMyOffer: FunctionReference<'query'> };
    organizerMutations: {
      offer: FunctionReference<'mutation'>;
      respond: FunctionReference<'mutation'>;
    };
  };
}

export function createGroupEventOrganizerHooks<Api extends OrganizerApi>(
  api: Api,
  hooks: { useQuery: typeof useQuery; useMutation: typeof useMutation }
) {
  function useGroupEventOrganizerContext(
    args: FunctionArgs<Api['groupEvents']['queries']['getEventContext']>
  ) {
    return hooks.useQuery<Api['groupEvents']['queries']['getEventContext']>(
      api.groupEvents.queries.getEventContext,
      args
    );
  }
  function useMyGroupEventOrganizerOffer(
    args: FunctionArgs<Api['groupEvents']['organizerQueries']['getMyOffer']>
  ) {
    return hooks.useQuery<Api['groupEvents']['organizerQueries']['getMyOffer']>(
      api.groupEvents.organizerQueries.getMyOffer,
      args
    );
  }
  function useGroupEventOrganizerInvitation(
    args: FunctionArgs<Api['groupEvents']['queries']['getEventContext']>,
    personId: string
  ) {
    const context = useGroupEventOrganizerContext(args);
    const offer = useMyGroupEventOrganizerOffer(args);
    const respond = hooks.useMutation<
      Api['groupEvents']['organizerMutations']['respond']
    >(api.groupEvents.organizerMutations.respond);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const pendingWrite = useRef(false);
    const pending = Boolean(
      context?.membershipId &&
        offer?.status === 'PENDING' &&
        offer.recipientId === personId
    );
    async function decide(decision: 'ACCEPTED' | 'DECLINED') {
      if (!pending || !offer || pendingWrite.current) return;
      pendingWrite.current = true;
      setBusy(true);
      setError('');
      try {
        await respond({
          eventId: args.eventId,
          offerId: offer.offerId,
          decision,
        } as FunctionArgs<Api['groupEvents']['organizerMutations']['respond']>);
        setMessage(
          decision === 'ACCEPTED'
            ? 'Organizer role accepted.'
            : 'Organizer invitation declined.'
        );
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : 'Unable to respond. Please try again.'
        );
      } finally {
        pendingWrite.current = false;
        setBusy(false);
      }
    }
    return { pending, busy, error, message, decide };
  }
  function useGroupEventOrganizerOfferAction(
    args: FunctionArgs<Api['groupEvents']['queries']['getEventContext']>
  ) {
    const context = useGroupEventOrganizerContext(args);
    const offer = hooks.useMutation<
      Api['groupEvents']['organizerMutations']['offer']
    >(api.groupEvents.organizerMutations.offer);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const pendingWrite = useRef(false);
    async function createOffer(
      recipientId: FunctionArgs<
        Api['groupEvents']['organizerMutations']['offer']
      >['recipientId']
    ) {
      if (!context?.isManager || pendingWrite.current) return;
      pendingWrite.current = true;
      setBusy(true);
      setMessage('');
      setError('');
      try {
        await offer({ eventId: args.eventId, recipientId } as FunctionArgs<
          Api['groupEvents']['organizerMutations']['offer']
        >);
        setMessage('Organizer invitation created.');
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : 'Unable to offer the Organizer role. Please try again.'
        );
      } finally {
        pendingWrite.current = false;
        setBusy(false);
      }
    }
    return { context, createOffer, busy, message, error };
  }
  return {
    useGroupEventOrganizerContext,
    useGroupEventOrganizerInvitation,
    useGroupEventOrganizerOfferAction,
  };
}
