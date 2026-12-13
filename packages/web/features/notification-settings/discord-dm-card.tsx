'use client';

import { useAction, useMutation, useQuery } from 'convex/react';
import {
  discordDmTypeLabels,
  discordDmTypes,
  useDiscordDmSettings,
} from '@groupi/shared/hooks';
import { api } from '@/convex/_generated/api';
import { authClient } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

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
        callbackURL: '/settings/notifications',
      });
      if (error) throw new Error(error.message);
    },
  });

  if (!settings) return null;
  return (
    <Card className='mb-6'>
      <CardHeader>
        <CardTitle>Discord DMs</CardTitle>
        <p className='text-sm text-muted-foreground' role='status'>
          {form.statusLabel}
        </p>
      </CardHeader>
      <CardContent className='space-y-4'>
        {form.account ? (
          <>
            {settings.accounts.length > 1 ? (
              <div className='space-y-2'>
                <Label htmlFor='discord-dm-account'>Discord account</Label>
                <Select
                  value={form.account.id}
                  onValueChange={form.chooseAccount}
                  disabled={form.busy}
                >
                  <SelectTrigger id='discord-dm-account'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {settings.accounts.map(account => (
                      <SelectItem value={account.id} key={account.id}>
                        {account.discordUserId}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className='text-sm text-muted-foreground'>
                Discord account {form.account.discordUserId}
              </p>
            )}
            <fieldset className='space-y-2' disabled={form.busy}>
              <legend className='mb-2 font-medium'>Send a DM for</legend>
              <div className='grid gap-3 sm:grid-cols-2'>
                {discordDmTypes.map(type => (
                  <Label className='flex items-center gap-2' key={type}>
                    <Checkbox
                      checked={form.types.includes(type)}
                      onCheckedChange={() => form.toggleType(type)}
                    />
                    {discordDmTypeLabels[type]}
                  </Label>
                ))}
              </div>
            </fieldset>
            <div className='flex flex-wrap gap-2'>
              <Button
                type='button'
                disabled={form.busy || !form.types.length}
                onClick={() => void form.submit()}
              >
                {form.canSave
                  ? 'Save Discord preferences'
                  : form.status === 'failed' || form.status === 'paused'
                    ? 'Retry test and enable'
                    : 'Send test and enable'}
              </Button>
              {form.status !== 'off' && (
                <Button
                  type='button'
                  variant='outline'
                  disabled={form.busy}
                  onClick={() => void form.disable()}
                >
                  Turn off Discord DMs
                </Button>
              )}
            </div>
          </>
        ) : (
          <Button onClick={() => void form.connect()} disabled={form.busy}>
            Link Discord
          </Button>
        )}
        {form.error && <p role='alert'>{form.error}</p>}
      </CardContent>
    </Card>
  );
}
