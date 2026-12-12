import { createGroupEventGuestHooks } from '@groupi/shared/hooks';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';

export const {
  useGroupEventGuests,
  useSetGroupEventGuestPolicy,
  useSendGroupEventGuestInvitation,
  useRevokeGroupEventGuestInvitation,
  useRetryGroupEventGuestInvitation,
} = createGroupEventGuestHooks(api, { useQuery, useMutation });
