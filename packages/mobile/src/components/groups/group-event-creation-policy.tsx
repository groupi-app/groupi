import { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';

export function GroupEventCreationPolicy({
  groupId,
}: {
  groupId: Id<'groups'>;
}) {
  const context = useQuery(api.groupEvents.queries.getCreationContext, {
    groupId,
  });
  const save = useMutation(api.groupEvents.mutations.setCreationPolicy);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function changePolicy(policy: 'MANAGERS' | 'MEMBERS') {
    if (busy || !context?.canManagePolicy || policy === context.policy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await save({ groupId, policy });
      setMessage('Creation policy saved.');
    } catch {
      setError(
        'Could not save creation policy. Check your Group ownership and try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (!context?.canManagePolicy) return null;
  return (
    <View className='gap-3 rounded-card border border-border p-3'>
      <Text
        accessibilityRole='header'
        className='font-semibold text-foreground'
      >
        Who can create Group Events?
      </Text>
      <Text className='text-muted-foreground'>
        Choosing All members lets members create Group Events after completing
        required onboarding.
      </Text>
      <View
        accessibilityRole='radiogroup'
        accessibilityLabel='Who can create Group Events?'
        className='gap-3'
      >
        {(['MANAGERS', 'MEMBERS'] as const).map(policy => (
          <Button
            key={policy}
            accessibilityLabel={
              policy === 'MANAGERS'
                ? 'Managers only can create Group Events'
                : 'All members can create Group Events'
            }
            accessibilityRole='radio'
            role='radio'
            accessibilityState={{
              checked: context.policy === policy,
              disabled: busy || context.policy === policy,
            }}
            disabled={busy || context.policy === policy}
            variant={context.policy === policy ? 'default' : 'outline'}
            onPress={() => changePolicy(policy)}
          >
            {policy === 'MANAGERS' ? 'Managers only' : 'All members'}
          </Button>
        ))}
      </View>
      {busy ? <Text accessibilityLiveRegion='polite'>Saving…</Text> : null}
      {message ? <Text accessibilityLiveRegion='polite'>{message}</Text> : null}
      {error ? (
        <Text accessibilityRole='alert' className='text-error'>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
