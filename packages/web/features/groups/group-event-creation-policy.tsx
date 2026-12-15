'use client';

import { useId, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

export function GroupEventCreationPolicy({
  groupId,
}: {
  groupId: Id<'groups'>;
}) {
  const context = useQuery(api.groupEvents.queries.getCreationContext, {
    groupId,
  });
  const save = useMutation(api.groupEvents.mutations.setCreationPolicy);
  const selectId = useId();
  const [draft, setDraft] = useState<'MANAGERS' | 'MEMBERS' | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  if (!context?.canManagePolicy) return null;
  const policy = draft ?? context.policy;
  return (
    <form
      aria-label='Group Event creation policy'
      className='space-y-3 rounded-card border border-border p-4'
      onSubmit={async event => {
        event.preventDefault();
        if (busy || policy === context.policy) return;
        setBusy(true);
        setMessage('');
        setError('');
        try {
          await save({ groupId, policy });
          setDraft(null);
          setMessage('Creation policy saved.');
        } catch {
          setError(
            'Could not save creation policy. Check your Group ownership and try again.'
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>
        <Label
          htmlFor={selectId}
          className='font-heading text-lg font-semibold'
        >
          Who can create Group Events?
        </Label>
      </h2>
      <p id={`${selectId}-help`} className='text-sm text-muted-foreground'>
        Choosing All members lets members create Group Events after completing
        required onboarding.
      </p>
      <select
        id={selectId}
        aria-describedby={`${selectId}-help`}
        className='w-full rounded-input border border-input bg-background p-2 text-foreground'
        value={policy}
        disabled={busy}
        onChange={event => {
          if (
            event.target.value === 'MANAGERS' ||
            event.target.value === 'MEMBERS'
          )
            setDraft(event.target.value);
          setMessage('');
          setError('');
        }}
      >
        <option value='MANAGERS'>Managers only</option>
        <option value='MEMBERS'>All members</option>
      </select>
      <Button disabled={busy || policy === context.policy}>
        {busy ? 'Saving…' : 'Save creation policy'}
      </Button>
      {message && <p role='status'>{message}</p>}
      {error && (
        <p role='alert' className='text-error'>
          {error}
        </p>
      )}
    </form>
  );
}
