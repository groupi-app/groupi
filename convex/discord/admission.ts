import { discordConfig } from '../addons/contracts';
import { requireDiscordGuildAuthorization } from './authorization';
import { notifyPerson } from '../lib/notifications';
import { ConvexError, v, type Infer } from 'convex/values';
import {
  action,
  internalAction,
  internalQuery,
  internalMutation,
  query,
  type ActionCtx,
  type QueryCtx,
} from '../_generated/server';
import { components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { admitAttendeeForPerson } from '../events/management';
import {
  applicationSource,
  canApproveWithoutDiscord,
  context,
  decide,
  submit,
  requireActivePerson,
} from '../eventApplications/model';
import {
  requireAuth,
  requireEventRole,
  getCurrentPerson,
  getPersonWithUser,
} from '../auth';
import { eventAdmissionAccess } from '../events/admission';
import {
  answersValidator,
  applicationResultValidator,
  questionValidator,
} from '../eventApplications/contracts';

const eventArgs = { eventId: v.id('events') };
const mode = v.union(v.literal('direct'), v.literal('approval'));
const nullableString = v.union(v.string(), v.null());
const nullableTime = v.union(v.number(), v.null());
const previewEvent = v.object({
  title: v.string(),
  description: nullableString,
  imageUrl: nullableString,
  chosenDateTime: nullableTime,
  chosenEndDateTime: nullableTime,
  timezone: v.string(),
  organizer: nullableString,
});
const suspension = v.union(v.literal('bot'), v.literal('roles'), v.null());
const settingsFields = {
  rowId: v.id('eventAddonConfigs'),
  config: discordConfig,
  revision: v.string(),
  suspension,
};
const stateResult = v.union(
  v.null(),
  v.object({
    ...settingsFields,
    personId: v.optional(v.id('persons')),
    accounts: v.array(v.string()),
    pending: v.boolean(),
    member: v.boolean(),
    questions: v.array(questionValidator),
    event: previewEvent,
  })
);
const previewResult = v.object({
  status: v.union(
    v.literal('disabled'),
    v.literal('ineligible'),
    v.literal('unlinked'),
    v.literal('eligible'),
    v.literal('unavailable'),
    v.literal('member'),
    v.literal('pending')
  ),
  guildName: v.optional(v.string()),
  guildIcon: v.optional(nullableString),
  admissionMode: v.optional(mode),
  questions: v.optional(v.array(questionValidator)),
  event: v.optional(previewEvent),
});

async function settings(ctx: QueryCtx, eventId: Id<'events'>) {
  const row = await ctx.db
    .query('eventAddonConfigs')
    .withIndex('by_event_addon', q =>
      q.eq('eventId', eventId).eq('addonType', 'discord')
    )
    .unique();
  if (
    !row?.enabled ||
    !('guildId' in row.config) ||
    !row.config.admissionEnabled
  )
    return null;
  return {
    rowId: row._id,
    config: row.config,
    revision: JSON.stringify([
      row._id,
      row.discordRevision,
      row.updatedAt,
      row.config,
    ]),
    suspension: row.discordSuspension ?? null,
  };
}
async function readState(
  ctx: QueryCtx,
  eventId: Id<'events'>,
  applicant?: Id<'persons'>
) {
  const current = await settings(ctx, eventId);
  if (!current) return null;
  const event = await ctx.db.get(eventId);
  if (!event) return null;
  const person = applicant
    ? await ctx.db.get(applicant)
    : await getCurrentPerson(ctx);
  const access = await eventAdmissionAccess(ctx, event, person?._id);
  if (access.admissionBlocked) return null;
  const accounts: string[] = [];
  if (person) {
    const result = await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'account',
      where: [{ field: 'userId', operator: 'eq', value: person.userId }],
      paginationOpts: { cursor: null, numItems: 100 },
    });
    for (const account of result.page)
      if (account.providerId === 'discord') accounts.push(account.accountId);
  }
  const pending = person
    ? await ctx.db
        .query('eventApplications')
        .withIndex('by_event_person_status', q =>
          q
            .eq('eventId', eventId)
            .eq('personId', person._id)
            .eq('status', 'PENDING')
        )
        .first()
    : null;
  const organizer = await getPersonWithUser(ctx, event.creatorId);
  return {
    personId: person?._id,
    ...current,
    accounts,
    pending: !!pending,
    member: !!access.membership,
    questions: pending?.questions ?? event.applicationSettings?.questions ?? [],
    event: {
      title: event.title,
      description: event.description ?? null,
      imageUrl: event.imageStorageId
        ? await ctx.storage.getUrl(event.imageStorageId)
        : null,
      chosenDateTime: event.chosenDateTime ?? null,
      chosenEndDateTime: event.chosenEndDateTime ?? null,
      timezone: event.timezone,
      organizer: organizer?.user.name ?? null,
    },
  };
}
export const snapshot = internalQuery({
  args: eventArgs,
  returns: stateResult,
  handler: (ctx, { eventId }) => readState(ctx, eventId),
});

