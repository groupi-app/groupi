import { createGroupDiscordRoutes } from './routes/groupDiscord';
import { handleBoundedRequest, boundedCors } from '../bounded';
import type { Id } from '../../_generated/dataModel';
import type { CredentialContext } from '../middleware/auth';
import { createGroupListRoutes } from './routes/groupLists';
import { createAccountResolutionRoutes } from './routes/accountResolution';

import { createGroupEventAudienceRoutes } from './routes/groupEventAudiences';

import { createGroupPollRoutes } from './routes/groupPolls';
import { createGroupFormRoutes } from './routes/groupForms';
import { createGroupTransferRoutes } from './routes/groupTransfers';
import { createGroupQuestionnaireRoutes } from './routes/groupQuestionnaires';
import { createGroupApplicationRoutes } from './routes/groupApplications';
import { createGroupAnnouncementRoutes } from './routes/groupAnnouncements';
import { createGroupModerationRoutes } from './routes/groupModeration';
import { createGroupInviteRoutes } from './routes/groupInvites';
import { createGroupRoutes } from './routes/groups';
import { createEventTransferRoutes } from './routes/eventTransfers';
import { createEventApplicationRoutes } from './routes/eventApplications';
import { createAddonDefinitionRoutes } from './routes/addonDefinitions';
import { createUploadRoutes } from './routes/uploads';
import { ConvexError } from 'convex/values';
import { OpenAPIHono } from '@hono/zod-openapi';
import { swaggerUI } from '@hono/swagger-ui';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { httpAction } from '../../_generated/server';
import {
  validateRequestCredential,
  DelegatedCredentialError,
} from '../middleware/auth';
import { createCliAuthRoutes } from './routes/cliAuth';
import { createImageRoutes } from './routes/images';
import { createEventRoutes } from './routes/events';
import { createEventManagementRoutes } from './routes/eventManagement';
import { createPostRoutes } from './routes/posts';
import { createReplyRoutes } from './routes/replies';
import { createMemberRoutes } from './routes/members';
import { createAvailabilityRoutes } from './routes/availability';
import { createFriendRoutes } from './routes/friends';
import { createBlockRoutes } from './routes/blocks';
import { createAddonRoutes } from './routes/addons';
import { createAddonDiscordRoutes } from './routes/addonDiscord';
import { createNotificationRoutes } from './routes/notifications';
import { createMutingRoutes } from './routes/muting';
import { createProfileRoutes } from './routes/profile';
import { createSettingsRoutes } from './routes/settings';
import { createThemeRoutes } from './routes/themes';
import { createInviteRoutes } from './routes/invites';
import { createInviteListRoutes } from './routes/inviteLists';
import { createReportRoutes } from './routes/reports';
import { createAdminRoutes } from './routes/admin';

/**
 * REST API v2 Entry Point
 *
 * This module creates the OpenAPI-documented REST API using Hono.
 * All routes are authenticated via API key (x-api-key header).
 */

// Type for Hono app with Convex context
type Variables = {
  ctx: unknown;
  userId: string;
  personId: string;
  credential: CredentialContext;
};

/**
 * Create the API v2 Hono app
 */
