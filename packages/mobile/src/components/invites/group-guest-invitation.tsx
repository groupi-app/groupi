import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation } from 'convex/react';
import { api } from 'convex/_generated/api';
import { useGlobalUser } from '@/context/global-user-context';
import { Button } from '@/components/ui/button';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { Text } from '@/components/ui/text';

export function GroupGuestInvitation({ token }: { token: string }) {
  const { session, isAuthenticated, isLoading } = useGlobalUser();
  const verify = useMutation(api.groupEvents.guestMutations.verifyPreview);
  const accept = useMutation(api.groupEvents.guestMutations.accept);
  const userId = session?.user.id;
  const [attempt, setAttempt] = useState(0);
  const key = `${userId ?? ''}:${token}:${attempt}`;
  const [verified, setVerified] = useState<{
    key: string;
    result: Awaited<ReturnType<typeof verify>>;
  }>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    if (!isAuthenticated || isLoading || !userId) return;
    let active = true;
    void verify({ token }).then(
      result => {
        if (active) setVerified({ key, result });
      },
      () => {
        if (active) setVerified({ key, result: { state: 'UNAVAILABLE' } });
      }
    );
    return () => {
      active = false;
    };
  }, [key, token, userId, isAuthenticated, isLoading, verify, attempt]);
  const preview = verified?.key === key ? verified.result : undefined;

  async function acceptInvitation() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = await accept({ token });
      router.replace(`/event/${result.eventId}`);
    } catch {
      setVerified({ key, result: { state: 'UNAVAILABLE' } });
      setMessage(
        'Invitation unavailable. Check your account or ask for a new invitation.'
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <SafeAreaView className='flex-1 justify-center bg-background px-6'>
      <View className='gap-4'>
        <Text
          accessibilityRole='header'
          className='text-xl font-bold text-foreground'
        >
          Event invitation
        </Text>
        {isLoading ? (
          <Text accessibilityLiveRegion='polite'>Checking your account…</Text>
        ) : !isAuthenticated ? (
          <>
            <Text>Sign in with the account this invitation was sent to.</Text>
            <Button
              accessibilityLabel='Sign in to accept this invite'
              onPress={() =>
                router.replace({
                  pathname: '/(auth)/sign-in',
                  params: {
                    returnTo: `/invite/${encodeURIComponent(token)}?kind=group-guest`,
                  },
                })
              }
            >
              Sign in
            </Button>
          </>
        ) : preview === undefined ? (
          <Text accessibilityLiveRegion='polite'>Checking invitation…</Text>
        ) : preview.state === 'UNAVAILABLE' ? (
          <>
            <Text>
              Invitation unavailable. Check that you are signed in with the
              account this invitation was sent to, or ask for a new invitation.
            </Text>
            <Button
              variant='outline'
              accessibilityLabel='Check invitation again'
              onPress={() => setAttempt(value => value + 1)}
            >
              Check again
            </Button>
          </>
        ) : (
          <>
            <Text
              accessibilityRole='header'
              className='text-lg font-semibold text-foreground'
            >
              {preview.event.title}
            </Text>
            {preview.event.description && (
              <Text>{preview.event.description}</Text>
            )}
            {preview.event.location && <Text>{preview.event.location}</Text>}
            <Text className='text-muted-foreground'>
              {preview.event.chosenDateTime === null
                ? 'Date not yet confirmed'
                : new Intl.DateTimeFormat(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: preview.event.timezone,
                  }).format(preview.event.chosenDateTime)}
            </Text>
            {preview.state === 'JOINED' ? (
              <Button
                accessibilityLabel='View event'
                onPress={() =>
                  router.replace(`/event/${preview.event.eventId}`)
                }
              >
                View event
              </Button>
            ) : (
              <>
                <Text>
                  Accepting joins this event with a Pending RSVP. You can
                  respond after joining.
                </Text>
                <Button
                  accessibilityLabel='Accept invitation'
                  disabled={busy}
                  onPress={() => void acceptInvitation()}
                >
                  {busy ? 'Accepting…' : 'Accept invitation'}
                </Button>
              </>
            )}
          </>
        )}
        {message && <Text accessibilityRole='alert'>{message}</Text>}
      </View>
    </SafeAreaView>
  );
}
