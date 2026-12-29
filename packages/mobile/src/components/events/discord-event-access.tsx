import type { ApplicationAnswers } from '@groupi/shared/hooks';
import { ApplicationFields } from './application-fields';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { router } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import { authClient } from '@/lib/auth-client';
import { getNativeAuthCallbackPath } from '@/lib/native-auth';
import { useDiscordEventAdmission } from '@/hooks/use-discord-event-admission';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';

type AccessProps = { eventId: Id<'events'>; restricted?: boolean };
export function DiscordEventAccess({
  eventId,
  restricted = false,
}: AccessProps) {
  const { data: session, isPending } = authClient.useSession();
  if (isPending) return <Text>Checking Event access…</Text>;
  if (!session)
    return restricted ? (
      <Button
        accessibilityLabel='Sign in for Event access'
        onPress={() =>
          router.push({
            pathname: '/(auth)/sign-in',
            params: { returnTo: `/event/${eventId}/preview` },
          })
        }
      >
        Sign in or sign up
      </Button>
    ) : null;
  return (
    <View className='gap-3'>
      <AccountAccess
        key={`${session.user.id}:${eventId}`}
        eventId={eventId}
        restricted={restricted}
      />
      {restricted ? (
        <Button
          variant='outline'
          accessibilityLabel='My application history'
          onPress={() => router.push(`/event/${eventId}/application`)}
        >
          My application history
        </Button>
      ) : null}
    </View>
  );
}

function AccountAccess({ eventId, restricted }: AccessProps) {
  const { preview, loading, refresh, error, join, apply, submitting } =
    useDiscordEventAdmission(eventId);
  const [linking, setLinking] = useState(false);
  const [failure, setFailure] = useState('');
  const [answers, setDraft] = useState<ApplicationAnswers>({});
  async function requestApproval() {
    setFailure('');
    try {
      await apply(answers);
      setDraft({});
    } catch {
      setFailure(
        'Could not submit. Check your answers and Discord access, then try again.'
      );
    }
  }
  const returnTo = `/event/${eventId}/preview`;
  async function link() {
    setLinking(true);
    setFailure('');
    try {
      const result = await authClient.linkSocial({
        provider: 'discord',
        scopes: ['identify'],
        callbackURL: getNativeAuthCallbackPath(returnTo),
      });
      if (result.error) throw result.error;
      await refresh();
    } catch {
      setFailure('Could not link Discord. Check your account and try again.');
    } finally {
      setLinking(false);
    }
  }
  if (loading)
    return (
      <Text accessibilityLiveRegion='polite'>Checking Discord access…</Text>
    );
  if (preview?.status === 'disabled')
    return restricted ? (
      <Text accessibilityRole='alert' className='mt-4 text-foreground'>
        Event unavailable. You may not have access to this event.
      </Text>
    ) : null;
  const event =
    preview?.status === 'eligible' || preview?.status === 'pending'
      ? preview.event
      : null;
  const format = (time: number) =>
    new Date(time).toLocaleString(undefined, {
      timeZone: event?.timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  async function joinEvent() {
    setFailure('');
    try {
      await join();
      router.replace(`/event/${eventId}`);
    } catch {
      setFailure('Could not join. Check Discord access and try again.');
    }
  }
  return (
    <View className='gap-3 pt-4'>
      {preview?.guildIcon ? (
        <Image
          source={{ uri: preview.guildIcon }}
          accessibilityLabel='Discord server icon'
          className='size-12 rounded-full'
        />
      ) : null}
      {preview?.guildName ? (
        <Text className='text-lg font-bold text-foreground'>
          {preview.guildName}
        </Text>
      ) : null}
      {restricted && event ? (
        <>
          <Text
            accessibilityRole='header'
            className='text-2xl font-bold text-foreground'
          >
            {event.title}
          </Text>
          {event.imageUrl ? (
            <Image
              source={{ uri: event.imageUrl }}
              accessibilityLabel={`${event.title} cover image`}
              className='h-48 w-full rounded-card'
            />
          ) : null}
          {event.description ? <Text>{event.description}</Text> : null}
          {event.organizer ? <Text>Organizer: {event.organizer}</Text> : null}
          <Text>
            {event.chosenDateTime === null
              ? 'Date not yet chosen'
              : `${format(event.chosenDateTime)}${event.chosenEndDateTime === null ? '' : ' – ' + format(event.chosenEndDateTime)} (${event.timezone})`}
          </Text>
        </>
      ) : null}
      {preview?.status === 'member' ? (
        <Button
          accessibilityLabel='Open Event'
          onPress={() => router.replace(`/event/${eventId}`)}
        >
          Open Event
        </Button>
      ) : null}
      {event &&
      preview?.status === 'eligible' &&
      preview.admissionMode === 'direct' ? (
        <>
          <Text>
            Joining adds you as an Attendee with a Pending RSVP. Choose your
            RSVP after joining.
          </Text>
          <Button
            accessibilityLabel='Join Event through Discord'
            disabled={submitting}
            onPress={joinEvent}
          >
            Join Event through Discord
          </Button>
        </>
      ) : null}
      {preview?.status === 'pending' ? (
        <Text accessibilityLiveRegion='polite'>
          Application pending review.
        </Text>
      ) : event && preview?.admissionMode === 'approval' ? (
        <>
          <Text>Approval adds you as an Attendee with a Pending RSVP.</Text>
          <ApplicationFields
            questions={preview.questions ?? []}
            answers={answers}
            setDraft={setDraft}
            disabled={submitting}
          />
          <Button
            accessibilityLabel='Apply through Discord'
            disabled={submitting}
            onPress={requestApproval}
          >
            Apply through Discord
          </Button>
        </>
      ) : null}
      {preview?.status === 'unlinked' || preview?.status === 'ineligible' ? (
        <>
          <Text>
            {preview.status === 'unlinked'
              ? 'Link Discord to check your server membership.'
              : 'No linked account qualifies. Complete any required screening in Discord or link another account.'}
          </Text>
          <Button
            accessibilityLabel='Link Discord'
            disabled={linking}
            onPress={link}
          >
            {linking ? 'Linking…' : 'Link Discord'}
          </Button>
        </>
      ) : null}
      {failure ? <Text accessibilityRole='alert'>{failure}</Text> : null}
      {!failure && (error || preview?.status === 'unavailable') ? (
        <Text accessibilityRole='alert'>
          Discord verification is unavailable. Please try again.
        </Text>
      ) : null}
      <Button
        variant='outline'
        accessibilityLabel='Retry Discord verification'
        disabled={linking || submitting}
        onPress={() => {
          setFailure('');
          void refresh();
        }}
      >
        Check again
      </Button>
    </View>
  );
}
