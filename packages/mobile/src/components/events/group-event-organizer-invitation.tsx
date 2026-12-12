import { View } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';

const { useGroupEventOrganizerInvitation } = createGroupEventOrganizerHooks(
  api,
  { useMutation, useQuery }
);

export function GroupEventOrganizerInvitation({
  eventId,
  personId,
}: {
  eventId: Id<'events'>;
  personId: Id<'persons'>;
}) {
  const { pending, busy, error, message, decide } =
    useGroupEventOrganizerInvitation({ eventId }, personId);
  if (!pending && !message) return null;
  return (
    <View className='mx-4 gap-3 border-b border-border py-4'>
      {pending && (
        <>
          <Text
            accessibilityRole='header'
            className='font-heading font-semibold'
          >
            Organizer invitation
          </Text>
          <Text className='text-sm text-muted-foreground'>
            Choose whether to help manage this Event.
          </Text>
          <View className='flex-row flex-wrap gap-2'>
            <Button
              accessibilityLabel='Accept Organizer role'
              disabled={busy}
              onPress={() => decide('ACCEPTED')}
            >
              Accept Organizer role
            </Button>
            <Button
              accessibilityLabel='Decline'
              variant='outline'
              disabled={busy}
              onPress={() => decide('DECLINED')}
            >
              Decline
            </Button>
          </View>
        </>
      )}
      {error && (
        <Text accessibilityRole='alert' className='text-sm text-destructive'>
          {error}
        </Text>
      )}
      {message && (
        <Text accessibilityLiveRegion='polite' className='text-sm'>
          {message}
        </Text>
      )}
    </View>
  );
}