async function discord(guildId: string, path: string) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error('Discord unavailable');
  return fetch(
    'https://discord.com/api/v10/guilds/' +
      encodeURIComponent(guildId) +
      '/' +
      path,
    { headers: { Authorization: 'Bot ' + token } }
  );
}

async function verify(
  ctx: ActionCtx,
  eventId: Id<'events'>,
  state: NonNullable<Awaited<ReturnType<typeof readState>>>
) {
  const { config, accounts, revision } = state;
  const suspend = async (reason: 'roles' | 'bot') => {
    await ctx.runMutation(internal.discord.admission.health, {
      eventId,
      revision,
      reason,
    });
    return { status: 'unavailable' as const };
  };
  if (state.suspension) return { status: 'unavailable' as const };
  let selected = config.roleIds;
  if (selected?.length) {
    const roles = await fetchRoles(config.guildId);
    if (roles === 'bot') return suspend('bot');
    if (!roles) return { status: 'unavailable' as const };
    selected = selected.filter(id => roles.some(role => role.id === id));
    if (!selected.length) return suspend('roles');
  }
  let unavailable = false;
  for (const id of accounts) {
    try {
      const response = await discord(
        config.guildId,
        'members/' + encodeURIComponent(id)
      );
      if (response.status === 403) return suspend('bot');
      if (response.status === 404) {
        const error = await response.json();
        if (error.code === 10004) return suspend('bot');
        if (error.code !== 10007) unavailable = true;
        continue;
      }
      if (!response.ok) {
        unavailable = true;
        continue;
      }
      const member: {
        pending?: boolean;
        roles: string[];
        user?: { id: string };
      } = await response.json();
      if (
        !Array.isArray(member.roles) ||
        (member.pending !== undefined && typeof member.pending !== 'boolean') ||
        (member.user && member.user.id !== id)
      ) {
        unavailable = true;
        continue;
      }
      if (
        !member.pending &&
        (!selected?.length ||
          selected.some(role => member.roles.includes(role)))
      )
        return { status: 'eligible' as const, id };
    } catch {
      unavailable = true;
    }
  }
  return {
    status: unavailable ? ('unavailable' as const) : ('ineligible' as const),
  };
}

