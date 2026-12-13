import { View } from 'react-native';
import { useAction, useMutation, useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import {
  discordDmTypeLabels,
  discordDmTypes,
  useDiscordDmSettings,
} from '@groupi/shared/hooks';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { authClient } from '@/lib/auth-client';
import { getNativeAuthCallbackPath } from '@/lib/native-auth';

const discordDm = api.notifications.discordDm;

export function DiscordDmCard() {
  const settings = useQuery(discordDm.getSettings);
  const form = useDiscordDmSettings(settings, {
    test: useAction(discordDm.testDelivery),
    save: useMutation(discordDm.saveTypesForDelivery),
    disable: useMutation(discordDm.disableDelivery),
    async connect() {
      const { error } = await authClient.linkSocial({
        provider: 'discord',
        callbackURL: getNativeAuthCallbackPath('/settings/notifications'),
      });
      if (error) throw new Error(error.message);
    },
  });

  if (!settings) return null;
  return (
    <View className='gap-3 rounded-card border border-border bg-card p-4'>
      <Text className='text-lg font-bold' accessibilityRole='header'>
        Discord DMs
      </Text>
      <Text
        className='text-sm text-muted-foreground'
        accessibilityLiveRegion='polite'
      >
        {form.statusLabel}
      </Text>
      {form.account ? (
        <>
          {settings.accounts.length > 1 ? (
            <>
              <Text className='font-medium'>Discord account</Text>
              <View accessibilityRole='radiogroup' className='gap-2'>
                {settings.accounts.map(account => (
                  <Button
                    key={account.id}
                    accessibilityRole='radio'
                    accessibilityState={{
                      checked: form.account?.id === account.id,
                    }}
                    variant={
                      form.account?.id === account.id ? 'default' : 'outline'
                    }
                    disabled={form.busy}
                    onPress={() => form.chooseAccount(account.id)}
                  >
                    {account.discordUserId}
                  </Button>
                ))}
              </View>
            </>
          ) : (
            <Text className='text-sm text-muted-foreground'>
              Discord account {form.account.discordUserId}
            </Text>
          )}
          <Text className='font-medium'>Send a DM for</Text>
          {discordDmTypes.map(type => (
            <View
              className='flex-row items-center justify-between py-1'
              key={type}
            >
              <Text>{discordDmTypeLabels[type]}</Text>
              <Switch
                accessibilityLabel={discordDmTypeLabels[type]}
                checked={form.types.includes(type)}
                onCheckedChange={() => form.toggleType(type)}
                disabled={form.busy}
              />
            </View>
          ))}
          <Button
            disabled={form.busy || !form.types.length}
            onPress={() => void form.submit()}
          >
            {form.canSave
              ? 'Save Discord preferences'
              : form.status === 'failed' || form.status === 'paused'
                ? 'Retry test and enable'
                : 'Send test and enable'}
          </Button>
          {form.status !== 'off' && (
            <Button
              variant='outline'
              disabled={form.busy}
              onPress={() => void form.disable()}
            >
              Turn off Discord DMs
            </Button>
          )}
        </>
      ) : (
        <Button disabled={form.busy} onPress={() => void form.connect()}>
          Link Discord
        </Button>
      )}
      {form.error && <Text accessibilityRole='alert'>{form.error}</Text>}
    </View>
  );
}
