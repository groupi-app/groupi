'use client';

import type { Id } from '@/convex/_generated/dataModel';
import { useGroup } from '@/hooks/convex/use-groups';
import { GroupDiscordSettings } from '@/components/organisms/group-discord-settings';

export function GroupDiscordManagement({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  if (!group?.canManageMembers) return null;

  return (
    <section
      aria-labelledby='group-discord-heading'
      className='flex flex-col gap-4'
    >
      <h2
        id='group-discord-heading'
        className='scroll-mt-24 font-heading text-xl font-semibold'
      >
        Discord
      </h2>
      <GroupDiscordSettings groupId={groupId} />
    </section>
  );
}
