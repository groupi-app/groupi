'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from 'convex/react';
import { ConvexError } from 'convex/values';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { FormPageTemplate } from '@/components/templates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useGroup } from '@/hooks/convex/use-groups';

export function CreateGroupEvent({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  const create = useMutation(api.events.mutations.createEvent);
  const router = useRouter();
  const lock = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!group?.canShareEvents || lock.current) return;
    const data = new FormData(event.currentTarget);
    const title = String(data.get('title') ?? '').trim();
    const start = String(data.get('start') ?? '');
    const date = start ? new Date(start) : null;
    if (!title) {
      setError('Enter an event name.');
      return;
    }
    if (
      date &&
      (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())
    ) {
      setError('Choose a date and time in the future, or leave it blank.');
      return;
    }

    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await create({
        groupId,
        title,
        timezone,
        chosenDateTime: date?.toISOString(),
        location: String(data.get('location') ?? '').trim() || undefined,
        description: String(data.get('description') ?? '').trim() || undefined,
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
    <FormPageTemplate
      title='Create event'
      backHref={`/groups/${groupId}`}
      backLabel='Back to group'
      maxWidth='sm'
    >
      {group === undefined ? (
        <p role='status'>Loading group…</p>
      ) : !group?.canShareEvents ? (
        <p role='alert'>
          You don’t have permission to create events for this group.
        </p>
      ) : (
        <form className='space-y-5' onSubmit={submit}>
          <p className='break-words text-sm text-muted-foreground'>
            Shared with{' '}
            <strong className='text-foreground'>{group.name}</strong>. This
            won’t send invitations.
          </p>
          <div className='grid gap-2'>
            <Label htmlFor='group-event-title'>Event name</Label>
            <Input
              id='group-event-title'
              name='title'
              required
              maxLength={200}
            />
          </div>
          <div className='grid gap-2'>
            <Label htmlFor='group-event-start'>Date and time (optional)</Label>
            <Input
              id='group-event-start'
              name='start'
              type='datetime-local'
              aria-describedby='group-event-time-help'
              className='min-w-0'
            />
            <p
              id='group-event-time-help'
              className='text-sm text-muted-foreground'
            >
              Local time: {timezone}. Leave blank to decide later.
            </p>
          </div>
          <details className='rounded-card border border-border px-4 py-3'>
            <summary className='cursor-pointer text-sm font-medium'>
              Add location or description
            </summary>
            <div className='mt-4 grid gap-4'>
              <div className='grid gap-2'>
                <Label htmlFor='group-event-location'>Location</Label>
                <Input
                  id='group-event-location'
                  name='location'
                  maxLength={500}
                />
              </div>
              <div className='grid gap-2'>
                <Label htmlFor='group-event-description'>Description</Label>
                <Textarea
                  id='group-event-description'
                  name='description'
                  maxLength={5000}
                />
              </div>
            </div>
          </details>
          {error && (
            <p role='alert' className='text-sm text-error'>
              {error}
            </p>
          )}
          <Button
            type='submit'
            className='w-full sm:w-auto'
            isLoading={saving}
            loadingText='Creating event…'
          >
            Create event
          </Button>
        </form>
      )}
    </FormPageTemplate>
  );
}
