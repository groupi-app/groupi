import type { useMutation, useQuery } from 'convex/react';
import type { FunctionArgs, FunctionReference } from 'convex/server';

interface GuestApi {
  invites: {
    groupGuestManagement: {
      list: FunctionReference<'query'>;
      setPolicy: FunctionReference<'mutation'>;
      send: FunctionReference<'mutation'>;
      revoke: FunctionReference<'mutation'>;
      retry: FunctionReference<'mutation'>;
    };
  };
}

export function createGroupEventGuestHooks<Api extends GuestApi>(
  api: Api,
  hooks: { useQuery: typeof useQuery; useMutation: typeof useMutation }
) {
  const refs = api.invites.groupGuestManagement;
  function useGroupEventGuests(
    args: FunctionArgs<Api['invites']['groupGuestManagement']['list']> | 'skip'
  ) {
    return hooks.useQuery<Api['invites']['groupGuestManagement']['list']>(
      refs.list,
      args
    );
  }
  function useSetGroupEventGuestPolicy() {
    return hooks.useMutation<
      Api['invites']['groupGuestManagement']['setPolicy']
    >(refs.setPolicy);
  }
  function useSendGroupEventGuestInvitation() {
    return hooks.useMutation<Api['invites']['groupGuestManagement']['send']>(
      refs.send
    );
  }
  function useRevokeGroupEventGuestInvitation() {
    return hooks.useMutation<Api['invites']['groupGuestManagement']['revoke']>(
      refs.revoke
    );
  }
  function useRetryGroupEventGuestInvitation() {
    return hooks.useMutation<Api['invites']['groupGuestManagement']['retry']>(
      refs.retry
    );
  }
  return {
    useGroupEventGuests,
    useSetGroupEventGuestPolicy,
    useSendGroupEventGuestInvitation,
    useRevokeGroupEventGuestInvitation,
    useRetryGroupEventGuestInvitation,
  };
}

export function guestInvitationStatus(status: string, delivery: string | null) {
  if (status === 'ACCEPTED') return 'Accepted';
  if (status === 'REVOKED') return 'Revoked';
  if (status === 'UNAVAILABLE') return 'Unavailable';
  if (delivery === 'FAILED') return 'Email delivery failed';
  if (delivery === 'SUPPRESSED') return 'Email delivery cancelled';
  if (delivery === 'SENT') return 'Email sent · awaiting acceptance';
  return 'Sending email';
}
