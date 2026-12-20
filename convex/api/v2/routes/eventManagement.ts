import { SafeEventLogisticsSchema } from '../schemas/eventLogistics';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { createValidationHook } from '../validation';
import type { ActionCtx } from '../../../_generated/server';
import type { Id } from '../../../_generated/dataModel';
import { internal } from '../../../_generated/api';
import { ErrorResponseSchema, EventIdParamSchema } from '../schemas/common';
import { EventListQuerySchema } from '../schemas/events';
type Variables = {
  ctx: ActionCtx;
  personId: string;
  userId: string;
  credential: import('../../middleware/auth').CredentialContext;
};
const level = z.enum(['EVERYONE', 'MODERATOR', 'ORGANIZER']);
const visibility = z.enum(['PRIVATE', 'FRIENDS', 'PUBLIC']);
const permissions = z.object({
  createPosts: level,
  inviteMembers: level,
  viewAttendeeList: level,
});
const admissionPolicy = z.enum(['INVITATION_ONLY', 'DIRECT', 'APPLY']);
const settings = z.object({
  eventId: z.string(),
  visibility,
  permissions,
  admissionPolicy,
});
const errors = {
  400: {
    description: 'Invalid input or cursor',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  401: {
    description: 'Authentication required',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  403: {
    description: 'Insufficient event authority or eligibility',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  404: {
    description: 'Event or membership not found',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
};
export function createEventManagementRoutes() {
  const app = new OpenAPIHono<{ Variables: Variables }>({
    defaultHook: createValidationHook<{ Variables: Variables }>(),
  });
  app.openapi(
    createRoute({
      method: 'get',
      path: '/events/{eventId}/logistics',
      tags: ['Events'],
      security: [{ apiKey: [] }],
      summary: 'Read viewer-safe event logistics before joining',
      description:
        'Audience-qualified viewers can read logistics without membership or RSVP changes. Discussion, attendance, availability responses and tool data remain member-only. Public readability alone does not enable joining.',
      request: { params: EventIdParamSchema },
      responses: {
        ...errors,
        200: {
          description: 'Safe logistics and current admission action',
          content: {
            'application/json': {
              schema: z.object({
                event: SafeEventLogisticsSchema,
                organizer: z
                  .object({
                    personId: z.string(),
                    name: z.string().nullable(),
                    username: z.string().nullable(),
                    image: z.string().nullable(),
                  })
                  .nullable(),
                entryAction: z.enum([
                  'MEMBER',
                  'JOIN',
                  'APPLY',
                  'INVITATION_ONLY',
                  'SIGN_IN',
                  'UNAVAILABLE',
                ]),
              }),
            },
          },
        },
      },
    }),
    async c =>
      c.json(
        await c.get('ctx').runQuery(internal.events.managementRest.logistics, {
          personId: c.get('personId') as Id<'persons'>,
          eventId: c.req.valid('param').eventId as Id<'events'>,
        }),
        200
      )
  );
  app.openapi(
    createRoute({
      method: 'get',
      path: '/events/discover',
      tags: ['Events'],
      security: [{ apiKey: [] }],
      summary: 'Discover Friends and Group events',
      description:
        'Bounded creation-order cursor pages. Only upcoming or undated Events with a current Friends or Group grant are returned; existing memberships and bans are excluded. Empty pages may have a continuation cursor. Defaults to 20, maximum 100.',
      request: { query: EventListQuerySchema },
      responses: {
        ...errors,
        200: {
          description: 'Eligible events page',
          content: {
            'application/json': {
              schema: z.object({
                items: z.array(
                  z.object({
                    id: z.string(),
                    title: z.string(),
                    admissionPolicy,
                    entryAction: z.enum([
                      'JOIN',
                      'APPLY',
                      'INVITATION_ONLY',
                      'UNAVAILABLE',
                    ]),
                    accessReasons: z.object({
                      friends: z.boolean(),
                      groups: z.array(
                        z.object({ groupId: z.string(), name: z.string() })
                      ),
                    }),
                    description: z.string().nullable(),
                    location: z.string().nullable(),
                    chosenDateTime: z.number().nullable(),
                    imageUrl: z.string().nullable(),
                    organizer: z
                      .object({
                        personId: z.string(),
                        name: z.string().nullable(),
                        username: z.string().nullable(),
                      })
                      .nullable(),
                  })
                ),
                nextCursor: z.string().nullable(),
              }),
            },
          },
        },
      },
    }),
    async c => {
      const query = c.req.valid('query');
      return c.json(
        await c.get('ctx').runQuery(internal.events.managementRest.discover, {
          personId: c.get('personId') as Id<'persons'>,
          limit: query.limit ?? 20,
          cursor: query.cursor,
          now: Date.now(),
        }),
        200
      );
    }
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/events/{eventId}/join',
      tags: ['Events'],
      security: [{ apiKey: [] }],
      summary: 'Join a discoverable event',
      description:
        'Requires Direct admission and current audience eligibility, with block and ban checks; creates Attendee membership with Pending RSVP (joining does not confirm attendance) and dispatches notifications/add-on lifecycle. A Group Event retry with current participation returns the existing membership and RSVP without repeating effects. Independent Event joining retains its existing non-replay-safe behavior.',
      request: { params: EventIdParamSchema },
      responses: {
        ...errors,
        200: {
          description: 'Joined event',
          content: {
            'application/json': {
              schema: z.object({
                membershipId: z.string(),
                success: z.boolean(),
                role: z.enum(['ORGANIZER', 'MODERATOR', 'ATTENDEE']),
                rsvpStatus: z.enum(['PENDING', 'YES', 'MAYBE', 'NO']),
              }),
            },
          },
        },
      },
    }),
    async c =>
      c.json(
        await c.get('ctx').runMutation(internal.events.managementRest.join, {
          personId: c.get('personId') as Id<'persons'>,
          eventId: c.req.valid('param').eventId as Id<'events'>,
        }),
        200
      )
  );
  app.openapi(
    createRoute({
      method: 'get',
      path: '/events/{eventId}/settings',
      tags: ['Events'],
      security: [{ apiKey: [] }],
      summary: 'Read event visibility, admission and permissions',
      request: { params: EventIdParamSchema },
      responses: {
        ...errors,
        200: {
          description: 'Event settings',
          content: { 'application/json': { schema: settings } },
        },
      },
    }),
    async c =>
      c.json(
        await c
          .get('ctx')
          .runQuery(internal.events.managementRest.getSettings, {
            personId: c.get('personId') as Id<'persons'>,
            eventId: c.req.valid('param').eventId as Id<'events'>,
          }),
        200
      )
  );
  app.openapi(
    createRoute({
      method: 'patch',
      path: '/events/{eventId}/settings',
      tags: ['Events'],
      security: [{ apiKey: [] }],
      summary: 'Update event visibility, admission and permissions',
      description:
        'Requires organizer authority. Admission is independent of visibility; legacy Friends events default Direct and other legacy events default Invitation only. Updating visibility reuses app event-edit notifications; permissions update follows the app. Not replay-safe.',
      request: {
        params: EventIdParamSchema,
        body: {
          required: true,
          content: {
            'application/json': {
              schema: z
                .object({
                  visibility: visibility.optional(),
                  admissionPolicy: admissionPolicy.optional(),
                  permissions: permissions.partial().strict().optional(),
                })
                .strict(),
            },
          },
        },
      },
      responses: {
        ...errors,
        200: {
          description: 'Updated event settings',
          content: { 'application/json': { schema: settings } },
        },
      },
    }),
    async c =>
      c.json(
        await c
          .get('ctx')
          .runMutation(internal.events.managementRest.updateSettings, {
            personId: c.get('personId') as Id<'persons'>,
            eventId: c.req.valid('param').eventId as Id<'events'>,
            body: c.req.valid('json'),
          }),
        200
      )
  );
  const lifecycle = z.object({
    audienceConflicts: z.array(
      z.object({ groupId: z.string(), name: z.string() })
    ),
    revision: z.string(),
    completed: z.boolean(),
    completedAt: z.number().nullable(),
    startsAt: z.number().nullable(),
    endsAt: z.number().nullable(),
  });
  app.openapi(
    createRoute({
      method: 'get',
      path: '/events/{eventId}/lifecycle',
      operationId: 'readEventLifecycle',
      tags: ['Events'],
      summary: 'Read Organizer lifecycle and revision',
      security: [{ apiKey: [] }],
      request: { params: EventIdParamSchema },
      responses: {
        ...errors,
        200: {
          description: 'Current Organizer lifecycle',
          content: { 'application/json': { schema: lifecycle } },
        },
      },
    }),
    async c =>
      c.json(
        await c
          .get('ctx')
          .runQuery(internal.events.lifecycleOperations.getLifecycleRest, {
            personId: c.get('personId') as Id<'persons'>,
            eventId: c.req.valid('param').eventId as Id<'events'>,
          }),
        200
      )
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/events/{eventId}/lifecycle',
      operationId: 'updateEventLifecycle',
      tags: ['Events'],
      summary: 'Complete, reopen or reschedule as current Organizer',
      security: [{ apiKey: [] }],
      request: {
        params: EventIdParamSchema,
        headers: z.object({ 'Idempotency-Key': z.string().uuid() }),
        body: {
          required: true,
          content: {
            'application/json': {
              schema: z
                .object({
                  expectedRevision: z.string(),
                  action: z.enum(['complete', 'reopen', 'reschedule']),
                  startsAt: z.number().nullable().optional(),
                  endsAt: z.number().nullable().optional(),
                })
                .strict(),
            },
          },
        },
      },
      responses: {
        ...errors,
        409: {
          description: 'Stale revision or conflicting/expired operation ID',
          content: { 'application/json': { schema: ErrorResponseSchema } },
        },
        200: {
          description:
            'Minimal committed receipt; replay never repeats effects',
          content: {
            'application/json': {
              schema: z.object({
                operationId: z.string(),
                outcome: z.literal('committed'),
                result: z.object({
                  eventId: z.string(),
                  revision: z.string(),
                  completed: z.boolean(),
                }),
                effects: z.object({
                  email: z.literal('not-requested'),
                  cleanup: z.literal('not-requested'),
                }),
              }),
            },
          },
        },
      },
    }),
    async c =>
      c.json(
        await c
          .get('ctx')
          .runMutation(internal.events.lifecycleOperations.setLifecycleRest, {
            credentialId: c.get('credential').credentialId,
            personId: c.get('personId') as Id<'persons'>,
            eventId: c.req.valid('param').eventId as Id<'events'>,
            operationId: c.req.valid('header')['Idempotency-Key'],
            ...c.req.valid('json'),
          }),
        200
      )
  );
  return app;
}
