import { getEventMembershipForPerson, hasEventRoleForPerson } from '../auth';
import { eventAuthorityViewer } from '../events/attendance';
import { getEffectiveAddonEntries } from './participationAccess';
import {
  addonConfig,
  addonData,
  participantData,
  template as addonTemplate,
} from './contracts';
import { setAddonDataForPerson, deleteAddonDataForPerson } from './data';
import { internalQuery, internalMutation } from '../_generated/server';
import { ConvexError, v } from 'convex/values';
import { Id } from '../_generated/dataModel';
import { dispatchSingleAddonLifecycle } from './lifecycle';
import {
  validatedConfiguration,
  publicConfiguration,
  publicTemplate,
  requireConfigurationRole,
} from './configuration';
import {
  disableAddonConfiguration,
  executeFieldActionsForPerson,
} from './mutations';

// Configuration and data payloads use each registered add-on's validation policy.
const configValidator = v.object({
  id: v.id('eventAddonConfigs'),
  addonType: v.string(),
  enabled: v.boolean(),
  config: addonConfig,
  createdAt: v.number(),
  updatedAt: v.number(),
});
const dataFields = {
  id: v.id('addonData'),
  key: v.string(),
  data: addonData,
  createdBy: v.union(v.id('persons'), v.null()),
  createdAt: v.number(),
  updatedAt: v.number(),
};
const templateValidator = v.object({
  id: v.id('addonTemplates'),
  addonType: v.string(),
  name: v.string(),
  description: v.string(),
  version: v.number(),
  template: addonTemplate,
});
const successValidator = v.object({ success: v.boolean() });
const cursorValidator = v.union(v.string(), v.null());

export const getAccess = internalQuery({
  args: { eventId: v.string(), personId: v.string() },
  returns: v.object({
    canRead: v.boolean(),
    canConfigure: v.boolean(),
    canParticipate: v.boolean(),
  }),
  handler: async (ctx, { eventId, personId }) => {
    const eid = ctx.db.normalizeId('events', eventId);
    const pid = ctx.db.normalizeId('persons', personId);
    if (!eid || !pid)
      return { canRead: false, canConfigure: false, canParticipate: false };
    const membership = await getEventMembershipForPerson(ctx, eid, pid);
    const canConfigure = await hasEventRoleForPerson(
      ctx,
      eid,
      pid,
      'MODERATOR'
    );
    return {
      canRead: membership !== null || canConfigure,
      canConfigure,
      canParticipate: membership !== null,
    };
  },
});

/**
 * List all addon configs for an event.
 */
export const listEventAddons = internalQuery({
  args: {
    eventId: v.string(),
    personId: v.string(),
  },
  returns: v.array(configValidator),
  handler: async (ctx, { eventId, personId }) => {
    await eventAuthorityViewer(
      ctx,
      eventId as Id<'events'>,
      personId as Id<'persons'>
    );
    const configs = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event', q => q.eq('eventId', eventId as Id<'events'>))
      .collect();

    return configs.map(c => ({
      id: c._id,
      addonType: c.addonType,
      enabled: c.enabled,
      config: publicConfiguration(c.addonType, c.config),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  },
});

/**
 * Enable an addon for an event.
 * Validates config with the handler before persisting.
 */
export const enableAddon = internalMutation({
  args: {
    eventId: v.string(),
    personId: v.string(),
    addonType: v.string(),
    config: addonConfig,
  },
  returns: successValidator,
  handler: async (ctx, { eventId, personId, addonType, config }) => {
    const typedEventId = eventId as Id<'events'>;

    config = await validatedConfiguration(
      ctx,
      typedEventId,
      personId as Id<'persons'>,
      addonType,
      config,
      true
    );

    const now = Date.now();

    const existing = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', typedEventId).eq('addonType', addonType)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        enabled: true,
        config,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert('eventAddonConfigs', {
        eventId: typedEventId,
        addonType,
        enabled: true,
        config,
        createdAt: now,
        updatedAt: now,
      });
    }

    await dispatchSingleAddonLifecycle(
      ctx,
      typedEventId,
      addonType,
      existing?.enabled ? 'onConfigUpdated' : 'onEnabled',
      config,
      existing?.config,
      undefined,
      personId as Id<'persons'>
    );

    return { success: true };
  },
});

/**
 * Disable an addon for an event.
 */
export const disableAddon = internalMutation({
  args: {
    eventId: v.string(),
    addonType: v.string(),
    personId: v.string(),
  },
  returns: successValidator,
  handler: async (ctx, { eventId, addonType, personId }) => {
    const typedEventId = eventId as Id<'events'>;

    await requireConfigurationRole(
      ctx,
      typedEventId,
      personId as Id<'persons'>
    );
    return disableAddonConfiguration(ctx, typedEventId, addonType);
  },
});

/**
 * Update config for an already-enabled addon.
 */
export const updateAddonConfig = internalMutation({
  args: {
    eventId: v.string(),
    personId: v.string(),
    addonType: v.string(),
    config: addonConfig,
  },
  returns: configValidator,
  handler: async (ctx, { eventId, personId, addonType, config }) => {
    const typedEventId = eventId as Id<'events'>;

    config = await validatedConfiguration(
      ctx,
      typedEventId,
      personId as Id<'persons'>,
      addonType,
      config,
      false
    );

    const existing = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', typedEventId).eq('addonType', addonType)
      )
      .first();

    if (!existing || !existing.enabled) {
      throw new Error(`Add-on ${addonType} is not enabled for this event`);
    }

    const oldConfig = existing.config;

    await ctx.db.patch(existing._id, {
      config,
      updatedAt: Date.now(),
    });

    await dispatchSingleAddonLifecycle(
      ctx,
      typedEventId,
      addonType,
      'onConfigUpdated',
      config,
      oldConfig,
      undefined,
      personId as Id<'persons'>
    );

    // Return updated config
    const updated = await ctx.db.get(existing._id);
    return {
      id: updated!._id,
      addonType: updated!.addonType,
      enabled: updated!.enabled,
      config: publicConfiguration(updated!.addonType, updated!.config),
      createdAt: updated!.createdAt,
      updatedAt: updated!.updatedAt,
    };
  },
});

/**
 * Get all data entries for an addon on an event.
 */
export const getAddonData = internalQuery({
  args: {
    eventId: v.string(),
    personId: v.string(),
    addonType: v.string(),
  },
  returns: v.array(v.object(dataFields)),
  handler: async (ctx, { eventId, addonType, personId }) => {
    const { event } = await eventAuthorityViewer(
      ctx,
      eventId as Id<'events'>,
      personId as Id<'persons'>
    );
    const entries = await ctx.db
      .query('addonData')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eventId as Id<'events'>).eq('addonType', addonType)
      )
      .collect();

    return (await getEffectiveAddonEntries(ctx, event, entries)).map(e => ({
      id: e._id,
      key: e.key,
      data: e.data,
      createdBy: e.createdBy ?? null,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    }));
  },
});

