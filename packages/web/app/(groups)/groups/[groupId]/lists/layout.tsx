'use client';
import type { ReactNode } from 'react';
import { useRouteAuth } from '@/hooks/convex/use-route-auth';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
export default function ListLayout({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useRouteAuth();
  const path = usePathname();
  if (isLoading) return <p role='status'>Loading…</p>;
  if (!isAuthenticated)
    return (
      <main className='p-6'>
        <Link
          className='text-primary underline'
          href={`/sign-in?redirect=${encodeURIComponent(path)}`}
        >
          Sign in or sign up to use Group lists
        </Link>
      </main>
    );
  return children;
}
