'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { Doc } from '../../../../../../../convex/_generated/dataModel';
import { User } from '@/convex/types';
import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { Icons } from '@/components/icons';
import {
  MemberAction,
  MemberActionDialog,
} from '@/components/member-action-dialog';
import MemberIcon from '@/components/member-icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import {
  GroupEventOrganizerRemoval,
  GroupEventOrganizerOfferAction,
} from '@/features/group-events';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export function AttendeeSlate({
  userId,
  userRole,
  member,
  itemKey,
  eventDateTime,
  isGroupEvent = false,
}: {
  userId: string;
  userRole: string;
  member: Doc<'memberships'> & {
    person:
      | (Doc<'persons'> & {
          user: User;
        })
      | null;
    availabilities: Array<
      Doc<'availabilities'> & {
        potentialDateTime: Doc<'potentialDateTimes'> | null;
      }
    >;
  };
  itemKey: string;
  eventDateTime: Date | null;
  isGroupEvent?: boolean;
}) {
  const [dialogAction, setDialogAction] = useState(MemberAction.KICK);

  const [availabilitiesOpen, setAvailabilitiesOpen] = useState(false);

  const fullName =
    member.person?.user?.name || member.person?.user?.email || '';

  const isMe = userId === member.person?._id;

  const canKick =
    !isMe &&
    ((userRole === 'MODERATOR' && member.role === 'ATTENDEE') ||
      userRole === 'ORGANIZER');

  const canPromote = !isMe && userRole === 'ORGANIZER';

  const dateNotSelected = eventDateTime === null;

  return (
    <Dialog>
      <div>
        <div className='grid grid-cols-2 md:grid-cols-4 gap-2 py-2 items-center'>
          <div className='flex items-center gap-2'>
            <MemberIcon
              itemKey={itemKey}
              member={member}
              userId={userId}
              userRole={userRole}
              className=''
              align='start'
              eventDateTime={eventDateTime}
            />
            <div>
              <div className='text-lg'>{fullName}</div>
              {member.person?.user?.username && (
                <div className='text-sm text-muted-foreground'>
                  @{member.person.user.username}
                </div>
              )}
            </div>
          </div>
          <div className='flex items-center text-muted-foreground gap-1'>
            {member.role === 'ORGANIZER' && <Icons.crown />}
            {member.role === 'MODERATOR' && <Icons.shield />}
            {member.role === 'ATTENDEE' && <Icons.account />}
            <div>{member.role}</div>
          </div>{' '}
          {dateNotSelected ? (
            <Button
              className='flex items-center gap-1 w-max'
              onClick={() => setAvailabilitiesOpen(!availabilitiesOpen)}
              variant='ghost'
            >
              <span>Availability</span>
              {availabilitiesOpen ? (
                <Icons.up className='size-4' />
              ) : (
                <Icons.down className='size-4' />
              )}
            </Button>
          ) : (
            <div>
              <div className='flex items-center gap-1 text-muted-foreground'>
                <span>RSVP: </span>
                {member.rsvpStatus === 'YES' && (
                  <Icons.check className='text-success' />
                )}
                {member.rsvpStatus === 'MAYBE' && (
                  <span className='font-semibold w-6 text-xl text-warning text-center'>
                    ?
                  </span>
                )}
                {member.rsvpStatus === 'NO' && (
                  <Icons.close className='text-error' />
                )}
                <span className='text-foreground'>{member.rsvpStatus}</span>
              </div>
              {member.rsvpNote && (
                <p className='text-muted-foreground text-xs mt-0.5 italic'>
                  {member.rsvpNote}
                </p>
              )}
            </div>
          )}
          <div className='flex items-center gap-1'>
            {isGroupEvent && member.role === 'ORGANIZER' && !isMe && (
              <GroupEventOrganizerRemoval
                eventId={member.eventId}
                personId={member.personId}
                name={fullName || 'Event member'}
              />
            )}
            {isGroupEvent &&
              member.groupMembershipId &&
              member.role !== 'ORGANIZER' && (
                <GroupEventOrganizerOfferAction
                  eventId={member.eventId}
                  recipientId={member.personId}
                  name={fullName || 'Event member'}
                />
              )}
            {!isMe && canPromote && member.role === 'ATTENDEE' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <DialogTrigger asChild>
                    <Button
                      onClick={() => {
                        setDialogAction(MemberAction.PROMOTE);
                      }}
                      size='icon'
                      variant='outline'
                    >
                      <Icons.shield />
                    </Button>
                  </DialogTrigger>
                </TooltipTrigger>
                <TooltipContent>Promote</TooltipContent>
              </Tooltip>
            )}
            {!isMe && canPromote && member.role === 'MODERATOR' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <DialogTrigger asChild>
                    <Button
                      onClick={() => {
                        setDialogAction(MemberAction.DEMOTE);
                      }}
                      aria-label='Demote attendee'
                      size='icon'
                      variant='destructive-ghost'
                    >
                      <Icons.shieldOff aria-hidden='true' />
                    </Button>
                  </DialogTrigger>
                </TooltipTrigger>
                <TooltipContent>Demote</TooltipContent>
              </Tooltip>
            )}
            {!isMe && canKick && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <DialogTrigger asChild>
                    <Button
                      onClick={() => {
                        setDialogAction(MemberAction.KICK);
                      }}
                      aria-label='Remove attendee'
                      size='icon'
                      variant='destructive-ghost'
                    >
                      <Icons.kick />
                    </Button>
                  </DialogTrigger>
                </TooltipTrigger>
                <TooltipContent>Kick</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
        <AnimatePresence>
          {dateNotSelected && availabilitiesOpen && (
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: 'auto' }}
              exit={{ height: 0 }}
              transition={{ duration: 0.25 }}
              className='flex flex-col gap-2 overflow-hidden'
            >
              {member.availabilities && member.availabilities.length > 0 ? (
                member.availabilities
                  .filter(a => a.potentialDateTime !== null)
                  .sort(
                    (a, b) =>
                      new Date(a.potentialDateTime!.dateTime).getTime() -
                      new Date(b.potentialDateTime!.dateTime).getTime()
                  )
                  .map((availability, i) => {
                    const dateTime = new Date(
                      availability.potentialDateTime!.dateTime
                    );
                    return (
                      <div
                        key={i}
                        className={cn(
                          'flex items-center gap-8 p-2',
                          i % 2 == 0 ? 'bg-muted' : ''
                        )}
                      >
                        <div className='flex flex-col'>
                          <h1 className='font-heading'>
                            {dateTime.toLocaleDateString([], {
                              weekday: 'short',
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                            })}
                          </h1>
                          <span className='text-sm text-muted-foreground'>
                            {dateTime.toLocaleTimeString([], {
                              timeStyle: 'short',
                            })}
                          </span>
                        </div>
                        <div className='flex items-center gap-1'>
                          {isGroupEvent &&
                            member.role === 'ORGANIZER' &&
                            !isMe && (
                              <GroupEventOrganizerRemoval
                                eventId={member.eventId}
                                personId={member.personId}
                                name={fullName || 'Event member'}
                              />
                            )}
                          {availability.status === 'YES' && (
                            <Icons.check className='size-6 text-success' />
                          )}
                          {availability.status === 'MAYBE' && (
                            <span className='font-semibold w-6 text-xl text-warning text-center'>
                              ?
                            </span>
                          )}
                          {availability.status === 'NO' && (
                            <Icons.close className='size-6 text-error' />
                          )}
                          <span>{availability.status}</span>
                        </div>
                      </div>
                    );
                  })
              ) : (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.33 }}
                  className='p-2'
                >
                  Availability Pending...
                </motion.p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <MemberActionDialog action={dialogAction} member={member} />
    </Dialog>
  );
}
