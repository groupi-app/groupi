import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import type { Id } from 'convex/_generated/dataModel';
import { LoadingState } from '@/components/molecules';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Button } from '@/components/ui/button';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Text } from '@/components/ui/text';
import { useEventPotentialDates } from '@/hooks/use-availability';
import { useEventHeader } from '@/hooks/use-events';
import { useChooseEventDate } from '@/hooks/use-members';

export default function ChooseEventDateScreen() {
  const { eventId: eventIdParam } = useLocalSearchParams<{ eventId: string }>();
  const eventId = eventIdParam as Id<'events'>;
  const header = useEventHeader(eventId);
  const isOrganizer =
    (header?.effectiveRole ?? header?.userMembership?.role) === 'ORGANIZER';
  const options = useEventPotentialDates(isOrganizer ? eventId : undefined);
  const chooseDate = useChooseEventDate();
  const [saving, setSaving] = useState(false);

  return (
    <DetailScreenTemplate title='Choose Date/Time'>
      {header === undefined || (isOrganizer && options === undefined) ? (
        <LoadingState />
      ) : !options ? (
        <EmptyState
          icon='lock-closed-outline'
          title='Date settings unavailable'
          description='Only the event organizer can choose the date.'
        />
      ) : (
        <View className='gap-3'>
          {options.length === 0 && (
            <Text className='text-muted-foreground'>No proposed dates.</Text>
          )}
          {options.map(option => {
            const formatDate = (timestamp: number) =>
              new Date(timestamp).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: header?.event.timezone,
              });
            const start = formatDate(option.dateTime);
            const label =
              option.endDateTime == null
                ? start
                : `${start} – ${formatDate(option.endDateTime)}`;
            return (
              <View key={option.id} className='gap-2'>
                <Button
                  variant='outline'
                  accessibilityLabel={`Choose ${label}`}
                  disabled={saving}
                  onPress={() =>
                    showConfirmDialog({
                      title: 'Choose event date?',
                      message: `${label} will become the confirmed event date.`,
                      confirmLabel: 'Choose Date',
                      onConfirm: async () => {
                        setSaving(true);
                        try {
                          await chooseDate({
                            eventId,
                            chosenDateTime: option.dateTime,
                            chosenEndDateTime: option.endDateTime ?? undefined,
                            potentialDateTimeId: option.id,
                            selectionSource: 'POLL',
                          });
                          router.dismissTo(`/event/${eventId}`);
                        } catch {
                          // The mutation hook shows the failure toast.
                        } finally {
                          setSaving(false);
                        }
                      },
                    })
                  }
                >
                  {label}
                </Button>
                {option.note ? <Text>{option.note}</Text> : null}
              </View>
            );
          })}
          <Button
            variant='ghost'
            disabled={saving}
            onPress={() => router.push(`/event/${eventId}/settings/date`)}
          >
            Date settings
          </Button>
        </View>
      )}
    </DetailScreenTemplate>
  );
}