export function createApiV2App(
  injectedCtx?: unknown,
  injectedUserId?: string,
  injectedPersonId?: string,
  injectedCredential?: CredentialContext
) {
  const app = new OpenAPIHono<{ Variables: Variables }>();

  // Inject Convex context BEFORE routes are matched
  app.use('*', async (c, next) => {
    if (injectedCtx) c.set('ctx', injectedCtx as Variables['ctx']);
    if (injectedUserId) c.set('userId', injectedUserId);
    if (injectedPersonId) c.set('personId', injectedPersonId);
    if (injectedCredential) {
      if (injectedCredential.kind !== 'legacy-api-key')
        return c.json(
          {
            error: {
              code: 'FORBIDDEN',
              message: 'Credential type is not supported by this API.',
            },
          },
          403
        );
      c.set('credential', injectedCredential);
    }
    await next();
  });

  // CORS middleware
  app.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: [
        'Content-Type',
        'x-api-key',
        'Idempotency-Key',
        'Authorization',
        'X-Filename',
      ],
      exposeHeaders: ['Content-Length', 'Retry-After'],
      maxAge: 86400,
    })
  );

  // Error handler
  app.onError((err, c) => {
    if (err instanceof ConvexError) {
      let data: unknown = err.data;
      // Convex serializes error data when crossing a function boundary.
      if (typeof data === 'string') {
        try {
          const decoded: unknown = JSON.parse(data);
          if (decoded && typeof decoded === 'object') data = decoded;
        } catch {
          /* Plain string validation message. */
        }
      }
      if (
        data &&
        typeof data === 'object' &&
        'code' in data &&
        typeof data.code === 'string' &&
        [
          'UNAUTHORIZED',
          'VALIDATION_ERROR',
          'CONFIRMATION_REQUIRED',
          'FORBIDDEN',
          'ONBOARDING_REQUIRED',
          'STALE_REVISION',
          'IDEMPOTENCY_CONFLICT',
          'CONFLICT',
          'PROTECTED_OWNER',
          'PROTECTED_ORGANIZER',
          'STALE_REVISION',
          'RECIPIENT_UNAVAILABLE',
          'IDEMPOTENCY_EXPIRED',
          'CLEANUP_REQUIRED',
          'STALE_GENERATION',
          'DATE_RESET_REQUIRED',
          'NOT_FOUND',
          'INVITE_UNAVAILABLE',
        ].includes(data.code) &&
        'message' in data &&
        typeof data.message === 'string'
      ) {
        const { code, message } = data;
        const status =
          code === 'UNAUTHORIZED'
            ? 401
            : code === 'NOT_FOUND'
              ? 404
              : code === 'FORBIDDEN' || code === 'ONBOARDING_REQUIRED'
                ? 403
                : code === 'VALIDATION_ERROR'
                  ? 400
                  : 409;
        return c.json({ error: { code, message } }, status);
      }
    }
    if (err instanceof HTTPException) {
      return c.json(
        {
          error: {
            code:
              err.status === 401
                ? 'UNAUTHORIZED'
                : err.status === 403
                  ? 'FORBIDDEN'
                  : 'ERROR',
            message: err.message,
          },
        },
        err.status
      );
    }
    console.error('Unhandled error:', err);
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred',
        },
      },
      500
    );
  });

  app.notFound(c =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found',
        },
      },
      404
    )
  );

  // OpenAPI documentation endpoint
  app.doc('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Groupi API',
      version: '2.0.0',
      description: `
Groupi REST API for event planning and coordination.

## Authentication

All resource endpoints require authentication via API key. The CLI exchange endpoint
uses a single-use browser authorization code and PKCE proof instead. Include your API key in the \`x-api-key\` header:

\`\`\`
x-api-key: grp_your_api_key_here
\`\`\`

You can create and manage API keys in your Groupi settings.

## API key scopes

Keys without stored permissions retain full access allowed by the account. A key
with permissions must explicitly grant the top-level REST collection (for example,
\`events\`) and action: \`read\` for GET/HEAD or \`write\` for other methods.
An \`events\` grant includes nested event routes. Grants never bypass membership,
role, or ownership checks. Unknown or malformed permission records fail closed;
there are no wildcard grants. Expired, revoked, disabled, or actively banned
accounts cannot authenticate.

## Rate Limiting

API-key usage quotas and configured rate limits are enforced across v1 and v2. Exceeding a limit returns 429; temporary rate limits include Retry-After in seconds.

## Errors

All errors return a consistent JSON format with an appropriate HTTP status code:

\`\`\`json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message"
  }
}
\`\`\`
      `.trim(),
    },
    servers: [
      {
        url: '/api/v2',
        description: 'API v2',
      },
    ],
    tags: [
      { name: 'Events', description: 'Event management' },
      { name: 'Posts', description: 'Event posts and discussions' },
      { name: 'Replies', description: 'Post replies' },
      { name: 'Members', description: 'Event member management' },
      { name: 'Availability', description: 'Date availability voting' },
      {
        name: 'Groups',
        description: 'Formal community identity and ownership',
      },
      { name: 'Friends', description: 'Friend management' },
      { name: 'Add-ons', description: 'Event add-on management' },
      { name: 'Notifications', description: 'User notifications' },
      { name: 'Muting', description: 'Muting events and posts' },
      { name: 'Profile', description: 'User profiles' },
      { name: 'Settings', description: 'User settings' },
      { name: 'Themes', description: 'Custom themes' },
      { name: 'Invites', description: 'Event invitations' },
      {
        name: 'Invite lists',
        description:
          'Private creator-owned saved selections of existing people',
      },
      { name: 'Reports', description: 'Content reporting' },
      { name: 'Admin', description: 'Administrative operations' },
    ],
  });

  // Swagger UI
  app.get('/docs', swaggerUI({ url: '/api/v2/openapi.json' }));

  // Health check (no auth required)
  app.get('/health', c => {
    return c.json({
      status: 'ok',
      version: '2.0.0',
      capabilities: {
        communityContext: { version: 1, mutations: true, applications: 1 },
        groupInvites: { version: 1 },
        groupModeration: { version: 1 },
        accountResolution: {
          version: 1,
          pagination: true,
          finalRevalidation: true,
        },
        groupTransfers: { version: 1, retirement: true },
        groupApplications: { version: 1 },
        groupEventAudiences: { version: 1 },
        groupDiscovery: { version: 1 },
        groups: {
          version: 1,
          announcements: 1,
          forms: 1,
          polls: 1,
          lists: 1,
          discord: 1,
        },
        groupQuestionnaire: { version: 2 },
        discussion: { version: 1 },
        eventWrites: { version: 1 },
        groupEventCreation: { version: 1 },
        groupEventGuestInvites: { version: 1, policy: true },
        imageWrites: { version: 1 },
        eventManagement: { version: 1, pendingRsvpJoin: true },
        eventTransfers: { version: 1 },
        eventAdmission: { version: 1 },
        eventApplications: { version: 1 },
        socialWrites: { version: 1 },
        addonConfiguration: { version: 1 },
        addonParticipation: { version: 1 },
        addonAuthoring: { version: 1 },
        discordGuilds: { version: 1 },
        notificationControls: { version: 1 },
        attendanceWrites: { version: 1 },
        inviteWrites: { version: 1, retentionMs: 86400000 },
        inviteLists: { version: 2, retentionMs: 86400000 },
        eventCreationIdempotency: { version: 1, retentionMs: 86400000 },
      },
    });
  });

  app.route('/', createAccountResolutionRoutes());
  app.route('/', createCliAuthRoutes());

  // Mount route groups
  app.route('/', createEventTransferRoutes());
  app.route('/', createEventManagementRoutes());
  app.route('/', createEventApplicationRoutes());
  app.route('/', createEventRoutes());
  app.route('/', createImageRoutes());
  app.route('/', createPostRoutes());
  app.route('/', createReplyRoutes());
  app.route('/', createMemberRoutes());
  app.route('/', createAvailabilityRoutes());
  app.route('/', createFriendRoutes());
  app.route('/', createGroupAnnouncementRoutes());
  app.route('/', createGroupListRoutes());
  app.route('/', createGroupFormRoutes());
  app.route('/', createGroupPollRoutes());
  app.route('/', createGroupRoutes());
  app.route('/', createGroupDiscordRoutes());
  app.route('/', createGroupQuestionnaireRoutes());
  app.route('/', createGroupInviteRoutes());
  app.route('/', createGroupModerationRoutes());
  app.route('/', createGroupTransferRoutes());
  app.route('/', createGroupApplicationRoutes());
  app.route('/', createGroupEventAudienceRoutes());
  app.route('/', createBlockRoutes());
  app.route('/', createAddonRoutes());
  app.route('/', createAddonDefinitionRoutes());
  app.route('/', createAddonDiscordRoutes());
  app.route('/', createNotificationRoutes());
  app.route('/', createMutingRoutes());
  app.route('/', createProfileRoutes());
  app.route('/', createSettingsRoutes());
  app.route('/', createThemeRoutes());
  app.route('/', createInviteRoutes());
  app.route('/', createInviteListRoutes());
  app.route('/', createReportRoutes());
  app.route('/', createAdminRoutes());
  app.route('/', createUploadRoutes());

  // Register OpenAPI security scheme
  app.openAPIRegistry.registerComponent('securitySchemes', 'boundedBearer', {
    type: 'http',
    scheme: 'bearer',
    description:
      'Opaque delegated access token. Explicit Event/action/field grants and current authority apply; unsupported bounded operations are denied.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'apiKey', {
    type: 'apiKey',
    name: 'x-api-key',
    in: 'header',
    description:
      'Legacy collection key or bounded named grp_b_ key. New grants never inherit missing legacy permissions; see bounded authorization action/resource projections.',
  });

  return app;
}

