'use client';

import type { Id } from '@/convex/_generated/dataModel';
import { useGroup } from '@/hooks/convex/use-groups';
import { GroupDiscordManagement } from './group-discord-settings';
import { GroupSettingsPanel } from './group-settings-panel';

export function GroupAddonsSettings({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  if (!group?.canManageMembers) return null;

  return (
    <GroupSettingsPanel title='Add-ons'>
      <GroupDiscordManagement groupId={groupId} />
    </GroupSettingsPanel>
  );
}
