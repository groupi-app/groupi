import {
  audienceOptionsArgs,
  audienceOptionsPage,
  audienceOptionsForPerson,
} from './settings';
import { settingsSnapshot, settingsForPerson } from './settings';
import {
  requireNoEventExclusion,
  isEventExcludedForPerson,
} from '../groups/exclusions';
import {
  eventLogisticsValidator,
  logisticsEventValidator,
} from './admissionContracts';
import {
  eventLogisticsForPerson,
  resolveAdmissionPolicy,
  discoveryEntryActionForPerson,
} from './admission';
import { eventDiscoveryReasons } from '../groupEventAudiences/access';
import { canAccessGroupMemberContent } from '../groups/contentAccess';
import { canDiscoverEventForPerson } from './management';
import { canViewAttendance, privateNote } from './attendance';
import { latestResponses } from '../availability/reads';
import { query, internalQuery } from '../_generated/server';
import { v } from 'convex/values';
import {
  getCurrentPerson,
  requireAuth,
  getPersonWithUser,
  resolveEventPermissions,
} from '../auth';
import { checkCanSendEventInvite } from '../lib/privacy';

/**
 * Events queries for the Convex backend
 *
 * These functions handle event data retrieval with proper authentication
 * and authorization checks.
 */

/**
 * Get event header data with user membership
 * Used by event pages for basic event information
 */
export const getEventHeader = query({
  args: {
    eventId: v.id('events'),
    _traceId: v.optional(v.string()),
  },
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    // Require authentication
    const { person: currentPerson } = await requireAuth(ctx);

    // Get the event
    const event = await ctx.db.get(eventId);
    if (!event) {
      throw new Error('Event not found');
    }

    // Check if user is a member of the event
    const userMembership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', currentPerson._id).eq('eventId', eventId)
      )
      .first();

    if (!userMembership) {
      throw new Error('You are not a member of this event');
    }

    // Get image URL if event has an image
    const imageUrl = event.imageStorageId
      ? await ctx.storage.getUrl(event.imageStorageId)
      : null;

    return {
      event: {
        ...event,
        potentialDateTimes: (
          await ctx.db
            .query('potentialDateTimes')
            .withIndex('by_event', q => q.eq('eventId', event._id))
            .collect()
        ).map(option => option.dateTime),
        imageUrl,
        chosenDateTime: event.chosenDateTime,
      },
      userMembership: {
        ...userMembership,
        // rsvpNote is always visible to the current user for their own membership
        person: currentPerson,
      },
      permissions: resolveEventPermissions(event),
    };
  },
});

/**
 * Get event attendees/members data
 * Used by attendees pages and member lists
 */
