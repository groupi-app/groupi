'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRouteAuth } from '@/hooks/convex/use-route-auth';
import type { Id } from '@/convex/_generated/dataModel';
import { GroupMemberRoster } from '@/components/organisms/group-member-roster';
import { Button } from '@/components/ui/button';
import { useGroup } from '@/hooks/convex/use-groups';

export default function GroupMembersPage() {
  const { groupId } = useParams<{ groupId: Id<'groups'> }>();
  const { isAuthenticated, isLoading } = useRouteAuth();
  const groupHref = `/groups/${groupId}`;
  if (isLoading) return <p role='status'>Loading members…</p>;
  return (
    <main className='mx-auto max-w-4xl space-y-5 px-4 py-8'>
      <Link href={groupHref} className='text-sm text-primary underline'>
        Back to group
      </Link>
      <h1 className='font-heading text-3xl font-semibold'>Members</h1>
      {!isAuthenticated ? (
        <Button asChild>
          <Link
            href={`/sign-in?redirect=${encodeURIComponent(`${groupHref}/members`)}`}
          >
            Sign in to see members
          </Link>
        </Button>
      ) : (
        <AuthenticatedRoster groupId={groupId} />
      )}
    </main>
  );
}

function AuthenticatedRoster({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  if (group === undefined) return <p role='status'>Loading members…</p>;
  if (!group) return <p>Group members are unavailable.</p>;
  if (
    group.joiningQuestionnaire?.canAccessMemberContent === false &&
    !group.canManageMembers
  )
    return (
      <Button asChild>
        <Link href={`/groups/${groupId}/questionnaire`}>Finish onboarding</Link>
      </Button>
    );
  return <GroupMemberRoster groupId={groupId} readOnly />;
}
