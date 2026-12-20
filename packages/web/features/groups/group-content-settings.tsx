'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { Id } from '@/convex/_generated/dataModel';
import { GroupForms } from '@/components/organisms/group-forms';
import { GroupLists } from '@/components/organisms/group-lists';
import { GroupPolls } from '@/components/organisms/group-polls';
import { useGroup } from '@/hooks/convex/use-groups';
import { GroupSettingsPanel } from './group-settings-panel';

const sections = [
  { id: 'forms', label: 'Forms', Collection: GroupForms },
  { id: 'lists', label: 'Lists', Collection: GroupLists },
  { id: 'polls', label: 'Polls', Collection: GroupPolls },
] as const;

export function GroupContentSettings({ groupId }: { groupId: Id<'groups'> }) {
  const allowed = useGroup(groupId)?.canManageMembers === true;

  useEffect(() => {
    if (!allowed) return;
    const section = sections.find(
      ({ id }) => window.location.hash === `#${id}`
    );
    if (section) document.getElementById(section.id)?.scrollIntoView();
  }, [allowed]);

  if (!allowed) return null;

  return (
    <GroupSettingsPanel title='Content settings'>
      {sections.map(({ id, label, Collection }) => (
        <section
          key={id}
          id={id}
          aria-labelledby={`${id}-heading`}
          className='max-w-2xl scroll-mt-24 space-y-3 [&_label]:block'
        >
          <h2
            id={`${id}-heading`}
            className='font-heading text-xl font-semibold'
          >
            {label}
          </h2>
          <Collection groupId={groupId} settings />
        </section>
      ))}
    </GroupSettingsPanel>
  );
}

export function LegacyGroupContentIndex({
  kind,
}: {
  kind: (typeof sections)[number]['id'];
}) {
  const { groupId } = useParams<{ groupId: Id<'groups'> }>();
  const group = useGroup(groupId);
  const router = useRouter();
  const groupPath = `/groups/${groupId}`;
  const destination =
    group === undefined
      ? undefined
      : group?.canManageMembers
        ? `${groupPath}/settings/content#${kind}`
        : groupPath;

  useEffect(() => {
    if (destination) router.replace(destination);
  }, [destination, router]);

  return destination ? (
    <Link href={destination} className='text-primary underline'>
      {group?.canManageMembers ? 'Open Content settings' : 'Return to Group'}
    </Link>
  ) : (
    <p role='status'>Loading Group…</p>
  );
}
