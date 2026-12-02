import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useMutation } from 'convex/react';
import { ConvexError } from 'convex/values';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { Input } from '@/components/ui/input';
import { useGroup } from '@/hooks/use-groups';

export function CreateGroupEventScreen({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  const create = useMutation(api.events.mutations.createEvent);
  const lock = useRef(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<Date | null>(null);
  const [picker, setPicker] = useState<'date' | 'time' | 'datetime' | null>(
    null
  );
  const [details, setDetails] = useState(false);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  async function submit() {
    if (!group?.canShareEvents || lock.current) return;
    if (!title.trim()) {
      setError('Enter an event name.');
      return;
    }
    if (date && date.getTime() <= Date.now()) {
      setError('Choose a date and time in the future, or clear the date.');
      return;
    }

    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await create({
        groupId,
        title: title.trim(),
        timezone,
        chosenDateTime: date?.toISOString(),
        location: location.trim() || undefined,
        description: description.trim() || undefined,
      });
      router.replace(`/event/${result.eventId}`);
    } catch (cause) {
      const data: unknown = cause instanceof ConvexError ? cause.data : null;
      const forbidden =
        typeof data === 'object' &&
        data !== null &&
        'code' in data &&
        data.code === 'FORBIDDEN';
      setError(
        forbidden
          ? 'You no longer have permission to share events with this group.'
          : 'Could not create the event. Please try again.'
      );
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <DetailScreenTemplate
      title='Create event'
      keyboardShouldPersistTaps='handled'
    >
      <View className='gap-5 py-5'>
        {group === undefined ? (
          <Text accessibilityLiveRegion='polite'>Loading group…</Text>
        ) : !group?.canShareEvents ? (
          <Text accessibilityRole='alert'>
            You don’t have permission to create events for this group.
          </Text>
        ) : (
          <>
            <Text className='text-muted-foreground'>
              Shared with{' '}
              <Text className='font-semibold text-foreground'>
                {group.name}
              </Text>
              . This won’t send invitations.
            </Text>
            <View className='gap-2'>
              <Text className='font-medium'>Event name</Text>
              <Input
                accessibilityLabel='Event name'
                value={title}
                onChangeText={setTitle}
                maxLength={200}
                editable={!saving}
              />
            </View>
            <View className='gap-2'>
              <Text className='font-medium'>Date and time (optional)</Text>
              {date && Platform.OS === 'android' ? (
                <View className='flex-row flex-wrap gap-2'>
                  <Button
                    variant='outline'
                    onPress={() => setPicker('date')}
                    disabled={saving}
                  >
                    {date.toLocaleDateString()}
                  </Button>
                  <Button
                    variant='outline'
                    onPress={() => setPicker('time')}
                    disabled={saving}
                  >
                    {date.toLocaleTimeString(undefined, {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Button>
                </View>
              ) : (
                <Button
                  variant='outline'
                  disabled={saving}
                  onPress={() => {
                    if (Platform.OS === 'ios') {
                      setDate(date ?? new Date(Date.now() + 60 * 60 * 1000));
                      setPicker(picker ? null : 'datetime');
                    } else {
                      setPicker('date');
                    }
                  }}
                >
                  {date
                    ? date.toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : 'Add date and time'}
                </Button>
              )}
              {picker && (
                <>
                  <DateTimePicker
                    key={picker}
                    value={date ?? new Date(Date.now() + 60 * 60 * 1000)}
                    mode={picker}
                    minimumDate={picker === 'time' ? undefined : new Date()}
                    onChange={(event, selection) => {
                      if (Platform.OS === 'android') setPicker(null);
                      if (event.type !== 'set' || !selection) return;
                      const next = new Date(
                        date ?? Date.now() + 60 * 60 * 1000
                      );
                      if (picker === 'date') {
                        next.setFullYear(
                          selection.getFullYear(),
                          selection.getMonth(),
                          selection.getDate()
                        );
                      } else if (picker === 'time') {
                        next.setHours(
                          selection.getHours(),
                          selection.getMinutes(),
                          0,
                          0
                        );
                      } else {
                        next.setTime(selection.getTime());
                      }
                      setDate(next);
                      if (picker === 'date' && !date) setPicker('time');
                    }}
                  />
                  {Platform.OS === 'ios' && (
                    <Button variant='ghost' onPress={() => setPicker(null)}>
                      Done
                    </Button>
                  )}
                </>
              )}
              {date && (
                <Button
                  variant='ghost'
                  disabled={saving}
                  onPress={() => {
                    setDate(null);
                    setPicker(null);
                  }}
                >
                  Clear date
                </Button>
              )}
              <Text className='text-sm text-muted-foreground'>
                Local time: {timezone}. Leave blank to decide later.
              </Text>
            </View>
            <Button
              variant='outline'
              accessibilityState={{ expanded: details }}
              onPress={() => setDetails(!details)}
              disabled={saving}
            >
              {details
                ? 'Hide optional details'
                : 'Add location or description'}
            </Button>
            {details && (
              <View className='gap-3'>
                <View className='gap-2'>
                  <Text className='font-medium'>Location</Text>
                  <Input
                    accessibilityLabel='Location'
                    value={location}
                    onChangeText={setLocation}
                    maxLength={500}
                    editable={!saving}
                  />
                </View>
                <View className='gap-2'>
                  <Text className='font-medium'>Description</Text>
                  <Input
                    accessibilityLabel='Description'
                    value={description}
                    onChangeText={setDescription}
                    maxLength={5000}
                    multiline
                    editable={!saving}
                  />
                </View>
              </View>
            )}
            {error !== '' && (
              <Text accessibilityRole='alert' className='text-destructive'>
                {error}
              </Text>
            )}
            <Button
              onPress={submit}
              disabled={picker !== null}
              isLoading={saving}
              loadingText='Creating event…'
            >
              Create event
            </Button>
          </>
        )}
      </View>
    </DetailScreenTemplate>
  );
}
