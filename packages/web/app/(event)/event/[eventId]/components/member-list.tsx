'use client';

import MemberIcon from '@/components/member-icon';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Doc } from '@/convex/_generated/dataModel';
import { User } from '@/convex/types';
import { useEventAttendeesData } from '@/hooks/convex';
import {
  canInviteMembers,
  canViewAttendeeList,
  type EventPermissions,
} from '@/lib/event-permissions';

type Membership = Doc<'memberships'> & {
  person:
    | (Doc<'persons'> & {
        user: User;
      })
    | null;
};

type MemberListDataType = NonNullable<ReturnType<typeof useEventAttendeesData>>;

interface MemberListProps {
  data: MemberListDataType;
  permissions?: EventPermissions;
}

export function MemberList({ data, permissions }: MemberListProps) {
  const eventId = data.event._id as string;

  const ref = useRef<HTMLDivElement>(null);
  const [visibleIcons, setVisibleIcons] = useState(100);
  const pathname = usePathname();

  useLayoutEffect(() => {
    function checkOverflow() {
      if (ref.current) {
        const { clientWidth } = ref.current;
        const iconWidth = 40;
        const iconsCount = Math.floor(clientWidth / iconWidth);
        setVisibleIcons(iconsCount);
      }
    }

    checkOverflow();
    window.addEventListener('resize', checkOverflow);

    return () => {
      window.removeEventListener('resize', checkOverflow);
    };
  }, [pathname]);

  const { event, userMembership, userId } = data;
  const members = event.memberships;
  const userRole = data.effectiveRole ?? userMembership?.role;
  const eventDateTime = event.chosenDateTime
    ? new Date(event.chosenDateTime)
    : null;

  const showInvite = permissions && canInviteMembers(userRole, permissions);
  const showAttendeeLinks =
    !permissions || canViewAttendeeList(userRole, permissions);

  const container = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
      },
    },
  };

  const item = {
    hidden: { opacity: 0, x: 15 },
    show: { opacity: 1, x: 0 },
  };

  const sortByRole = (a: Membership, b: Membership) => {
    return (
      (b.role === 'ORGANIZER' ? 3 : b.role === 'MODERATOR' ? 2 : 1) -
        (a.role === 'ORGANIZER' ? 3 : a.role === 'MODERATOR' ? 2 : 1) ||
      (a.person?.user?.name || a.person?.user?.email || '').localeCompare(
        b.person?.user?.name || b.person?.user?.email || ''
      )
    );
  };

  return (
    <div>
      <div className='flex items-center gap-2'>
        <h2 className='text-xl font-heading font-medium'>Attendees</h2>
        <div className='rounded-full p-[.3rem] flex items-center justify-center text-xs bg-muted text-muted-foreground text-center'>
          <span>{members.length}</span>
        </div>
        {showInvite && (
          <Link href={`/event/${eventId}/invite`}>
            <Button className='flex items-center gap-1' size='sm'>
              <Icons.invite className='size-4' />
              <span>Invite</span>
            </Button>
          </Link>
        )}
      </div>
      <motion.div
        variants={container}
        initial='hidden'
        animate='show'
        ref={ref}
        className='flex items-center p-2 -space-x-2 h-[54px] overflow-hidden'
      >
        <LayoutGroup>
          <AnimatePresence>
            {members
              .sort(sortByRole)
              .map((membership: Membership, i: number) => {
                return i < visibleIcons - 1 ? (
                  <MemberIcon
                    userId={userId}
                    userRole={userRole}
                    member={membership}
                    key={membership._id}
                    itemKey={membership._id}
                    align={i === 0 ? 'start' : 'center'}
                    eventDateTime={eventDateTime}
                  />
                ) : (
                  i === visibleIcons - 1 && showAttendeeLinks && (
                    <motion.div variants={item} layout key={i}>
                      <Link href={`${pathname}/attendees`}>
                        <Button className='rounded-full z-top' key={i}>
                          +{members.length - visibleIcons + 1}
                        </Button>
                      </Link>
                    </motion.div>
                  )
                );
              })}
          </AnimatePresence>
        </LayoutGroup>
      </motion.div>
      {showAttendeeLinks && (
        <Link href={`${pathname}/attendees`}>
          <span className='rounded-full z-top text-primary hover:underline'>
            View All
          </span>
        </Link>
      )}
    </div>
  );
}