export const preview = action({
  args: eventArgs,
  returns: previewResult,
  handler: async (ctx, args): Promise<Infer<typeof previewResult>> => {
    const state = await ctx.runQuery(internal.discord.admission.snapshot, args);
    if (!state) return { status: 'disabled' };
    if (state.member) return { status: 'member' };
    const { config, accounts } = state;
    const server = {
      guildName: config.guildName,
      guildIcon: config.guildIcon
        ? 'https://cdn.discordapp.com/icons/' +
          encodeURIComponent(config.guildId) +
          '/' +
          encodeURIComponent(config.guildIcon) +
          '.png'
        : null,
    };
    if (!accounts.length) return { ...server, status: 'unlinked' };
    const { status, id } = await verify(ctx, args.eventId, state);
    if (status !== 'eligible') return { ...server, status };
    const current = await ctx.runQuery(
      internal.discord.admission.snapshot,
      args
    );
    if (
      !current ||
      current.revision !== state.revision ||
      current.personId !== state.personId ||
      !current.accounts.includes(id)
    )
      return { status: 'disabled' };
    if (current.member) return { status: 'member' };
    if (current.suspension) return { ...server, status: 'unavailable' };
    return {
      ...server,
      status:
        current.pending && config.admissionMode === 'approval'
          ? 'pending'
          : status,
      event: current.event,
      admissionMode: config.admissionMode ?? 'direct',
      questions: config.admissionMode === 'approval' ? current.questions : [],
    };
  },
});

const retry = 'Discord verification is unavailable. Please try again.';
const denied =
  'You are no longer eligible through Discord. Check your server membership and try again.';
const proofArgs = {
  ...eventArgs,
  revision: v.string(),
  accountId: v.string(),
  personId: v.id('persons'),
};
async function proof(
  ctx: ActionCtx,
  eventId: Id<'events'>,
  state: Awaited<ReturnType<typeof readState>>
) {
  if (!state?.personId || state.member) throw new ConvexError(denied);
  const result = await verify(ctx, eventId, state);
  if (result.status !== 'eligible')
    throw new ConvexError(result.status === 'unavailable' ? retry : denied);
  return {
    eventId,
    personId: state.personId,
    revision: state.revision,
    accountId: result.id,
  };
}
async function checkProof(
  ctx: QueryCtx,
  args: Infer<typeof proofValidator>,
  applicant?: Id<'persons'>
) {
  const state = await readState(ctx, args.eventId, applicant);
  if (
    !state ||
    state.suspension ||
    state.member ||
    state.personId !== args.personId ||
    state.revision !== args.revision ||
    !state.accounts.includes(args.accountId)
  )
    throw new ConvexError(denied);
  await requireActivePerson(ctx, args.personId);
  return state.config;
}
const proofValidator = v.object(proofArgs);
const joined = v.object({
  success: v.boolean(),
  membershipId: v.id('memberships'),
  role: v.literal('ATTENDEE'),
  rsvpStatus: v.literal('PENDING'),
});
export const commitJoin = internalMutation({
  args: proofArgs,
  returns: joined,
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    const config = await checkProof(ctx, args);
    if (config.admissionMode === 'approval')
      throw new ConvexError('Please request approval to join this event.');
    const { membershipId } = await admitAttendeeForPerson(
      ctx,
      args.personId,
      args.eventId,
      'Discord · ' + config.guildName
    );
    return {
      membershipId,
      success: true,
      role: 'ATTENDEE' as const,
      rsvpStatus: 'PENDING' as const,
    };
  },
});
export const join = action({
  args: eventArgs,
  returns: joined,
  handler: async (ctx, { eventId }): Promise<Infer<typeof joined>> =>
    ctx.runMutation(
      internal.discord.admission.commitJoin,
      await proof(
        ctx,
        eventId,
        await ctx.runQuery(internal.discord.admission.snapshot, { eventId })
      )
    ),
});

