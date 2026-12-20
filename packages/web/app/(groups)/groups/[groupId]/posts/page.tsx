'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function GroupPostsPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/groups/${groupId}#posts`);
  }, [groupId, router]);
  return <p role='status'>Opening the Group feed…</p>;
}