export const getEventAttendeesData = query({
  args: {
    eventId: v.id('events'),
    _traceId: v.optional(v.string()),
  },
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    // Require authentication
    const { person: currentPerson } = await requireAuth(ctx);

    // Get the event
    const event = await ctx.db.get(eventId);
    if (!event) {
      throw new Error('Event not found');
    }

    // Check if user is a member of the event
    const userMembership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', currentPerson._id).eq('eventId', eventId)
      )
      .first();

    if (!userMembership) {
      throw new Error('You are not a member of this event');
    }

    if (!canViewAttendance(event, userMembership))
      throw new Error('You do not have permission to view the attendee list');

    // Get all event memberships
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect();

    // Pre-fetch all potential dates and availabilities to avoid N+1
    const potentialDateTimes = await ctx.db
      .query('potentialDateTimes')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect();

    const potentialDateTimeMap = new Map(
      potentialDateTimes.map(pdt => [pdt._id, pdt])
    );

    const allAvailabilities = (
      await Promise.all(
        potentialDateTimes.map(pdt =>
          ctx.db
            .query('availabilities')
            .withIndex('by_potential_date', q =>
              q.eq('potentialDateTimeId', pdt._id)
            )
            .collect()
        )
      )
    ).flat();

    const availabilitiesByMembership = new Map<
      string,
      typeof allAvailabilities
    >();
    for (const avail of allAvailabilities) {
      const key = avail.membershipId as string;
      const existing = availabilitiesByMembership.get(key);
      if (existing) {
        existing.push(avail);
      } else {
        availabilitiesByMembership.set(key, [avail]);
      }
    }

    // Batch-fetch person data for all members
    type PersonData = NonNullable<
      Awaited<ReturnType<typeof getPersonWithUser>>
    >;
    const personMap = new Map<string, PersonData>();
    const batchedPersonData = await Promise.all(
      memberships.map(m =>
        getPersonWithUser(ctx, m.personId).then(data => ({
          id: m.personId as string,
          data,
        }))
      )
    );
    for (const { id, data } of batchedPersonData) {
      if (data) personMap.set(id, data);
    }

    const membershipsWithData = memberships.map(membership => {
      const memberData = personMap.get(membership.personId as string);

      const memberAvailabilities =
        availabilitiesByMembership.get(membership._id as string) || [];
      const availabilitiesWithDates = memberAvailabilities.map(avail => ({
        ...avail,
        note: privateNote(avail.note, userMembership, membership),
        potentialDateTime:
          potentialDateTimeMap.get(avail.potentialDateTimeId) ?? null,
      }));

      const visibleRsvpNote = privateNote(
        membership.rsvpNote,
        userMembership,
        membership
      );

      return {
        ...membership,
        rsvpNote: visibleRsvpNote,
        person: memberData
          ? {
              ...memberData.person,
              user: memberData.user,
            }
          : null,
        user: memberData?.user || null,
        availabilities: availabilitiesWithDates,
      };
    });

    // Filter out invalid memberships
    const validMemberships = membershipsWithData.filter(
      (m): m is NonNullable<typeof m> => Boolean(m?.person && m.person.user)
    );

    return {
      event: {
        ...event,
        memberships: validMemberships,
        chosenDateTime: event.chosenDateTime,
      },
      userMembership: {
        ...userMembership,
        role: userMembership.role,
      },
      userId: currentPerson._id,
    };
  },
});

/**
 * Get events for the current user (dashboard)
 * Used by user dashboard and event lists
 */
export const getUserEvents = query({
  args: {
    _traceId: v.optional(v.string()),
  },
  handler: async ctx => {
    // Require authentication
    const { person: currentPerson } = await requireAuth(ctx);

    // Get all memberships for this user
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', currentPerson._id))
      .collect();

    // Get event data for each membership
    const eventsWithMemberships = await Promise.all(
      memberships.map(async membership => {
        if (
          await isEventExcludedForPerson(
            ctx,
            membership.eventId,
            currentPerson._id
          )
        )
          return null;
        const event = await ctx.db.get(membership.eventId);
        if (!event) return null;

        // Get the organizer (creator) data and image in parallel
        const [organizerData, imageUrl] = await Promise.all([
          getPersonWithUser(ctx, event.creatorId),
          event.imageStorageId
            ? ctx.storage.getUrl(event.imageStorageId)
            : null,
        ]);

        return {
          event: {
            ...event,
            // Date-option records are authoritative; legacy arrays may lag old clients.
            potentialDateTimes: (
              await ctx.db
                .query('potentialDateTimes')
                .withIndex('by_event', q => q.eq('eventId', event._id))
                .collect()
            ).map(option => option.dateTime),
            imageUrl,
            chosenDateTime: event.chosenDateTime,
            memberCount: event.memberCount ?? 0,
          },
          membership: {
            ...membership,
            role: membership.role,
            rsvpStatus: membership.rsvpStatus,
          },
          organizer: organizerData
            ? {
                person: organizerData.person,
                user: organizerData.user,
              }
            : null,
        };
      })
    );

    // Filter out null events and sort by creation date
    const validEvents = eventsWithMemberships
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.event._creationTime - a.event._creationTime);

    return {
      events: validEvents,
      userId: currentPerson._id,
    };
  },
});

/**
 * Get single event by ID (basic info)
 * Used for quick lookups and validations
 */