/**
 * HTTP Action handler for the REST API
 *
 * This is the main entry point that Convex HTTP router uses.
 */
export const handler = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const strippedPath = url.pathname.replace(/^\/api\/v2/, '') || '/';

  const honoUrl = new URL(request.url);
  honoUrl.pathname = strippedPath;

  // Request supplies the Fetch init fields, including duplex for streamed bodies.
  // The cast bridges React Native's narrower ambient RequestInit body type.
  const publicPaths = ['/docs', '/openapi.json', '/health', '/'];
  const isPublicPath =
    request.method === 'OPTIONS' ||
    (request.method === 'POST' && strippedPath === '/auth/cli/exchange') ||
    publicPaths.some(
      p => strippedPath === p || strippedPath.startsWith('/docs')
    );

  if (!isPublicPath) {
    try {
      const auth = await validateRequestCredential(ctx, request);
      if (auth.credential.kind === 'bounded')
        return boundedCors(
          await handleBoundedRequest(
            ctx,
            request,
            auth.credential.credentialId as Id<'authorizationCredentials'>
          )
        );
      const app = createApiV2App(
        ctx,
        auth.userId,
        auth.personId,
        auth.credential
      );

      const modifiedRequest = new Request(
        honoUrl.toString(),
        request as unknown as RequestInit
      );

      return app.fetch(modifiedRequest);
    } catch (error) {
      if (error instanceof HTTPException) {
        return new Response(
          JSON.stringify({
            error: {
              code:
                error instanceof DelegatedCredentialError
                  ? error.code
                  : error.status === 403
                    ? 'FORBIDDEN'
                    : error.status === 429
                      ? 'RATE_LIMITED'
                      : 'UNAUTHORIZED',
              message: error.message,
            },
          }),
          {
            status: error.status,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'private, no-store',
              'Access-Control-Allow-Origin': '*',
              ...(error.getResponse().headers.has('Retry-After')
                ? {
                    'Retry-After': error
                      .getResponse()
                      .headers.get('Retry-After')!,
                  }
                : {}),
            },
          }
        );
      }
      throw error;
    }
  }

  const app = createApiV2App(ctx);
  const publicRequest = new Request(
    honoUrl.toString(),
    request as unknown as RequestInit
  );

  return app.fetch(publicRequest);
});

// API v2 reuses the existing v1 internal functions; only the HTTP contract is
// versioned.
