import {
  createEventDataHooks,
  createEventActionHooks,
  createEventHooks,
} from '@groupi/shared/hooks';
import { useMutation } from 'convex/react';
import { api } from 'convex/_generated/api';

const eventDataHooks = createEventDataHooks(api);
const eventActionHooks = createEventActionHooks(api);
const eventHooks = createEventHooks(api);

export const {
  useUserEvents,
  useEventHeader,
  useEventMembers,
  useEventAvailability,
  useCanManageEvent,
  useEventLoadingStates,
  useMutualEvents,
} = eventDataHooks;

// Bind creation to the Convex SDK used by the native app provider.
export function useCreateEvent() {
  return useMutation(api.events.mutations.createEvent);
}

export const {
  useUpdateEvent,
  useDeleteEvent,
  useJoinEvent,
  useLeaveEvent,
  useUpdateRSVP,
  useEventActions,
  useEventManagement,
} = eventActionHooks;

export { eventHooks };
