'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { useGroup } from '@/hooks/convex/use-groups';
import { useMyGroupInviteForGroup } from '@/hooks/convex/use-group-invitations';
import { useJoiningQuestionnaireAccess } from '@/hooks/convex/use-group-questionnaire';
import { GroupApplications } from './group-applications';
import { GroupInvitationCard } from './group-invitation-card';

// Mount only for authenticated viewers. The link itself grants no invitation.
export function GroupLandingInvitation({
  groupId,
  showApplicationHistory,
}: {
  groupId: Id<'groups'>;
  showApplicationHistory: boolean;
}) {
  const ownInvite = useMyGroupInviteForGroup(groupId);
  const ownGroup = useGroup(groupId);
  const questionnaireAccess = useJoiningQuestionnaireAccess({ groupId });
  const router = useRouter();

  if (ownInvite === undefined || ownGroup === undefined)
    return <p role='status'>Checking your Group access…</p>;

  const actionableInvite =
    ownInvite?.status === 'PENDING' && ownInvite.available;
  const memberUrl = `/groups/${groupId}`;
  const needsOnboarding = ownGroup?.joiningQuestionnaire?.requiresCompletion;
  return (
    <div className='flex flex-col gap-4'>
      {ownGroup ? (
        <Button asChild className='self-start'>
          <Link
            href={needsOnboarding ? `${memberUrl}/questionnaire` : memberUrl}
          >
            {needsOnboarding ? 'Finish onboarding' : 'Open Group'}
          </Link>
        </Button>
      ) : ownInvite ? (
        <GroupInvitationCard
          invitation={ownInvite}
          onOpenGroup={id => router.push(`/groups/${id}`)}
        />
      ) : null}
      <GroupApplications
        groupId={groupId}
        landing={{
          member: Boolean(ownGroup),
          invited: actionableInvite,
          showHistory: showApplicationHistory,
        }}
      />
      {!ownGroup && questionnaireAccess?.canRead && (
        <Link
          href={`${memberUrl}/questionnaire`}
          className='self-start text-primary underline'
        >
          Your saved questionnaire records
        </Link>
      )}
    </div>
  );
}