export const sources = query({
  args: eventArgs,
  returns: v.object({
    memberships: v.record(v.string(), v.string()),
    applications: v.record(v.string(), v.string()),
    suspension,
  }),
  handler: async (ctx, { eventId }) => {
    const { membership } = await requireEventRole(ctx, eventId, 'MODERATOR');
    const event = await ctx.db.get(eventId);
    const canReview =
      membership.role === 'ORGANIZER' ||
      event?.applicationSettings?.reviewerPolicy !== 'ORGANIZER_ONLY';
    const memberships: Record<string, string> = {},
      applications: Record<string, string> = {};
    for await (const source of ctx.db
      .query('eventAdmissionSources')
      .withIndex('by_event', q => q.eq('eventId', eventId))) {
      const target = await ctx.db.get(source.target);
      if (!target) continue;
      if ('role' in target) memberships[target._id] = source.label;
      else if (canReview) applications[target._id] = source.label;
    }
    return {
      memberships,
      applications,
      suspension: (await settings(ctx, eventId))?.suspension ?? null,
    };
  },
});

export const commitApplication = internalMutation({
  args: { ...proofArgs, answers: answersValidator },
  returns: applicationResultValidator,
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    const config = await checkProof(ctx, args);
    if (config.admissionMode !== 'approval')
      throw new ConvexError(
        'This event now allows direct joining. Please refresh.'
      );
    return submit(
      ctx,
      args.eventId,
      args.personId,
      args.answers,
      'Discord · ' + config.guildName
    );
  },
});
export const apply = action({
  args: { ...eventArgs, answers: answersValidator },
  returns: applicationResultValidator,
  handler: async (
    ctx,
    { eventId, answers }
  ): Promise<Infer<typeof applicationResultValidator>> => {
    const state = await ctx.runQuery(internal.discord.admission.snapshot, {
      eventId,
    });
    return ctx.runMutation(internal.discord.admission.commitApplication, {
      ...(await proof(ctx, eventId, state)),
      answers,
    });
  },
});

const reviewArgs = {
  applicationId: v.id('eventApplications'),
  reason: v.optional(v.string()),
};
export const review = internalQuery({
  args: { applicationId: v.id('eventApplications') },
  returns: v.union(v.null(), v.object({ ...eventArgs, state: stateResult })),
  handler: async (ctx, { applicationId }) => {
    const { person } = await requireAuth(ctx);
    const application = await ctx.db.get(applicationId);
    if (!application) throw new ConvexError('Application not found.');
    const { canReview, event } = await context(
      ctx,
      application.eventId,
      person._id
    );
    if (!canReview)
      throw new ConvexError('Application review is not permitted.');
    const access = await eventAdmissionAccess(ctx, event, application.personId);
    if (
      application.status !== 'PENDING' ||
      (await canApproveWithoutDiscord(ctx, applicationId, access))
    )
      return null;
    return {
      eventId: event._id,
      state: await readState(ctx, event._id, application.personId),
    };
  },
});
export const commitApproval = internalMutation({
  args: { ...reviewArgs, verified: v.optional(proofValidator) },
  returns: applicationResultValidator,
  handler: async (ctx, { applicationId, reason, verified }) => {
    const { person } = await requireAuth(ctx);
    const application = await ctx.db.get(applicationId);
    let label: string | undefined;
    if (verified && application?.status === 'PENDING') {
      if (
        application.eventId !== verified.eventId ||
        application.personId !== verified.personId
      )
        throw new ConvexError(denied);
      const config = await checkProof(ctx, verified, application.personId);
      label = 'Discord · ' + config.guildName;
    }
    return decide(ctx, applicationId, person._id, 'APPROVED', reason, label);
  },
});
export const approve = action({
  args: reviewArgs,
  returns: applicationResultValidator,
  handler: async (
    ctx,
    args
  ): Promise<Infer<typeof applicationResultValidator>> => {
    const review = await ctx.runQuery(internal.discord.admission.review, {
      applicationId: args.applicationId,
    });
    const verified = review
      ? await proof(ctx, review.eventId, review.state)
      : undefined;
    return ctx.runMutation(internal.discord.admission.commitApproval, {
      ...args,
      verified,
    });
  },
});

