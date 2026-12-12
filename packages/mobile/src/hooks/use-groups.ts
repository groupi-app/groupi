import { createGroupHooks } from '@groupi/shared/hooks';
import { useQuery, useMutation } from 'convex/react';
import { api } from 'convex/_generated/api';

export const {
  useGroups,
  useGroup,
  useGroupLanding,
  useCreateGroup,
  useUpdateGroup,
  useDeleteGroup,
} = createGroupHooks(api, { useQuery, useMutation });

export function useGroupEventCreationContext(
  groupId: Parameters<typeof useGroup>[0]
) {
  return useQuery(api.groupEvents.queries.getCreationContext, { groupId });
}
