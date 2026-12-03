import { AddonDataSchema } from '../../../addons/schemas';
import { TemplateSchema } from '../../../addonTemplates/definition';
import { ConvexError } from 'convex/values';
import { z } from '@hono/zod-openapi';
import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { createValidationHook } from '../validation';
import type { ActionCtx } from '../../../_generated/server';
import { internal } from '../../../_generated/api';
import { requireAddonAccess } from '../../middleware/addonAccess';
import {
  ErrorResponseSchema,
  EventIdParamSchema,
  MessageResponseSchema,
} from '../schemas/common';
import {
  EventAddonParamSchema,
  EventAddonDataKeyParamSchema,
  EnableAddonRequestSchema,
  UpdateAddonConfigRequestSchema,
  SetAddonDataRequestSchema,
  AddonListResponseSchema,
  AddonConfigResponseSchema,
  AddonDataListResponseSchema,
  AddonDataEntrySchema,
} from '../schemas/addons';

// Type for Hono app with Convex context
type Variables = {
  ctx: ActionCtx;
  userId: string;
  personId: string;
};

export function createAddonRoutes() {
  const app = new OpenAPIHono<{ Variables: Variables }>({
    defaultHook: createValidationHook<{ Variables: Variables }>(),
  });

  const paging = z.object({
    pagination: z.literal('cursor').optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).optional(),
  });
  const templateSchema = z.object({
    id: z.string(),
    addonType: z.string(),
    name: z.string(),
    description: z.string(),
    version: z.number(),
    template: TemplateSchema,
  });
  const templatesRoute = createRoute({
    method: 'get',
    path: '/addon-templates',
    tags: ['Add-ons'],
    summary: 'List your existing published custom templates',
    security: [{ apiKey: [] }],
    request: { query: paging },
    responses: {
      200: {
        description: 'Existing templates',
        content: {
          'application/json': {
            schema: z.union([
              z.array(templateSchema),
              z.object({
                items: z.array(templateSchema),
                nextCursor: z.string().nullable(),
              }),
            ]),
          },
        },
      },
    },
  });
  app.openapi(templatesRoute, async c => {
    const query = c.req.valid('query');
    const result =
      query.pagination === 'cursor'
        ? await c
            .get('ctx')
            .runQuery(internal.addons.rest.listPublishedTemplatesPage, {
              personId: c.get('personId'),
              limit: query.limit,
              cursor: query.cursor ?? null,
            })
        : await c
            .get('ctx')
            .runQuery(internal.addons.rest.listPublishedTemplates, {
              personId: c.get('personId'),
            });
    return c.json(result, 200);
  });

  const participationRoute = createRoute({
    method: 'post',
    path: '/events/{eventId}/addons/{addonType}/participation',
    tags: ['Add-ons'],
    summary:
      'Perform an app-supported participant action as the current identity',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonParamSchema,
      body: {
        required: true,
        content: {
          'application/json': {
            schema: z
              .object({
                action: z.enum([
                  'respond',
                  'claim',
                  'vote',
                  'toggle',
                  'execute',
                  'opt-in',
                  'opt-out',
                  'clear-response',
                  'clear-claims',
                ]),
                data: AddonDataSchema.nullable().optional(),
                fieldId: z.string().min(1).optional(),
              })
              .strict(),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Participant action completed',
        content: {
          'application/json': {
            schema: z.union([
              z.object({ success: z.boolean() }),
              z.object({ isOptedOut: z.boolean() }),
              z.object({ id: z.string(), created: z.boolean() }),
            ]),
          },
        },
      },
      400: {
        description: 'Invalid submission',
        content: { 'application/json': { schema: ErrorResponseSchema } },
      },
    },
  });
  app.openapi(participationRoute, async c => {
    const { eventId, addonType } = c.req.valid('param');
    await requireAddonAccess(
      c.get('ctx'),
      eventId,
      c.get('personId'),
      'canParticipate'
    );
    try {
      const input = c.req.valid('json');
      const result = await c
        .get('ctx')
        .runMutation(internal.addons.rest.participate, {
          ...input,
          data: input.data ?? null,
          eventId,
          addonType,
          personId: c.get('personId'),
        });
      return c.json(result, 200);
    } catch (error) {
      return c.json(
        {
          error: {
            code: 'BAD_REQUEST',
            message:
              error instanceof Error
                ? error.message
                : 'Participant action failed',
          },
        },
        400
      );
    }
  });

  // ===== ADDON CONFIG ROUTES =====

  // GET /events/:eventId/addons - List all addon configs
  const listAddonsRoute = createRoute({
    method: 'get',
    path: '/events/{eventId}/addons',
    tags: ['Add-ons'],
    summary: 'List add-ons',
    description:
      'Get all add-on configurations for an event, including disabled add-ons',
    security: [{ apiKey: [] }],
    request: {
      params: EventIdParamSchema,
      query: paging,
    },
    responses: {
      200: {
        description: 'List of add-on configs',
        content: {
          'application/json': {
            schema: z.union([
              AddonListResponseSchema,
              z.object({
                items: z.array(AddonConfigResponseSchema),
                nextCursor: z.string().nullable(),
              }),
            ]),
          },
        },
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - not a member',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(listAddonsRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId } = c.req.valid('param');

    await requireAddonAccess(ctx, eventId, personId, 'canRead');

    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore - Type instantiation is excessively deep (TS2589)
    const listFn = internal.addons.rest.listEventAddons;
    const query = c.req.valid('query');
    const result =
      query.pagination === 'cursor'
        ? await ctx.runQuery(internal.addons.rest.listEventAddonsPage, {
            eventId,
            personId,
            limit: query.limit,
            cursor: query.cursor ?? null,
          })
        : await ctx.runQuery(listFn, { eventId, personId });

    return c.json(result, 200);
  });

  // POST /events/:eventId/addons/:addonType/enable - Enable addon
  const enableAddonRoute = createRoute({
    method: 'post',
    path: '/events/{eventId}/addons/{addonType}/enable',
    tags: ['Add-ons'],
    summary: 'Enable add-on',
    description:
      'Enable validated configuration. Custom add-ons use {templateId} from /addon-templates or app-supported configurable template settings. Re-enabling an enabled add-on invokes configuration-update lifecycle. Requires MODERATOR role or higher.',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonParamSchema,
      body: {
        required: true,
        content: {
          'application/json': {
            schema: EnableAddonRequestSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Add-on enabled',
        content: {
          'application/json': {
            schema: MessageResponseSchema,
          },
        },
      },
      400: {
        description: 'Bad request - invalid config or unknown addon type',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - insufficient permissions',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(enableAddonRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId, addonType } = c.req.valid('param');
    const { config } = c.req.valid('json');

    await requireAddonAccess(ctx, eventId, personId, 'canConfigure');

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore - Type instantiation is excessively deep (TS2589)
      const enableFn = internal.addons.rest.enableAddon;
      await ctx.runMutation(enableFn, {
        eventId,
        personId,
        addonType,
        config,
      });
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      const message =
        error instanceof Error ? error.message : 'Failed to enable add-on';
      return c.json(
        {
          error: { code: 'BAD_REQUEST', message },
        },
        400
      );
    }

    return c.json({ message: `Add-on ${addonType} enabled successfully` }, 200);
  });

  // POST /events/:eventId/addons/:addonType/disable - Disable addon
  const disableAddonRoute = createRoute({
    method: 'post',
    path: '/events/{eventId}/addons/{addonType}/disable',
    tags: ['Add-ons'],
    summary: 'Disable add-on',
    description:
      'Disable an add-on for an event. Requires MODERATOR role or higher.',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonParamSchema,
    },
    responses: {
      200: {
        description: 'Add-on disabled',
        content: {
          'application/json': {
            schema: MessageResponseSchema,
          },
        },
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - insufficient permissions',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(disableAddonRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId, addonType } = c.req.valid('param');

    await requireAddonAccess(ctx, eventId, personId, 'canConfigure');

    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore - Type instantiation is excessively deep (TS2589)
    const disableFn = internal.addons.rest.disableAddon;
    await ctx.runMutation(disableFn, { eventId, addonType, personId });

    return c.json(
      { message: `Add-on ${addonType} disabled successfully` },
      200
    );
  });

  // PATCH /events/:eventId/addons/:addonType/config - Update addon config
  const updateAddonConfigRoute = createRoute({
    method: 'patch',
    path: '/events/{eventId}/addons/{addonType}/config',
    tags: ['Add-ons'],
    summary: 'Update add-on config',
    description:
      'Replace enabled configuration, invoking response reset and notification lifecycle. Custom definition and secret fields are protected. Requires MODERATOR role or higher.',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonParamSchema,
      body: {
        required: true,
        content: {
          'application/json': {
            schema: UpdateAddonConfigRequestSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Add-on config updated',
        content: {
          'application/json': {
            schema: AddonConfigResponseSchema,
          },
        },
      },
      400: {
        description: 'Bad request - invalid config or addon not enabled',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - insufficient permissions',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(updateAddonConfigRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId, addonType } = c.req.valid('param');
    const { config } = c.req.valid('json');

    await requireAddonAccess(ctx, eventId, personId, 'canConfigure');

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore - Type instantiation is excessively deep (TS2589)
      const updateFn = internal.addons.rest.updateAddonConfig;
      const result = await ctx.runMutation(updateFn, {
        eventId,
        personId,
        addonType,
        config,
      });

      return c.json(result, 200);
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to update add-on config';
      return c.json(
        {
          error: { code: 'BAD_REQUEST', message },
        },
        400
      );
    }
  });

  // ===== ADDON DATA ROUTES =====

  // GET /events/:eventId/addons/:addonType/data - List addon data
  const listAddonDataRoute = createRoute({
    method: 'get',
    path: '/events/{eventId}/addons/{addonType}/data',
    tags: ['Add-ons'],
    summary: 'List add-on data',
    description: 'Get all data entries for an add-on on an event',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonParamSchema,
      query: paging,
    },
    responses: {
      200: {
        description: 'List of data entries',
        content: {
          'application/json': {
            schema: z.union([
              AddonDataListResponseSchema,
              z.object({
                items: AddonDataListResponseSchema,
                nextCursor: z.string().nullable(),
                isOptedOut: z.boolean(),
              }),
            ]),
          },
        },
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - not a member',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(listAddonDataRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId, addonType } = c.req.valid('param');

    await requireAddonAccess(ctx, eventId, personId, 'canRead');

    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore - Type instantiation is excessively deep (TS2589)
    const getDataFn = internal.addons.rest.getAddonData;
    const query = c.req.valid('query');
    const result =
      query.pagination === 'cursor'
        ? await ctx.runQuery(internal.addons.rest.participantDataPage, {
            eventId,
            addonType,
            personId,
            limit: query.limit,
            cursor: query.cursor ?? null,
          })
        : await ctx.runQuery(getDataFn, { eventId, addonType, personId });

    return c.json(result, 200);
  });

  // PUT /events/:eventId/addons/:addonType/data/:key - Set addon data entry
  const setAddonDataRoute = createRoute({
    method: 'put',
    path: '/events/{eventId}/addons/{addonType}/data/{key}',
    tags: ['Add-ons'],
    summary: 'Set add-on data',
    description:
      'Create or update a validated participant entry for an enabled add-on. Response, claims, vote and toggle keys must belong to the authenticated identity, including for moderators. Dispatches the same submission lifecycle as the apps.',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonDataKeyParamSchema,
      body: {
        required: true,
        content: {
          'application/json': {
            schema: SetAddonDataRequestSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Data entry created or updated',
        content: {
          'application/json': {
            schema: AddonDataEntrySchema,
          },
        },
      },
      400: {
        description: 'Bad request - addon not enabled or data too large',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - not a member or insufficient permissions',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(setAddonDataRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId, addonType, key } = c.req.valid('param');
    const { data } = c.req.valid('json');

    await requireAddonAccess(ctx, eventId, personId, 'canParticipate');

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore - Type instantiation is excessively deep (TS2589)
      const setDataFn = internal.addons.rest.setAddonData;
      const result = await ctx.runMutation(setDataFn, {
        eventId,
        addonType,
        key,
        data,
        personId,
      });

      return c.json(
        {
          id: result.id,
          key: result.key,
          data: result.data,
          createdBy: result.createdBy,
          createdAt: result.createdAt,
          updatedAt: result.updatedAt,
        },
        200
      );
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      const message =
        error instanceof Error ? error.message : 'Failed to set add-on data';
      return c.json(
        {
          error: { code: 'BAD_REQUEST', message },
        },
        400
      );
    }
  });

  // DELETE /events/:eventId/addons/:addonType/data/:key - Delete addon data entry
  const deleteAddonDataRoute = createRoute({
    method: 'delete',
    path: '/events/{eventId}/addons/{addonType}/data/{key}',
    tags: ['Add-ons'],
    summary: 'Delete add-on data',
    description:
      'Clear an owned participant record for an enabled add-on. Other participants and system records cannot be deleted.',
    security: [{ apiKey: [] }],
    request: {
      params: EventAddonDataKeyParamSchema,
    },
    responses: {
      204: {
        description: 'Data entry deleted',
      },
      401: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - not a member or insufficient permissions',
        content: {
          'application/json': {
            schema: ErrorResponseSchema,
          },
        },
      },
    },
  });

  app.openapi(deleteAddonDataRoute, async c => {
    const ctx = c.get('ctx');
    const personId = c.get('personId');
    const { eventId, addonType, key } = c.req.valid('param');

    await requireAddonAccess(ctx, eventId, personId, 'canParticipate');

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore - Type instantiation is excessively deep (TS2589)
      const deleteFn = internal.addons.rest.deleteAddonData;
      await ctx.runMutation(deleteFn, { eventId, addonType, key, personId });
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      const message =
        error instanceof Error ? error.message : 'Failed to delete add-on data';
      return c.json(
        {
          error: { code: 'FORBIDDEN', message },
        },
        403
      );
    }

    return c.body(null, 204);
  });

  return app;
}