const roleValidator = v.object({ id: v.string(), name: v.string() });
async function fetchRoles(guildId: string) {
  try {
    const response = await discord(guildId, 'roles');
    if (response.status === 403 || response.status === 404)
      return 'bot' as const;
    if (!response.ok) return null;
    const roles: Infer<typeof roleValidator>[] = await response.json();
    if (
      !Array.isArray(roles) ||
      roles.some(
        role => typeof role.id !== 'string' || typeof role.name !== 'string'
      )
    )
      return null;
    return roles
      .filter(role => role.id !== guildId)
      .map(({ id, name }) => ({ id, name }));
  } catch {
    return null;
  }
}
const guildArgs = { guildId: v.string(), guildName: v.string() };
export const authorizeRoles = internalQuery({
  args: guildArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    const { person } = await requireAuth(ctx);
    await requireDiscordGuildAuthorization(ctx, person._id, 'discord', args);
    return null;
  },
});
export const listRoles = action({
  args: guildArgs,
  returns: v.array(roleValidator),
  handler: async (ctx, args): Promise<Infer<typeof roleValidator>[]> => {
    await ctx.runQuery(internal.discord.admission.authorizeRoles, args);
    const roles = await fetchRoles(args.guildId);
    if (!roles || roles === 'bot')
      throw new ConvexError(
        'Could not load roles. Check the Groupi bot connection and try again.'
      );
    return roles;
  },
});

export const health = internalMutation({
  args: {
    ...eventArgs,
    revision: v.string(),
    reason: suspension,
  },
  returns: v.boolean(),
  handler: async (ctx, { eventId, revision, reason }) => {
    const current = await settings(ctx, eventId);
    if (!current || current.revision !== revision) return false;
    if (!reason) await requireEventRole(ctx, eventId, 'MODERATOR');
    if (current.suspension !== reason) {
      await ctx.db.patch(current.rowId, {
        discordSuspension: reason ?? undefined,
      });
      if (!reason)
        await ctx.scheduler.runAfter(
          0,
          internal.discord.admission.queueReviews,
          { eventId, cursor: null }
        );
      const event = await ctx.db.get(eventId);
      if (reason && event) {
        const { notificationId } = await notifyPerson(ctx, {
          eventId,
          personId: event.creatorId,
          type: 'ADDON_AUTOMATION',
        });
        if (notificationId)
          await ctx.db.patch(notificationId, {
            discordSyncError:
              reason === 'bot'
                ? 'Discord admission paused. Reinstall the Groupi bot, then reconnect in Event settings.'
                : 'Discord admission paused. Choose an existing role in Event settings.',
          });
      }
    }
    return true;
  },
});
export const managerSettings = internalQuery({
  args: eventArgs,
  returns: v.union(v.null(), v.object(settingsFields)),
  handler: async (ctx, { eventId }) => {
    await requireEventRole(ctx, eventId, 'MODERATOR');
    return settings(ctx, eventId);
  },
});
export const reconnect = action({
  args: eventArgs,
  returns: v.boolean(),
  handler: async (ctx, { eventId }): Promise<boolean> => {
    const current = await ctx.runQuery(
      internal.discord.admission.managerSettings,
      { eventId }
    );
    if (!current) throw new ConvexError('Enable Discord admission first.');
    const roles = await fetchRoles(current.config.guildId);
    if (!roles) throw new ConvexError(retry);
    const selected = current.config.roleIds;
    const reason =
      roles === 'bot'
        ? 'bot'
        : selected?.length && !roles.some(role => selected.includes(role.id))
          ? 'roles'
          : null;
    const saved = await ctx.runMutation(internal.discord.admission.health, {
      eventId,
      revision: current.revision,
      reason,
    });
    if (!saved)
      throw new ConvexError('Settings changed. Refresh and try again.');
    if (reason)
      throw new ConvexError(
        reason === 'bot'
          ? 'Reinstall the Groupi bot and try again.'
          : 'Choose an existing role and try again.'
      );
    return true;
  },
});

