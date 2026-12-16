import { useState, useRef } from 'react';
import { useMutation } from 'convex/react';

import { Text } from '@/components/ui/text';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@groupi/shared/platform';
import { useUsernameAvailability } from '@groupi/shared/hooks';
import { normalizeUsername } from '@groupi/shared/utils';
import { api } from 'convex/_generated/api';

interface UsernameSectionProps {
  currentUsername: string | null;
}

export function UsernameSection({ currentUsername }: UsernameSectionProps) {
  const [username, setUsername] = useState(currentUsername ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const originalUsername = useRef(currentUsername);
  const availability = useUsernameAvailability(
    api.users.queries.checkUsernameAvailability,
    username,
    originalUsername.current
  );
  const updateProfile = useMutation(api.users.mutations.updateUserProfile);
  const hasChanges =
    (availability.username ?? username) !==
    normalizeUsername(originalUsername.current ?? '');

  async function handleSave() {
    const { username: normalized, canSubmit } = availability;
    if (!normalized || !hasChanges || !canSubmit || isSaving) return;
    setIsSaving(true);
    try {
      await updateProfile({ username: normalized });
      originalUsername.current = normalized;
      setUsername(normalized);
      toast.success('Username updated');
    } catch (error) {
      if (!availability.handleSaveError(error, normalized)) {
        toast.error('Could not save username. Try again.');
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account Information</CardTitle>
      </CardHeader>
      <CardContent className='gap-3'>
        <Text variant='small' className='font-medium'>
          Username
        </Text>
        <Input
          value={username}
          onChangeText={setUsername}
          placeholder='Enter username'
          accessibilityLabel='Username'
          editable={!isSaving}
          autoCapitalize='none'
          autoCorrect={false}
        />
        <Text
          accessibilityLiveRegion='polite'
          className={
            availability.error
              ? 'text-sm text-text-error'
              : 'text-sm text-muted-foreground'
          }
        >
          {availability.feedback}
        </Text>
        {hasChanges && (
          <Button
            onPress={handleSave}
            disabled={!availability.canSubmit || isSaving}
            isLoading={isSaving}
            loadingText='Saving...'
          >
            Save Username
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
