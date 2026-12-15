'use client';

import { NotificationWidget } from '@/components/notification-widget';

export default function NotificationsPage() {
  return (
    <main className='mx-auto w-full max-w-2xl px-4 py-6'>
      <h1 className='mb-4 text-2xl font-bold'>Notifications</h1>
      <NotificationWidget maxHeight='70dvh' />
    </main>
  );
}