export const getEvent = query({
  args: {
    eventId: v.id('events'),
    _traceId: v.optional(v.string()),
  },
  returns: logisticsEventValidator,
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    const person = await getCurrentPerson(ctx);
    return (await eventLogisticsForPerson(ctx, eventId, person?._id)).event;
  },
});

/** Viewer-safe logistics; reading never creates membership or an RSVP. */
export const getEventLogistics = query({
  args: { eventId: v.id('events') },
  returns: eventLogisticsValidator,
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    const person = await getCurrentPerson(ctx);
    const logistics = await eventLogisticsForPerson(ctx, eventId, person?._id);
    if (logistics.entryAction !== 'INVITATION_ONLY') return logistics;
    const discord = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eventId).eq('addonType', 'discord')
      )
      .unique();
    if (
      !discord?.enabled ||
      !('guildId' in discord.config) ||
      !discord.config.admissionEnabled
    )
      return logistics;
    return person
      ? { ...logistics, discordAdmission: true }
      : { ...logistics, entryAction: 'SIGN_IN' as const };
  },
});

/**
 * Get potential date times for an event
 * Used by availability/voting components
 */
export const getEventPotentialDates = query({
  args: {
    eventId: v.id('events'),
    _traceId: v.optional(v.string()),
  },
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    const { person: currentPerson } = await requireAuth(ctx);
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', currentPerson._id).eq('eventId', eventId)
      )
      .first();

    if (!membership) {
      throw new Error('Access denied to this event');
    }

    // Get all potential date times for this event
    const potentialDates = await ctx.db
      .query('potentialDateTimes')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .order('asc')
      .collect();

    return potentialDates;
  },
});

/**
 * Get event availability data (for availability pages)
 * Returns event, members, potential dates, and all availability responses
 */
export const getEventAvailabilityData = query({
  args: {
    eventId: v.id('events'),
    _traceId: v.optional(v.string()),
  },
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    // Require authentication and membership
    const { person: currentPerson } = await requireAuth(ctx);

    const userMembership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', currentPerson._id).eq('eventId', eventId)
      )
      .first();

    if (!userMembership) {
      throw new Error('You are not a member of this event');
    }

    // Get event
    const event = await ctx.db.get(eventId);
    if (!event) {
      throw new Error('Event not found');
    }

    // Get all potential date times
    const potentialDates = await ctx.db
      .query('potentialDateTimes')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .order('asc')
      .collect();

    // Get all memberships
    const memberships = canViewAttendance(event, userMembership)
      ? await ctx.db
          .query('memberships')
          .withIndex('by_event', q => q.eq('eventId', eventId))
          .collect()
      : [userMembership];

    // Get user data for each member - nest user inside person AND at top level for compatibility
    const membersWithUsers = await Promise.all(
      memberships.map(async membership => {
        const memberData = await getPersonWithUser(ctx, membership.personId);
        return {
          ...membership,
          rsvpNote: privateNote(
            membership.rsvpNote,
            userMembership,
            membership
          ),
          person: memberData
            ? {
                ...memberData.person,
                user: memberData.user,
              }
            : null,
          user: memberData?.user || null,
        };
      })
    );

    const validMembers = membersWithUsers.filter(
      (m): m is NonNullable<typeof m> => Boolean(m?.person && m.person.user)
    );

    // Build a membership lookup map for efficient member resolution
    const membershipMap = new Map(validMembers.map(m => [m._id, m]));

    // Query availabilities per potential date time using the by_potential_date index
    // (avoids full table scan that would exceed read limits in production)
    const availabilitiesByDate = await Promise.all(
      potentialDates.map(async date => {
        const dateAvailabilities = await ctx.db
          .query('availabilities')
          .withIndex('by_potential_date', q =>
            q.eq('potentialDateTimeId', date._id)
          )
          .collect();

        return {
          potentialDateTime: date,
          availabilities: latestResponses(dateAvailabilities)
            .map(avail => {
              const member = membershipMap.get(avail.membershipId);
              // Availability notes are visible to the author + organizers/moderators
              const visibleNote = member
                ? privateNote(avail.note, userMembership, member)
                : undefined;
              return {
                ...avail,
                note: visibleNote,
                member: member || null,
              };
            })
            .filter(a => a.member !== null),
        };
      })
    );

    return {
      event: {
        ...event,
        chosenDateTime: event.chosenDateTime,
      },
      members: validMembers,
      potentialDates: availabilitiesByDate,
      userMembership: {
        ...userMembership,
        person: currentPerson,
      },
    };
  },
});

