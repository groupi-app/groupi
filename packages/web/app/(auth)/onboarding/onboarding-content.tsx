'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useMutation, useQuery } from 'convex/react';
import { toast } from 'sonner';
import { useUsernameAvailability } from '@groupi/shared/hooks';
import { getSafeInternalRedirect } from '@/lib/urls';
import {
  HostedBrand,
  hostedInteractionId,
} from '@/features/authorization/hosted-brand';

import { api } from '@/convex/_generated/api';

export function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = getSafeInternalRedirect(searchParams.get('redirect'));
  const hostedInteraction = hostedInteractionId(redirectTo);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [displayNameInitialized, setDisplayNameInitialized] = useState(false);
  const [pronouns, setPronouns] = useState('');
  const [bio, setBio] = useState('');
  const [loading, setLoading] = useState(false);
  const availability = useUsernameAvailability(
    api.users.queries.checkUsernameAvailability,
    username
  );

  // Fetch current user to get OAuth name for default display name
  const currentUser = useQuery(api.auth.queries.getCurrentUser, {});

  // Pre-populate display name from OAuth provider's name (Google/Discord)
  useEffect(() => {
    if (currentUser?.name && !displayNameInitialized) {
      setDisplayName(currentUser.name);
      setDisplayNameInitialized(true);
    }
  }, [currentUser, displayNameInitialized]);

  // Convex mutations
  const completeOnboarding = useMutation(
    api.users.mutations.completeOnboarding
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const { username: normalized, canSubmit } = availability;
    if (loading || !normalized || !canSubmit) return;

    setLoading(true);

    try {
      await completeOnboarding({
        username: normalized,
        displayName: hostedInteraction
          ? normalized
          : displayName.trim() || undefined,
        pronouns: hostedInteraction ? undefined : pronouns.trim() || undefined,
        bio: hostedInteraction ? undefined : bio.trim() || undefined,
      });

      toast.success(
        hostedInteraction ? 'Username saved.' : 'Welcome to Groupi!'
      );
      router.push(redirectTo);
    } catch (error) {
      if (!availability.handleSaveError(error, normalized)) {
        toast.error('Could not complete setup. Try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='container py-24'>
      <div className='flex justify-center'>
        <Card className='w-full max-w-md'>
          {hostedInteraction ? (
            <HostedBrand interactionId={hostedInteraction} />
          ) : null}
          <CardHeader>
            <CardTitle>
              {hostedInteraction
                ? 'Choose a pseudonymous username'
                : 'Welcome to Groupi!'}
            </CardTitle>
            <CardDescription>
              {hostedInteraction ? (
                'Only a username is needed. Community applications are completed separately.'
              ) : (
                <>
                  Let&apos;s set up your profile. You can always change these
                  later.
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className='space-y-4'>
              {/* Username Field */}
              <div>
                <Label htmlFor='username'>Username *</Label>
                <Input
                  id='username'
                  type='text'
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder='Choose a username'
                  required
                  disabled={loading}
                  className='mt-1'
                  autoCapitalize='none'
                  aria-invalid={!!availability.error}
                  aria-describedby='username-feedback'
                />
                <p
                  id='username-feedback'
                  aria-live='polite'
                  className={
                    availability.error
                      ? 'text-sm text-error mt-1'
                      : 'text-sm text-muted-foreground mt-1'
                  }
                >
                  {availability.feedback}
                </p>
              </div>

              {!hostedInteraction ? (
                <>
                  {/* Display Name Field */}
                  <div>
                    <Label htmlFor='displayName'>Display Name</Label>
                    <Input
                      id='displayName'
                      type='text'
                      value={displayName}
                      onChange={e => setDisplayName(e.target.value)}
                      placeholder='Your display name (optional)'
                      disabled={loading}
                    />
                    <p className='text-sm text-muted-foreground mt-1'>
                      This is how your name will appear to others
                    </p>
                  </div>

                  {/* Pronouns Field */}
                  <div>
                    <Label htmlFor='pronouns'>Pronouns</Label>
                    <Input
                      id='pronouns'
                      type='text'
                      value={pronouns}
                      onChange={e => setPronouns(e.target.value)}
                      placeholder='e.g., she/her, he/him, they/them'
                      disabled={loading}
                    />
                    <p className='text-sm text-muted-foreground mt-1'>
                      Optional - helps others refer to you correctly
                    </p>
                  </div>

                  {/* Bio Field */}
                  <div>
                    <Label htmlFor='bio'>Bio</Label>
                    <Textarea
                      id='bio'
                      value={bio}
                      onChange={e => setBio(e.target.value)}
                      placeholder='Tell us about yourself...'
                      rows={3}
                      disabled={loading}
                      className='resize-none'
                    />
                    <p className='text-sm text-muted-foreground mt-1'>
                      Optional - share a bit about yourself
                    </p>
                  </div>
                </>
              ) : null}
              <Button
                type='submit'
                className='w-full'
                isLoading={loading}
                loadingText='Setting up...'
                disabled={loading || !availability.canSubmit}
              >
                Complete Setup
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
