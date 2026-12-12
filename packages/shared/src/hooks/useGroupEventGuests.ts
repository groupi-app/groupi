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
  function useGroupEventGuests(
    args: FunctionArgs<Api['invites']['groupGuestManagement']['list']> | 'skip'
  ) {
    return hooks.useQuery<Api['invites']['groupGuestManagement']['list']>(
      api.invites.groupGuestManagement.list,
      args
    );
  }
  function useSetGroupEventGuestPolicy() {
    return hooks.useMutation<
      Api['invites']['groupGuestManagement']['setPolicy']
    >(api.invites.groupGuestManagement.setPolicy);
  }
  function useSendGroupEventGuestInvitation() {
    return hooks.useMutation<Api['invites']['groupGuestManagement']['send']>(
      api.invites.groupGuestManagement.send
    );
  }
  function useRevokeGroupEventGuestInvitation() {
    return hooks.useMutation<Api['invites']['groupGuestManagement']['revoke']>(
      api.invites.groupGuestManagement.revoke
    );
  }
  function useRetryGroupEventGuestInvitation() {
    return hooks.useMutation<Api['invites']['groupGuestManagement']['retry']>(
      api.invites.groupGuestManagement.retry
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