/**
 * Get user's events and pending invites in a single query
 * Combines getUserEvents with pending event invites for seamless tab switching
 */
export const getUserEventsAndInvites = query({
  args: {
    _traceId: v.optional(v.string()),
  },
  handler: async ctx => {
    // Require authentication
    const { person: currentPerson } = await requireAuth(ctx);

    // ===== FETCH EVENTS (same as getUserEvents) =====
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', currentPerson._id))
      .collect();

    const eventsWithMemberships = await Promise.all(
      memberships.map(async membership => {
        if (
          await isEventExcludedForPerson(
            ctx,
            membership.eventId,
            currentPerson._id
          )
        )
          return null;
        const event = await ctx.db.get(membership.eventId);
        if (!event) return null;

        const [organizerData, imageUrl] = await Promise.all([
          getPersonWithUser(ctx, event.creatorId),
          event.imageStorageId
            ? ctx.storage.getUrl(event.imageStorageId)
            : null,
        ]);

        return {
          event: {
            ...event,
            // Date-option records are authoritative; legacy arrays may lag old clients.
            potentialDateTimes: (
              await ctx.db
                .query('potentialDateTimes')
                .withIndex('by_event', q => q.eq('eventId', event._id))
                .collect()
            ).map(option => option.dateTime),
            imageUrl,
            chosenDateTime: event.chosenDateTime,
            memberCount: event.memberCount ?? 0,
          },
          membership: {
            ...membership,
            role: membership.role,
            rsvpStatus: membership.rsvpStatus,
          },
          organizer: organizerData
            ? {
                person: organizerData.person,
                user: organizerData.user,
              }
            : null,
        };
      })
    );

    const validEvents = eventsWithMemberships
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.event._creationTime - a.event._creationTime);

    // ===== FETCH PENDING INVITES =====
    const pendingInvites = await ctx.db
      .query('eventInvites')
      .withIndex('by_invitee_status', q =>
        q.eq('inviteeId', currentPerson._id).eq('status', 'PENDING')
      )
      .collect();

    const invites = await Promise.all(
      pendingInvites.map(async invite => {
        if (
          await isEventExcludedForPerson(ctx, invite.eventId, currentPerson._id)
        )
          return null;
        const [event, inviterPerson] = await Promise.all([
          ctx.db.get(invite.eventId),
          ctx.db.get(invite.inviterId),
        ]);
        if (!event || !inviterPerson) return null;

        const [inviterData, eventImageUrl] = await Promise.all([
          getPersonWithUser(ctx, inviterPerson._id),
          event.imageStorageId
            ? ctx.storage.getUrl(event.imageStorageId)
            : null,
        ]);

        return {
          inviteId: invite._id,
          eventId: event._id,
          eventTitle: event.title,
          eventDescription: event.description || null,
          eventImageUrl,
          eventLocation: event.location || null,
          eventDateTime: event.chosenDateTime || null,
          eventVisibility: event.visibility || 'PRIVATE',
          memberCount: event.memberCount ?? 0,
          role: invite.role,
          message: invite.message || null,
          createdAt: invite.createdAt,
          inviter: {
            personId: inviterPerson._id,
            name: inviterData?.user?.name || null,
            username: inviterData?.user?.username || null,
            image: inviterData?.user?.image || null,
          },
        };
      })
    );

    const validInvites = invites.filter(
      (item): item is NonNullable<typeof item> => item !== null
    );

    return {
      events: validEvents,
      pendingInvites: validInvites,
      pendingInviteCount: validInvites.length,
      userId: currentPerson._id,
    };
  },
});

