import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import { guestInvitationStatus } from '@groupi/shared/hooks';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';
import { LabeledInput } from '@/components/ui/labeled-input';
import { useEventHeader } from '@/hooks/use-events';
import {
  useGroupEventGuests,
  useSetGroupEventGuestPolicy,
  useSendGroupEventGuestInvitation,
  useRevokeGroupEventGuestInvitation,
  useRetryGroupEventGuestInvitation,
} from '@/hooks/use-group-event-guests';

export function GroupEventGuestSettingsScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const id = eventId as Id<'events'>;
  const header = useEventHeader(id);
  const allowed =
    header?.event.category === 'GROUP' && header.effectiveRole === 'ORGANIZER';
  return (
    <DetailScreenTemplate title='External guests'>
      {header === undefined ? (
        <Text>Loading Event…</Text>
      ) : allowed ? (
        <GroupEventGuestSettings eventId={id} />
      ) : (
        <Text>Guest settings are unavailable for this Event.</Text>
      )}
    </DetailScreenTemplate>
  );
}

export function GroupEventGuestSettings({
  eventId,
}: {
  eventId: Id<'events'>;
}) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const data = useGroupEventGuests({
    eventId,
    paginationOpts: { numItems: 20, cursor: cursors[cursors.length - 1] },
  });
  const policy = useSetGroupEventGuestPolicy();
  const send = useSendGroupEventGuestInvitation();
  const revoke = useRevokeGroupEventGuestInvitation();
  const retry = useRetryGroupEventGuestInvitation();
  const [email, setEmail] = useState('');
  const operation = useRef<{ email: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(success);
    } catch {
      setMessage(
        'The change could not be completed. Check your access and try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Text>Loading external guests…</Text>;

  function changePolicy() {
    if (!data) return;
    if (!data.enabled) {
      void run(
        () => policy({ eventId, enabled: true }),
        'External guests enabled.'
      );
      return;
    }
    Alert.alert(
      'Disable external guests?',
      'Pending guest invitations will stop working. Outside guests will lose participation in this Event if it is ongoing or upcoming. Current Group members keep their membership access. Enabling guests again requires fresh invitations.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disable',
          style: 'destructive',
          onPress: () =>
            void run(
              () =>
                policy({ eventId, enabled: false, confirmGuestRemoval: true }),
              'External guests disabled.'
            ),
        },
      ]
    );
  }

  return (
    <View className='gap-6 pt-4'>
      <Text className='text-muted-foreground'>
        Invite a named person to this Event. They verify their email and accept
        before participating.
      </Text>
      <Button
        variant='outline'
        disabled={busy}
        accessibilityLabel={
          data.enabled ? 'Disable external guests' : 'Allow external guests'
        }
        onPress={changePolicy}
      >
        {data.enabled ? 'Disable external guests' : 'Allow external guests'}
      </Button>
      {data.canInvite && (
        <View className='gap-3'>
          <LabeledInput
            label='Guest email'
            keyboardType='email-address'
            autoCapitalize='none'
            autoCorrect={false}
            autoComplete='email'
            value={email}
            onChangeText={setEmail}
            editable={!busy}
          />
          <Button
            disabled={busy || !email.trim()}
            onPress={() => {
              const normalized = email.trim().toLowerCase();
              if (!operation.current || operation.current.email !== normalized)
                operation.current = {
                  email: normalized,
                  id:
                    Date.now().toString(36) +
                    '-' +
                    Math.random().toString(36).slice(2),
                };
              const operationId = operation.current.id;
              void run(async () => {
                await send({ eventId, email: normalized, operationId });
                setEmail('');
                operation.current = null;
                setCursors([null]);
              }, 'Invitation queued for email delivery.');
            }}
          >
            Send invitation
          </Button>
        </View>
      )}
      {data.page.length === 0 && (
        <Text className='text-muted-foreground'>No guest invitations.</Text>
      )}
      {data.page.map(invite => (
        <View
          key={invite.inviteId}
          className='gap-3 border-b border-border pb-4'
        >
          <View>
            <Text className='font-semibold'>{invite.email}</Text>
            <Text className='text-muted-foreground'>
              {guestInvitationStatus(invite.status, invite.delivery)}
            </Text>
          </View>
          <View className='flex-row flex-wrap gap-2'>
            {invite.status === 'PENDING' && invite.delivery === 'FAILED' && (
              <Button
                variant='outline'
                disabled={busy}
                accessibilityLabel={'Retry invitation to ' + invite.email}
                onPress={() =>
                  void run(
                    () => retry({ eventId, inviteId: invite.inviteId }),
                    'Invitation queued for email delivery.'
                  )
                }
              >
                Retry email
              </Button>
            )}
            {(invite.status === 'PENDING' || invite.status === 'ACCEPTED') && (
              <Button
                variant='outline'
                disabled={busy}
                accessibilityLabel={'Revoke invitation for ' + invite.email}
                onPress={() =>
                  Alert.alert(
                    'Revoke guest invitation?',
                    'Revoke the invitation for ' +
                      invite.email +
                      '? This ends access that depends on this invitation. Completed Event history follows the existing history rules.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Revoke',
                        style: 'destructive',
                        onPress: () =>
                          void run(
                            () =>
                              revoke({ eventId, inviteId: invite.inviteId }),
                            'Guest invitation revoked.'
                          ),
                      },
                    ]
                  )
                }
              >
                Revoke
              </Button>
            )}
          </View>
        </View>
      ))}
      {(cursors.length > 1 || !data.isDone) && (
        <View className='flex-row gap-2'>
          <Button
            variant='outline'
            disabled={busy || cursors.length === 1}
            onPress={() => setCursors(previous => previous.slice(0, -1))}
          >
            Previous
          </Button>
          <Button
            variant='outline'
            disabled={busy || data.isDone}
            onPress={() =>
              setCursors(previous => [...previous, data.continueCursor])
            }
          >
            Next
          </Button>
        </View>
      )}
      {message && (
        <Text accessibilityRole='alert' accessibilityLiveRegion='polite'>
          {message}
        </Text>
      )}
    </View>
  );
}
