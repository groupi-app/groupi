import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from 'convex/_generated/api';
import { useState } from 'react';
import { getEventDirectionsUrl } from '@groupi/shared/utils';
import { Linking, View, Pressable } from 'react-native';
import { Text } from '@/components/ui/text';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { BackButton } from '@/components/ui/back-button';
import { ImageLightbox } from '@/components/ui/image-lightbox';
import {
  useActionMenu,
  type ActionMenuOption,
} from '@/components/ui/action-menu';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import { useDeleteEvent, useLeaveEvent } from '@/hooks/use-events';
import { useIsEventMuted, useToggleEventMute } from '@/hooks/use-muting';
import { useCreateReport } from '@/hooks/use-reports';
import { EventRsvp } from './event-rsvp';
import { toast } from '@groupi/shared/platform';
import { useCSSVariable } from 'uniwind';

import { EventVisibilityBadge } from './event-visibility-badge';
import { MutedEventIndicator } from './muted-event-indicator';
import { FocalImage } from './focal-image';
import { GroupEventAssociation } from './group-event-association';
import type { Id } from 'convex/_generated/dataModel';

const { useGroupEventOrganizerRemoval } = createGroupEventOrganizerHooks(api, {
  useMutation,
  useQuery,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type HeaderData = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Permissions = any;

interface EventHeaderProps {
  headerData: HeaderData;
  permissions: Permissions;
  eventId: string;
}

function formatEventDate(
  chosenDateTime?: number,
  chosenEndDateTime?: number
): string | null {
  if (!chosenDateTime) return null;
  try {
    const start = new Date(chosenDateTime);
    const formatted = start.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

    if (chosenEndDateTime) {
      const end = new Date(chosenEndDateTime);
      const endFormatted = end.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      });
      return `${formatted} - ${endFormatted}`;
    }

    return formatted;
  } catch {
    return null;
  }
}

