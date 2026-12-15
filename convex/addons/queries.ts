import { getEffectiveAddonEntries } from './participationAccess';
import { eventAuthorityViewer } from '../events/attendance';
import { query } from '../_generated/server';
import { v } from 'convex/values';
import {
  requireAuth,
  getEventMembershipForPerson,
  hasEventRoleForPerson,
} from '../auth';
import { getAddonHandler } from './registry';

/**
 * Get all add-on configs for an event.
 * Requires event membership.
 */
export const getEventAddons = query({
  args: {
    eventId: v.id('events'),
  },
  handler: async (ctx, { eventId }) => {
    await eventAuthorityViewer(
      ctx,
      eventId,
      (await requireAuth(ctx)).person._id
    );

    return await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect();
  },
});

/**
 * Get a specific add-on config for an event.
 * Requires event membership.
 */
export const getAddonConfig = query({
  args: {
    eventId: v.id('events'),
    addonType: v.string(),
  },
  handler: async (ctx, { eventId, addonType }) => {
    await eventAuthorityViewer(
      ctx,
      eventId,
      (await requireAuth(ctx)).person._id
    );

    return await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eventId).eq('addonType', addonType)
      )
      .first();
  },
});

/**
 * Check if the current user has opted out of a specific add-on for an event.
 * Requires authentication.
 */
export const isAddonOptedOut = query({
  args: {
    eventId: v.id('events'),
    addonType: v.string(),
  },
  handler: async (ctx, { eventId, addonType }) => {
    const { person } = await requireAuth(ctx);

    const optOut = await ctx.db
      .query('addonOptOuts')
      .withIndex('by_person_event_addon', q =>
        q
          .eq('personId', person._id)
          .eq('eventId', eventId)
          .eq('addonType', addonType)
      )
      .first();

    return { isOptedOut: !!optOut };
  },
});

// ===== ADD-ON DATA QUERIES =====

/**
 * Get all data entries for an add-on on a specific event.
 * Requires event membership.
 */
export const getAddonData = query({
  args: {
    eventId: v.id('events'),
    addonType: v.string(),
  },
  handler: async (ctx, { eventId, addonType }) => {
    const { event } = await eventAuthorityViewer(
      ctx,
      eventId,
      (await requireAuth(ctx)).person._id
    );

    const entries = await ctx.db
      .query('addonData')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eventId).eq('addonType', addonType)
      )
      .collect();
    return getEffectiveAddonEntries(ctx, event, entries);
  },
});

/**
 * Get a specific data entry by key for an add-on.
 * Requires event membership.
 */
export const getAddonDataByKey = query({
  args: {
    eventId: v.id('events'),
    addonType: v.string(),
    key: v.string(),
  },
  handler: async (ctx, { eventId, addonType, key }) => {
    const { event } = await eventAuthorityViewer(
      ctx,
      eventId,
      (await requireAuth(ctx)).person._id
    );

    const entry = await ctx.db
      .query('addonData')
      .withIndex('by_event_addon_key', q =>
        q.eq('eventId', eventId).eq('addonType', addonType).eq('key', key)
      )
      .first();
    return entry
      ? ((await getEffectiveAddonEntries(ctx, event, [entry]))[0] ?? null)
      : null;
  },
});

/**
 * Get all data entries created by the current user for an add-on.
 * Requires event membership.
 */
export const getMyAddonData = query({
  args: {
    eventId: v.id('events'),
    addonType: v.string(),
  },
  handler: async (ctx, { eventId, addonType }) => {
    const { person } = await requireAuth(ctx);
    const { event } = await eventAuthorityViewer(
      ctx,
      eventId,
      (await requireAuth(ctx)).person._id
    );

    const entries = await ctx.db
      .query('addonData')
      .withIndex('by_event_addon_creator', q =>
        q
          .eq('eventId', eventId)
          .eq('addonType', addonType)
          .eq('createdBy', person._id)
      )
      .collect();
    return getEffectiveAddonEntries(ctx, event, entries);
  },
});

// ===== COMPLETION STATUS =====

/**
 * Get addon completion status for the current user.
 * Used by the gating system to determine if the user needs to
 * complete any required addons before accessing event content.
 */
export const getAddonCompletionStatus = query({
  args: {
    eventId: v.id('events'),
  },
  handler: async (ctx, { eventId }) => {
    const { person } = await requireAuth(ctx);

    // Get user's membership and role
    const membership = await getEventMembershipForPerson(
      ctx,
      eventId,
      person._id
    );

    if (!membership) {
      return null;
    }

    const isOrganizer = await hasEventRoleForPerson(
      ctx,
      eventId,
      person._id,
      'ORGANIZER'
    );

    // Check availability completion
    const event = await ctx.db.get(eventId);
    const potentialDates = await ctx.db
      .query('potentialDateTimes')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect();

    const availabilityRequired =
      potentialDates.length > 0 && !event?.chosenDateTime;
    let availabilityCompleted = false;

    if (availabilityRequired) {
      const userAvailabilities = await ctx.db
        .query('availabilities')
        .withIndex('by_membership', q => q.eq('membershipId', membership._id))
        .collect();
      availabilityCompleted = userAvailabilities.length > 0;
    }

    // Check each enabled addon
    const addonConfigs = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect();

    const addons: Array<{ addonType: string; completed: boolean }> = [];

    for (const config of addonConfigs) {
      if (!config.enabled) continue;

      // Only check addons that have a registered handler
      const handler = getAddonHandler(config.addonType);
      if (!handler) continue;

      // Check if user has a response entry (key starting with 'response:')
      const responseEntries = await ctx.db
        .query('addonData')
        .withIndex('by_event_addon_key', q =>
          q
            .eq('eventId', eventId)
            .eq('addonType', config.addonType)
            .eq('key', `response:${person._id}`)
        )
        .collect();

      const effectiveResponses = event
        ? await getEffectiveAddonEntries(ctx, event, responseEntries)
        : [];
      addons.push({
        addonType: config.addonType,
        completed: effectiveResponses.some(
          entry => entry.createdBy === person._id
        ),
      });
    }

    return {
      isOrganizer,
      availability: {
        required: availabilityRequired,
        completed: availabilityCompleted,
      },
      addons,
    };
  },
});
