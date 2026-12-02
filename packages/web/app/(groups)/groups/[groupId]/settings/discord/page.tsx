'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

export default function Page() {
  const { groupId } = useParams<{ groupId: string }>();
  const router = useRouter();
  const destination = `/groups/${groupId}/settings/addons#group-discord-heading`;

  useEffect(() => {
    router.replace(destination);
  }, [destination, router]);

  return (
    <Link
      href={destination}
      className='inline-block py-8 text-primary underline'
    >
      Open Discord settings
    </Link>
  );
}