/**
 * Set (upsert) a data entry for an addon.
 */
export const setAddonData = internalMutation({
  args: {
    eventId: v.string(),
    addonType: v.string(),
    key: v.string(),
    data: participantData,
    personId: v.string(),
  },
  returns: v.object({ ...dataFields, created: v.boolean() }),
  handler: async (ctx, { eventId, addonType, key, data, personId }) => {
    const result = await setAddonDataForPerson(ctx, personId as Id<'persons'>, {
      eventId: eventId as Id<'events'>,
      addonType,
      key,
      data,
    });
    const entry = (await ctx.db.get(result.id))!;
    return {
      id: entry._id,
      key: entry.key,
      data: entry.data,
      createdBy: entry.createdBy ?? null,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      created: result.created,
    };
  },
});

/**
 * Delete a data entry for an addon.
 */
export const deleteAddonData = internalMutation({
  args: {
    eventId: v.string(),
    addonType: v.string(),
    key: v.string(),
    personId: v.string(),
  },
  returns: successValidator,
  handler: async (ctx, { personId, eventId, ...args }) =>
    deleteAddonDataForPerson(ctx, personId as Id<'persons'>, {
      ...args,
      eventId: eventId as Id<'events'>,
    }),
});

/** Existing owned published templates available to attach to an event. */
export const listPublishedTemplates = internalQuery({
  args: { personId: v.string() },
  returns: v.array(templateValidator),
  handler: async (ctx, { personId }) => {
    const templates = await ctx.db
      .query('addonTemplates')
      .withIndex('by_owner_published', q =>
        q.eq('ownerId', personId as Id<'persons'>).eq('isPublished', true)
      )
      .collect();
    return templates.map(t => ({
      id: t._id,
      addonType: `custom:${t._id}`,
      name: t.name,
      description: t.description,
      version: t.version,
      template: publicTemplate(t.template),
    }));
  },
});

