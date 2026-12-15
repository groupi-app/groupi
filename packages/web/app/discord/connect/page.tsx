'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { DiscordEventListConnect } from '@/features/discord';

function Content() {
  const params = useSearchParams();
  const state = params.get('state') ?? '';
  const command = params.get('command');
  return (
    <DiscordEventListConnect
      key={state}
      state={state}
      oauthError={params.has('error')}
      command={
        command === 'rsvp' || command === 'invite' || command === 'availability'
          ? command
          : 'list'
      }
    />
  );
}

export default function DiscordConnectPage() {
  return (
    <Suspense>
      <Content />
    </Suspense>
  );
}