export function EventHeader({
  headerData,
  permissions,
  eventId,
}: EventHeaderProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const organizerRemoval = useGroupEventOrganizerRemoval({
    eventId: eventId as Id<'events'>,
  });
  const deleteEvent = useDeleteEvent();
  const leaveEvent = useLeaveEvent();
  const toggleMute = useToggleEventMute();
  const isMuted = useIsEventMuted(
    headerData?.userMembership ? eventId : undefined
  );
  const createReport = useCreateReport();
  const { showActionMenu } = useActionMenu();
  const primaryColor = String(useCSSVariable('--color-primary') ?? '');
  const mutedColor = String(useCSSVariable('--color-muted-foreground') ?? '');

  const event = headerData?.event ?? headerData;
  const userMembership = headerData?.userMembership;

  const title = event?.title ?? 'Untitled Event';
  const description = event?.description;
  const location = event?.location;
  const directionsUrl = getEventDirectionsUrl(
    location,
    event?.locationPlace?.placeId
  );
  const chosenDateTime = event?.chosenDateTime;
  const chosenEndDateTime = event?.chosenEndDateTime;
  const visibility = event?.visibility;
  const imageUrl = event?.imageUrl;
  const imageFocalPoint = event?.imageFocalPoint;

  const formattedDate = formatEventDate(chosenDateTime, chosenEndDateTime);
  const isOrganizer = permissions?.canDelete === true;

  function handleShowMenu() {
    const options: ActionMenuOption[] = [];

    if (permissions?.canEdit) {
      options.push({
        label: 'Event Settings',
        icon: 'settings-outline',
        showChevron: true,
        onPress: () => router.push(`/event/${eventId}/settings`),
      });
    }

    if (permissions?.canManage) {
      options.push({
        label: 'Manage Members',
        icon: 'people-outline',
        showChevron: true,
        onPress: () => router.push(`/event/${eventId}/attendees`),
      });
    }

    // Common options for all users
    if (userMembership)
      options.push({
        label: isMuted ? 'Unmute Event' : 'Mute Event',
        icon: isMuted ? 'notifications-outline' : 'notifications-off-outline',
        showChevron: false,
        onPress: () => toggleMute(eventId),
      });

    if (!isOrganizer) {
      options.push({
        label: 'Report Event',
        icon: 'flag-outline',
        showChevron: false,
        onPress: () => {
          createReport({
            targetType: 'EVENT',
            targetId: eventId,
            reason: 'INAPPROPRIATE_CONTENT',
          });
        },
      });
    }

    if (organizerRemoval.context?.namedRole === 'ORGANIZER')
      options.push({
        label: 'Resign Organizer role',
        icon: 'ribbon-outline',
        onPress: () =>
          showConfirmDialog({
            title: 'Resign Organizer role?',
            message:
              'Event participation and RSVP will stay unchanged. Group managers keep their management access.',
            confirmLabel: 'Resign',
            onConfirm: () => organizerRemoval.remove(),
          }),
      });
    // Destructive actions belong at the bottom of the menu.
    if (permissions?.canDelete) {
      options.push({
        label: 'Delete Event',
        icon: 'trash-outline',
        destructive: true,
        onPress: () => {
          showConfirmDialog({
            title: 'Delete Event',
            message: 'Are you sure? This cannot be undone.',
            confirmLabel: 'Delete',
            destructive: true,
            onConfirm: async () => {
              try {
                await deleteEvent({ eventId });
                toast.success('Event deleted');
                router.replace('/(tabs)');
              } catch {
                toast.error('Failed to delete event');
              }
            },
          });
        },
      });
    }
    if (
      userMembership &&
      (event?.category === 'GROUP' || !permissions?.canDelete)
    ) {
      options.push({
        label: 'Leave Event',
        icon: 'exit-outline',
        destructive: true,
        onPress: () => {
          showConfirmDialog({
            title: 'Leave Event',
            message:
              event?.category === 'GROUP'
                ? 'Leave this Event and remove your RSVP and named Event roles? Your Group membership and any Group manager access will stay unchanged.'
                : 'Are you sure you want to leave this event?',
            confirmLabel: 'Leave',
            destructive: true,
            onConfirm: async () => {
              try {
                await leaveEvent({ eventId });
                toast.success('Left event');
                router.replace('/(tabs)');
              } catch {
                toast.error('Failed to leave event');
              }
            },
          });
        },
      });
    }

    showActionMenu({ title: 'Event Options', options });
  }

  return (
    <View>
      {organizerRemoval.error ? (
        <Text accessibilityRole='alert'>{organizerRemoval.error}</Text>
      ) : null}
      {organizerRemoval.message ? (
        <Text accessibilityLiveRegion='polite'>{organizerRemoval.message}</Text>
      ) : null}
      {/* Cover image */}
      {imageUrl ? (
        <View className='relative'>
          <Pressable
            onPress={() => setLightboxOpen(true)}
            accessibilityRole='button'
            accessibilityLabel={`View ${title} cover image`}
          >
            <FocalImage
              uri={imageUrl}
              focalPoint={imageFocalPoint}
              className='h-52 w-full'
            />
          </Pressable>
          {/* Gradient overlay for navigation buttons */}
          <View className='absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent' />
          {/* Navigation buttons overlaid on image */}
          <View className='absolute inset-x-0 top-0 flex-row items-center justify-between px-4 py-3'>
            <BackButton className='h-11 w-11 items-center justify-center rounded-badge bg-black/40' />
            <Pressable
              onPress={handleShowMenu}
              className='h-11 w-11 items-center justify-center rounded-badge bg-black/40'
              accessibilityRole='button'
              accessibilityLabel='Event actions'
            >
              <Ionicons name='ellipsis-horizontal' size={20} color='#ffffff' />
            </Pressable>
          </View>
          <ImageLightbox
            uri={imageUrl}
            visible={lightboxOpen}
            onClose={() => setLightboxOpen(false)}
          />
        </View>
      ) : (
        /* Navigation bar without image */
        <View className='flex-row items-center justify-between px-4 py-3'>
          <BackButton />
          <Pressable
            onPress={handleShowMenu}
            className='h-11 w-11 items-center justify-center rounded-badge border-2 border-sticker-edge bg-muted'
            accessibilityRole='button'
            accessibilityLabel='Event actions'
          >
            <Ionicons name='ellipsis-horizontal' size={20} color={mutedColor} />
          </Pressable>
        </View>
      )}

      <View className='px-4'>
        {event.category === 'GROUP' ? (
          <GroupEventAssociation eventId={eventId as Id<'events'>} />
        ) : null}
        {/* Title */}
        <View
          className={`flex-row items-center gap-2 ${imageUrl ? 'mt-4' : ''}`}
        >
          <Text
            className='flex-1 text-2xl font-bold text-foreground'
            numberOfLines={2}
          >
            {title}
          </Text>
          {isMuted ? <MutedEventIndicator size={18} /> : null}
        </View>

        <EventVisibilityBadge visibility={visibility} />

        {/* Date */}
        {formattedDate ? (
          <Pressable
            onPress={
              isOrganizer
                ? () => router.push(`/event/${eventId}/settings/date`)
                : undefined
            }
            disabled={!isOrganizer}
            accessibilityRole={isOrganizer ? 'button' : undefined}
            accessibilityLabel={
              isOrganizer ? 'Change event date and time' : undefined
            }
            className='mt-3 flex-row items-center gap-2'
          >
            <Ionicons name='calendar-outline' size={16} color={mutedColor} />
            <Text className='flex-1 text-base text-muted-foreground'>
              {formattedDate}
            </Text>
            {isOrganizer ? (
              <Ionicons name='chevron-forward' size={16} color={mutedColor} />
            ) : null}
          </Pressable>
        ) : !chosenDateTime && (isOrganizer || userMembership) ? (
          <Pressable
            onPress={() =>
              router.push(
                isOrganizer && !userMembership
                  ? `/event/${eventId}/settings/date/choose`
                  : `/event/${eventId}/availability`
              )
            }
            className='mt-3 flex-row items-center gap-2'
            accessibilityRole='button'
            accessibilityLabel={
              isOrganizer ? 'Choose event date and time' : 'Set availability'
            }
          >
            <Ionicons name='calendar-outline' size={16} color={primaryColor} />
            <Text className='text-base font-medium text-primary'>
              {isOrganizer ? 'Choose Date/Time' : 'Set Availability'}
            </Text>
          </Pressable>
        ) : null}

        {/* Location */}
        {directionsUrl ? (
          <Pressable
            accessibilityRole='link'
            accessibilityLabel={`Get directions to ${location}`}
            className='mt-2 min-h-11 flex-row items-center gap-2'
            onPress={() =>
              Linking.openURL(directionsUrl).catch(() =>
                toast.error('Could not open Google Maps')
              )
            }
          >
            <Ionicons name='location-outline' size={16} color={primaryColor} />
            <Text className='flex-1 text-base font-semibold text-primary underline'>
              {location}
            </Text>
          </Pressable>
        ) : location ? (
          <View className='mt-2 flex-row items-center gap-2'>
            <Ionicons name='location-outline' size={16} color={mutedColor} />
            <Text className='flex-1 text-base text-muted-foreground'>
              {location}
            </Text>
          </View>
        ) : null}

        {/* Description */}
        {description ? (
          <Text className='mt-3 text-base leading-relaxed text-foreground'>
            {description}
          </Text>
        ) : null}

        {/* RSVP */}
        {chosenDateTime && userMembership ? (
          <EventRsvp
            eventId={eventId}
            currentStatus={userMembership.rsvpStatus}
            currentNote={userMembership.rsvpNote}
            isOrganizer={event?.category !== 'GROUP' && isOrganizer}
          />
        ) : null}
      </View>
    </View>
  );
}
