import { Component, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import {
  createEventHistoryHooks,
  isEventHistoryAccessError,
} from '@groupi/shared/hooks';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { Text } from '@/components/ui/text';
import { BackButton } from '@/components/ui/back-button';
import { EventDetailSkeleton } from './event-detail-skeleton';

const { useReadOnlyEventHistory } = createEventHistoryHooks(api, { useQuery });

function EventHistory({ eventId, error }: { eventId: string; error: Error }) {
  const history = useReadOnlyEventHistory({ eventId: eventId as Id<'events'> });
  if (history === null) throw error;
  return (
    <SafeAreaView className='flex-1 bg-background'>
      <View className='flex-row items-center px-4 py-3'>
        <BackButton />
      </View>
      {history === undefined ? (
        <EventDetailSkeleton />
      ) : (
        <ScrollView contentContainerClassName='gap-4 px-4 pb-8'>
          <Text variant='h2' accessibilityRole='header'>
            {history.event.title}
          </Text>
          <Text variant='muted'>Completed Event · Read-only history</Text>
          {history.formerGroupName && (
            <Text variant='muted'>
              Former Group · {history.formerGroupName}
            </Text>
          )}
          {history.event.chosenDateTime !== null && (
            <Text>
              {new Date(history.event.chosenDateTime).toLocaleString(
                undefined,
                { timeZone: history.event.timezone }
              )}
            </Text>
          )}
          {history.event.location && <Text>{history.event.location}</Text>}
          {history.event.description && (
            <Text>{history.event.description}</Text>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

export class GroupEventHistoryBoundary extends Component<
  { eventId: string; children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    if (!isEventHistoryAccessError(this.state.error)) throw this.state.error;
    return (
      <EventHistory eventId={this.props.eventId} error={this.state.error} />
    );
  }
}