/**
 * Get events the current user can invite a target user to.
 * Returns events where:
 * - Current user is a member
 * - Target user is NOT a member, NOT banned, and does NOT have a pending invite
 * Also checks privacy: if target's settings block invites, returns empty array.
 */
export const getEventsForUserInvite = query({
  args: {
    targetPersonId: v.id('persons'),
    _traceId: v.optional(v.string()),
  },
  handler: async (ctx, { targetPersonId }) => {
    const { person: currentPerson } = await requireAuth(ctx);

    // Check privacy first
    const privacyCheck = await checkCanSendEventInvite(
      ctx,
      currentPerson._id,
      targetPersonId
    );
    if (!privacyCheck.allowed) {
      return [];
    }

    // Get current user's memberships
    const myMemberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', currentPerson._id))
      .collect();

    // Get target user's memberships
    const targetMemberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', targetPersonId))
      .collect();
    const targetEventIds = new Set(targetMemberships.map(m => m.eventId));

    // Get target user's bans
    const targetBans = await ctx.db
      .query('eventBans')
      .withIndex('by_person', q => q.eq('personId', targetPersonId))
      .collect();
    const bannedEventIds = new Set(targetBans.map(b => b.eventId));

    // Get target user's pending invites
    const targetPendingInvites = await ctx.db
      .query('eventInvites')
      .withIndex('by_invitee_status', q =>
        q.eq('inviteeId', targetPersonId).eq('status', 'PENDING')
      )
      .collect();
    const pendingInviteEventIds = new Set(
      targetPendingInvites.map(i => i.eventId)
    );

    // Filter to eligible events
    const eligibleEvents = [];
    for (const membership of myMemberships) {
      const eventId = membership.eventId;
      if (
        (await isEventExcludedForPerson(ctx, eventId, currentPerson._id)) ||
        (await isEventExcludedForPerson(ctx, eventId, targetPersonId))
      )
        continue;

      // Skip if target is already a member, banned, or has pending invite
      if (targetEventIds.has(eventId)) continue;
      if (bannedEventIds.has(eventId)) continue;
      if (pendingInviteEventIds.has(eventId)) continue;

      const event = await ctx.db.get(eventId);
      if (!event) continue;

      // Skip past events (chosenDateTime is set and in the past)
      if (event.chosenDateTime && event.chosenDateTime < Date.now()) continue;

      // Get member count
      // Get image URL
      const eventImageUrl = event.imageStorageId
        ? await ctx.storage.getUrl(event.imageStorageId)
        : null;

      eligibleEvents.push({
        eventId: event._id,
        title: event.title,
        location: event.location || null,
        chosenDateTime: event.chosenDateTime || null,
        memberCount: event.memberCount ?? 0,
        eventImageUrl,
        currentUserRole: membership.role,
      });
    }

    return eligibleEvents;
  },
});

/**
 * Get discoverable events from friends
 * Returns upcoming events with visibility 'FRIENDS' created by the user's friends,
 * where the user is NOT already a member.
 */
