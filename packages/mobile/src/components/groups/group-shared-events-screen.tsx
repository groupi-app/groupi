import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCSSVariable } from 'uniwind';
import {
  combineGroupUpcomingEvents,
  type GroupUpcomingEventsCursor,
} from '@groupi/shared/hooks';
import type { Id } from 'convex/_generated/dataModel';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';
import { useActionMenu } from '@/components/ui/action-menu';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  useGroupOwnedEvents,
  useGroupSharedEvents,
  useWithdrawGroupEventAudience,
} from '@/hooks/use-group-event-audiences';
import { useGroupEventCreationContext } from '@/hooks/use-groups';
import { GroupEventAudienceBoundary } from './group-event-audience-boundary';

export function GroupSharedEventsScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return (
    <DetailScreenTemplate title='Shared events'>
      <GroupSharedEvents groupId={groupId as Id<'groups'>} />
    </DetailScreenTemplate>
  );
}

interface GroupSharedEventsProps {
  groupId: Id<'groups'>;
  groupName?: string;
  canCreate?: boolean;
}

export function GroupSharedEvents(props: GroupSharedEventsProps) {
  return (
    <GroupEventAudienceBoundary key={props.groupId}>
      <SharedEvents {...props} />
    </GroupEventAudienceBoundary>
  );
}

function SharedEvents({
  groupId,
  groupName,
  canCreate,
}: GroupSharedEventsProps) {
  const creation = useGroupEventCreationContext(groupId);
  const [cursor, setCursor] = useState<GroupUpcomingEventsCursor | null>(null);
  const owned = useGroupOwnedEvents(
    cursor?.owned === false
      ? 'skip'
      : {
          groupId,
          paginationOpts: { cursor: cursor?.owned ?? null, numItems: 10 },
        }
  );
  const shared = useGroupSharedEvents(
    cursor?.shared === false
      ? 'skip'
      : {
          groupId,
          paginationOpts: { cursor: cursor?.shared ?? null, numItems: 10 },
        }
  );
  const events = combineGroupUpcomingEvents(owned, shared, cursor);
  const withdraw = useWithdrawGroupEventAudience();
  const { showActionMenu } = useActionMenu();
  const iconColor = String(useCSSVariable('--color-muted-foreground') ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  function showEventOptions(event: { _id: Id<'events'>; title: string }) {
    showActionMenu({
      title: event.title,
      options: [
        {
          label: 'Stop sharing',
          icon: 'remove-circle-outline',
          destructive: true,
          onPress: () =>
            showConfirmDialog({
              title: 'Stop sharing this event?',
              message: `People who can access this event only through ${groupName ?? 'this Group'} will lose that access. The event, existing RSVPs, and other access will stay in place.`,
              confirmLabel: 'Stop sharing',
              cancelLabel: 'Cancel',
              destructive: true,
              onConfirm: async () => {
                setBusy(true);
                setMessage('');
                try {
                  await withdraw({ groupId, eventId: event._id });
                  setMessage('Stopped sharing with this Group.');
                } catch {
                  setMessage(
                    'Could not stop sharing. Check your access and try again.'
                  );
                } finally {
                  setBusy(false);
                }
              },
            }),
        },
      ],
    });
  }

  return (
    <View className='gap-3 pt-4'>
      <View className='flex-row flex-wrap items-center justify-between gap-2'>
        <Text accessibilityRole='header' variant='h4'>
          Upcoming events
        </Text>
        {canCreate || creation?.canCreate ? (
          <Button
            size='sm'
            accessibilityLabel='Create event'
            onPress={() => router.push(`/groups/${groupId}/create-event`)}
          >
            Create event
          </Button>
        ) : null}
      </View>
      {events === undefined ? (
        <Text className='text-muted-foreground'>Loading shared Events…</Text>
      ) : events.page.length === 0 ? (
        <Text className='text-muted-foreground'>
          No upcoming shared events.
        </Text>
      ) : (
        events.page.map(({ event, canWithdraw }) => (
          <View
            key={event._id}
            className='flex-row items-center rounded-card border border-border bg-card'
          >
            <Pressable
              accessibilityRole='link'
              accessibilityLabel={`Open ${event.title}`}
              className='min-w-0 flex-1 gap-1 rounded-card p-4 active:bg-accent'
              onPress={() => router.push(`/event/${event._id}/preview`)}
            >
              <Text className='font-semibold text-foreground'>
                {event.title}
              </Text>
              <Text className='text-sm text-muted-foreground'>
                {event.chosenDateTime === null
                  ? 'Date not yet chosen'
                  : new Date(event.chosenDateTime).toLocaleString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                      timeZone: event.timezone,
                      timeZoneName: 'short',
                    })}
              </Text>
              {event.location ? (
                <Text className='text-sm text-muted-foreground'>
                  {event.location}
                </Text>
              ) : null}
            </Pressable>
            {canWithdraw ? (
              <Button
                size='icon'
                variant='ghost'
                accessibilityLabel={`Options for ${event.title}`}
                disabled={busy}
                onPress={() => showEventOptions(event)}
              >
                <Ionicons
                  name='ellipsis-horizontal'
                  size={20}
                  color={iconColor}
                />
              </Button>
            ) : null}
          </View>
        ))
      )}
      {events && !events.isDone ? (
        <Button
          variant='outline'
          accessibilityLabel='Next Group shared Events page'
          disabled={busy}
          onPress={() => setCursor(events.nextCursor)}
        >
          Next events
        </Button>
      ) : null}
      {cursor ? (
        <Button
          variant='ghost'
          accessibilityLabel='First Group shared Events page'
          disabled={busy}
          onPress={() => setCursor(null)}
        >
          First events page
        </Button>
      ) : null}
      {message ? (
        <Text accessibilityLiveRegion='polite' className='text-foreground'>
          {message}
        </Text>
      ) : null}
    </View>
  );
}
