import { getEventMembershipForPerson, hasEventRoleForPerson } from '../auth';
import { ConvexError } from 'convex/values';
import type { Id, Doc } from '../_generated/dataModel';
import type { QueryCtx, MutationCtx } from '../_generated/server';
import { resolveEventPermissions } from '../auth';
export function attendanceError(
  code: 'VALIDATION_ERROR' | 'FORBIDDEN' | 'NOT_FOUND',
  message: string
): never {
  throw new ConvexError({ code, message });
}
export async function eventAuthorityViewer(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  const event = await ctx.db.get(eventId);
  if (!event)
    attendanceError('FORBIDDEN', 'You are not a member of this event');
  const membership = await getEventMembershipForPerson(ctx, eventId, personId);
  const organizer = await hasEventRoleForPerson(
    ctx,
    eventId,
    personId,
    'ORGANIZER'
  );
  const role = organizer ? 'ORGANIZER' : membership?.role;
  if (!role) attendanceError('FORBIDDEN', 'You are not a member of this event');
  return {
    event,
    membership,
    role,
    personId,
    canViewAttendance: canViewAttendance(event, { role }),
  };
}

export async function eventViewer(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  const viewer = await eventAuthorityViewer(ctx, eventId, personId);
  if (!viewer.membership)
    attendanceError('FORBIDDEN', 'Event participation required');
  return { ...viewer, membership: viewer.membership };
}
export function canViewAttendance(
  event: Doc<'events'>,
  viewer: Pick<Doc<'memberships'>, 'role'>
) {
  const ranks = { EVERYONE: 1, ATTENDEE: 1, MODERATOR: 2, ORGANIZER: 3 };
  return (
    ranks[viewer.role] >= ranks[resolveEventPermissions(event).viewAttendeeList]
  );
}
export function requireAttendanceVisibility(viewer: {
  canViewAttendance: boolean;
}) {
  if (!viewer.canViewAttendance)
    attendanceError(
      'FORBIDDEN',
      'You do not have permission to view the attendee list'
    );
}
export function canReadResponseNote(
  viewer: Pick<Doc<'memberships'>, 'role' | 'personId'>,
  author: Doc<'memberships'>
) {
  return (
    viewer.personId === author.personId ||
    viewer.role === 'ORGANIZER' ||
    viewer.role === 'MODERATOR'
  );
}
export function privateNote(
  note: string | undefined,
  viewer: Pick<Doc<'memberships'>, 'role' | 'personId'>,
  author: Doc<'memberships'>
) {
  return canReadResponseNote(viewer, author) ? note : undefined;
}