// Process one page per transaction. Each worker re-reads current eligibility so
// a delayed result can never close a newly eligible or accepted application.
export const queueReviews = internalMutation({
  args: { ...eventArgs, cursor: nullableString },
  returns: v.null(),
  handler: async (ctx, { eventId, cursor }) => {
    const result = await ctx.db
      .query('eventApplications')
      .withIndex('by_event_status', q =>
        q.eq('eventId', eventId).eq('status', 'PENDING')
      )
      .paginate({ numItems: 50, cursor });
    for (const item of result.page) {
      if ((await applicationSource(ctx, item._id))?.discord)
        await ctx.scheduler.runAfter(0, internal.discord.admission.recheck, {
          applicationId: item._id,
          attempt: 0,
        });
    }
    if (!result.isDone)
      await ctx.scheduler.runAfter(0, internal.discord.admission.queueReviews, {
        eventId,
        cursor: result.continueCursor,
      });
  },
});
async function solePath(ctx: QueryCtx, applicationId: Id<'eventApplications'>) {
  const application = await ctx.db.get(applicationId);
  if (
    !application ||
    application.status !== 'PENDING' ||
    !(await applicationSource(ctx, applicationId))?.discord
  )
    return null;
  const { eventId, personId } = application;
  const event = await ctx.db.get(eventId);
  if (!event) return null;
  const access = await eventAdmissionAccess(ctx, event, personId);
  if (access.membership || access.canApply || access.canJoin) return null;
  const invitation = await ctx.db
    .query('eventInvites')
    .withIndex('by_event_invitee_status', q =>
      q.eq('eventId', eventId).eq('inviteeId', personId).eq('status', 'PENDING')
    )
    .first();
  if (invitation && !access.admissionBlocked) return null;
  const state = await readState(ctx, eventId, personId);
  return {
    eventId,
    state,
    key: JSON.stringify([state?.revision, state?.accounts, state?.suspension]),
  };
}
const applicationArgs = { applicationId: v.id('eventApplications') };
export const pendingState = internalQuery({
  args: applicationArgs,
  returns: v.union(
    v.null(),
    v.object({ ...eventArgs, state: stateResult, key: v.string() })
  ),
  handler: (ctx, { applicationId }) => solePath(ctx, applicationId),
});
export const closeApplication = internalMutation({
  args: { ...applicationArgs, key: v.string() },
  returns: v.null(),
  handler: async (ctx, { applicationId, key }) => {
    const current = await solePath(ctx, applicationId);
    if (!current || current.key !== key) return;
    const application = await ctx.db.get(applicationId);
    if (!application) return;
    const now = Date.now();
    const reason =
      'Discord admission settings changed and you no longer qualify. Ask the organizer for an invitation.';
    await ctx.db.patch(applicationId, {
      status: 'DECLINED',
      updatedAt: now,
      decisions: [
        ...application.decisions,
        { status: 'DECLINED', at: now, reason },
      ],
    });
    await notifyPerson(ctx, {
      eventId: current.eventId,
      personId: application.personId,
      type: 'EVENT_APPLICATION_DECLINED',
    });
  },
});
export const recheck = internalAction({
  args: { ...applicationArgs, attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, { applicationId, attempt }): Promise<void> => {
    const current = await ctx.runQuery(
      internal.discord.admission.pendingState,
      { applicationId }
    );
    if (!current) return;
    const { eventId, state, key } = current;
    if (state) {
      const result = await verify(ctx, eventId, state);
      if (result.status === 'eligible') return;
      if (result.status === 'unavailable') {
        if (attempt < 3 && !state.suspension)
          await ctx.scheduler.runAfter(
            30000 * 2 ** attempt,
            internal.discord.admission.recheck,
            { applicationId, attempt: attempt + 1 }
          );
        return;
      }
    }
    await ctx.runMutation(internal.discord.admission.closeApplication, {
      applicationId,
      key,
    });
  },
});