export const getDiscoverableEvents = query({
  args: {
    _traceId: v.optional(v.string()),
  },
  handler: async ctx => {
    const { person: currentPerson } = await requireAuth(ctx);

    // Get accepted friendships using compound indexes (filter at DB level)
    const [acceptedAsRequester, acceptedAsAddressee] = await Promise.all([
      ctx.db
        .query('friendships')
        .withIndex('by_requester_status', q =>
          q.eq('requesterId', currentPerson._id).eq('status', 'ACCEPTED')
        )
        .collect(),
      ctx.db
        .query('friendships')
        .withIndex('by_addressee_status', q =>
          q.eq('addresseeId', currentPerson._id).eq('status', 'ACCEPTED')
        )
        .collect(),
    ]);

    const friendPersonIds = [
      ...acceptedAsRequester.map(f => f.addresseeId),
      ...acceptedAsAddressee.map(f => f.requesterId),
    ];

    // Get current user's existing memberships to filter them out
    const myMemberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', currentPerson._id))
      .collect();
    const myEventIds = new Set(myMemberships.map(m => m.eventId));

    const now = Date.now();

    // Gather explicit Friends grants, including non-FRIENDS legacy visibility.
    const allFriendEvents = await Promise.all(
      friendPersonIds.map(friendPersonId =>
        ctx.db
          .query('events')
          .withIndex('by_creator_visibility', q =>
            q.eq('creatorId', friendPersonId)
          )
          .collect()
      )
    );

    const candidates = new Map(
      allFriendEvents
        .flat()
        .filter(
          event =>
            event.friendsAudienceEnabled ?? event.visibility === 'FRIENDS'
        )
        .map(event => [event._id, event])
    );
    for await (const membership of ctx.db
      .query('groupMemberships')
      .withIndex('by_personId', q => q.eq('personId', currentPerson._id))) {
      if (
        !(await canAccessGroupMemberContent(
          ctx,
          membership.groupId,
          currentPerson._id
        ))
      )
        continue;
      for await (const grant of ctx.db
        .query('groupEventAudiences')
        .withIndex('by_groupId', q => q.eq('groupId', membership.groupId))) {
        const event = await ctx.db.get(grant.eventId);
        if (event) candidates.set(event._id, event);
      }
    }
    const candidateEvents = [...candidates.values()].filter(
      event =>
        !myEventIds.has(event._id) &&
        !(event.chosenDateTime !== undefined && event.chosenDateTime < now)
    );

    const eligibility = await Promise.all(
      candidateEvents.map(event =>
        canDiscoverEventForPerson(ctx, currentPerson._id, event, now)
      )
    );
    const eligibleEvents = candidateEvents.filter(
      (_, index) => eligibility[index]
    );

    // Fetch member counts, images, and organizer data in parallel per event
    const discoverableEvents = await Promise.all(
      eligibleEvents.map(async event => {
        const [imageUrl, organizerData] = await Promise.all([
          event.imageStorageId
            ? ctx.storage.getUrl(event.imageStorageId)
            : null,
          getPersonWithUser(ctx, event.creatorId),
        ]);

        return {
          eventId: event._id,
          title: event.title,
          description: event.description || null,
          location: event.location || null,
          chosenDateTime: event.chosenDateTime || null,
          chosenEndDateTime: event.chosenEndDateTime || null,
          imageUrl,
          memberCount: event.memberCount ?? 0,
          createdAt: event.createdAt,
          admissionPolicy: resolveAdmissionPolicy(event),
          accessReasons: await eventDiscoveryReasons(
            ctx,
            event,
            currentPerson._id
          ),
          entryAction: await discoveryEntryActionForPerson(
            ctx,
            event,
            currentPerson._id
          ),
          organizer: organizerData
            ? {
                personId: organizerData.person._id,
                name: organizerData.user?.name || null,
                username:
                  (
                    organizerData.user as {
                      username?: string | null;
                    } | null
                  )?.username || null,
                image: organizerData.user?.image || null,
              }
            : null,
        };
      })
    );

    return discoverableEvents.sort((a, b) => b.createdAt - a.createdAt);
  },
});

// ===== INTERNAL QUERIES =====

/**
 * Internal query to get event data by ID.
 * Used by Discord actions to read event details for syncing.
 * No auth check — only called from internal actions.
 */
export const getEventById = internalQuery({
  args: {
    eventId: v.id('events'),
  },
  handler: async (ctx, { eventId }) => {
    const exclusionActor = await getCurrentPerson(ctx);
    if (exclusionActor)
      await requireNoEventExclusion(ctx, eventId, exclusionActor._id);
    return await ctx.db.get(eventId);
  },
});

export const getSettings = query({
  args: { eventId: v.id('events') },
  returns: settingsSnapshot,
  handler: async (ctx, { eventId }) =>
    settingsForPerson(ctx, eventId, (await requireAuth(ctx)).person._id),
});

export const getSettingsAudienceOptions = query({
  args: audienceOptionsArgs,
  returns: audienceOptionsPage,
  handler: async (ctx, args) =>
    audienceOptionsForPerson(ctx, (await requireAuth(ctx)).person._id, args),
});
