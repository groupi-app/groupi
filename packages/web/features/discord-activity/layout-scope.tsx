'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/** Discord authenticates inside the iframe using the SDK, independently of the main web app. */
export function DiscordActivityLayoutScope({
  children,
  site,
}: {
  children: ReactNode;
  site: ReactNode;
}) {
  return usePathname() === '/discord-activity' ? children : site;
}