export const listEventAddonsPage = internalQuery({
  args: {
    eventId: v.string(),
    personId: v.string(),
    limit: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.object({
    items: v.array(configValidator),
    nextCursor: cursorValidator,
  }),
  handler: async (ctx, { eventId, personId, limit, cursor }) => {
    await eventAuthorityViewer(
      ctx,
      eventId as Id<'events'>,
      personId as Id<'persons'>
    );
    const page = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event', q => q.eq('eventId', eventId as Id<'events'>))
      .paginate({ numItems: limit, cursor });
    return {
      items: page.page.map(c => ({
        id: c._id,
        addonType: c.addonType,
        enabled: c.enabled,
        config: publicConfiguration(c.addonType, c.config),
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});
export const listPublishedTemplatesPage = internalQuery({
  args: {
    personId: v.string(),
    limit: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.object({
    items: v.array(templateValidator),
    nextCursor: cursorValidator,
  }),
  handler: async (ctx, { personId, limit, cursor }) => {
    const page = await ctx.db
      .query('addonTemplates')
      .withIndex('by_owner_published', q =>
        q.eq('ownerId', personId as Id<'persons'>).eq('isPublished', true)
      )
      .paginate({ numItems: limit, cursor });
    return {
      items: page.page.map(t => ({
        id: t._id,
        addonType: `custom:${t._id}`,
        name: t.name,
        description: t.description,
        version: t.version,
        template: publicTemplate(t.template),
      })),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const participate = internalMutation({
  args: {
    eventId: v.string(),
    personId: v.string(),
    addonType: v.string(),
    action: v.string(),
    data: v.union(participantData, v.null()),
    fieldId: v.optional(v.string()),
  },
  returns: v.union(
    successValidator,
    v.object({ isOptedOut: v.boolean() }),
    v.object({ id: v.id('addonData'), created: v.boolean() })
  ),
  handler: async (
    ctx,
    { eventId, personId, addonType, action, data, fieldId }
  ) => {
    const eid = eventId as Id<'events'>,
      pid = personId as Id<'persons'>;
    const member = await getEventMembershipForPerson(ctx, eid, pid);
    if (!member)
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Current Event participation required',
      });
    const config = await ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eid).eq('addonType', addonType)
      )
      .first();
    if (!config?.enabled) throw new Error('Add-on is not enabled');
    const allowed =
      addonType === 'reminders'
        ? ['opt-in', 'opt-out']
        : addonType === 'questionnaire'
          ? ['respond', 'clear-response']
          : addonType === 'bring-list'
            ? ['claim', 'clear-claims']
            : addonType.startsWith('custom:')
              ? [
                  'respond',
                  'claim',
                  'vote',
                  'toggle',
                  'execute',
                  'clear-response',
                  'clear-claims',
                ]
              : [];
    if (!allowed.includes(action))
      throw new Error('This add-on does not support that participant action');

    if (action === 'opt-out' || action === 'opt-in') {
      if (addonType !== 'reminders')
        throw new Error('Only reminders supports opt-out');
      const row = await ctx.db
        .query('addonOptOuts')
        .withIndex('by_person_event_addon', q =>
          q.eq('personId', pid).eq('eventId', eid).eq('addonType', addonType)
        )
        .first();
      if (action === 'opt-out' && !row)
        await ctx.db.insert('addonOptOuts', {
          personId: pid,
          eventId: eid,
          addonType,
          optedOutAt: Date.now(),
          updatedAt: Date.now(),
        });
      if (action === 'opt-in' && row) await ctx.db.delete(row._id);
      return { isOptedOut: action === 'opt-out' };
    }
    if (action === 'execute') {
      if (!addonType.startsWith('custom:') || !fieldId)
        throw new Error('Provide a custom action button fieldId');
      return executeFieldActionsForPerson(ctx, pid, {
        eventId: eid,
        addonType,
        fieldId,
      });
    }
    if (
      ![
        'respond',
        'claim',
        'vote',
        'toggle',
        'clear-response',
        'clear-claims',
      ].includes(action)
    )
      throw new Error('Unsupported participant action');
    if ((action === 'vote' || action === 'toggle') && !fieldId)
      throw new Error('Provide fieldId');
    const key =
      action.includes('response') || action === 'respond'
        ? `response:${personId}`
        : action.includes('claim')
          ? `claims:${personId}`
          : `${action}:${fieldId}:${personId}`;
    if (action.startsWith('clear-'))
      return deleteAddonDataForPerson(ctx, pid, {
        eventId: eid,
        addonType,
        key,
      });
    return setAddonDataForPerson(ctx, pid, {
      eventId: eid,
      addonType,
      key,
      data,
    });
  },
});

export const participantDataPage = internalQuery({
  args: {
    eventId: v.string(),
    addonType: v.string(),
    personId: v.string(),
    limit: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.object({
    items: v.array(v.object(dataFields)),
    nextCursor: cursorValidator,
    isOptedOut: v.boolean(),
  }),
  handler: async (ctx, { eventId, addonType, personId, limit, cursor }) => {
    const eid = eventId as Id<'events'>,
      pid = personId as Id<'persons'>;
    const { event } = await eventAuthorityViewer(ctx, eid, pid);
    const page = await ctx.db
      .query('addonData')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eid).eq('addonType', addonType)
      )
      .paginate({ numItems: limit, cursor });
    const optout = await ctx.db
      .query('addonOptOuts')
      .withIndex('by_person_event_addon', q =>
        q.eq('personId', pid).eq('eventId', eid).eq('addonType', addonType)
      )
      .first();
    return {
      items: (await getEffectiveAddonEntries(ctx, event, page.page)).map(e => ({
        id: e._id,
        key: e.key,
        data: e.data,
        createdBy: e.createdBy ?? null,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      })),
      nextCursor: page.isDone ? null : page.continueCursor,
      isOptedOut: !!optout,
    };
  },
});
