'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { DiscordEventListConnect } from '@/features/discord';

function Content() {
  const state = useSearchParams().get('state') ?? '';
  return <DiscordEventListConnect key={state} state={state} />;
}

export default function DiscordConnectPage() {
  return (
    <Suspense>
      <Content />
    </Suspense>
  );
}
