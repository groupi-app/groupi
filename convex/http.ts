import { submit as submitBugReport } from './bugReports/http';
import { stagingIdentity } from './staging/identity';
import { appUpload } from './files/uploads';
import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { authComponent, createAuth } from './auth';
import { handler as apiV1Handler } from './api/v1/index';
import { handler as apiV2Handler } from './api/v2/index';
import { internal } from './_generated/api';
import { inbox as appReviewInbox } from './appReview/http';
import {
  handler as discordActivityHandler,
  launchInteraction as discordActivityLaunch,
} from './discordActivity/http';
import { interactions as discordInteractions } from './discordInteractions/http';

/**
 * HTTP router for Convex
 *
 * This file configures HTTP endpoints including:
 * - Better Auth routes for authentication
 * - REST API v1 routes for public API access
 */

const http = httpRouter();
http.route({ path: '/bug-reports', method: 'POST', handler: submitBugReport });
http.route({
  path: '/bug-reports/receipt',
  method: 'POST',
  handler: submitBugReport,
});

http.route({
  path: '/.well-known/staging-identity',
  method: 'GET',
  handler: stagingIdentity,
});

http.route({
  path: '/api/discord-activity',
  method: 'POST',
  handler: discordActivityHandler,
});

http.route({
  path: '/api/discord-activity/interactions',
  method: 'POST',
  handler: discordActivityLaunch,
});

http.route({
  path: '/discord/interactions',
  method: 'POST',
  handler: discordInteractions,
});

http.route({
  path: '/app-review/inbox',
  method: 'GET',
  handler: appReviewInbox,
});
http.route({
  path: '/app-review/inbox',
  method: 'POST',
  handler: appReviewInbox,
});

// Register Better Auth routes
// This handles all auth endpoints like /api/auth/signin, /api/auth/signout, etc.
authComponent.registerRoutes(http, createAuth);

// REST API v1 routes
// These handle all /api/v1/* endpoints with API key authentication
http.route({
  path: '/api/v1/health',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  path: '/api/v1/docs',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  path: '/api/v1/openapi.json',
  method: 'GET',
  handler: apiV1Handler,
});

// Events routes
http.route({
  path: '/api/v1/events',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  path: '/api/v1/events',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/events/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/events/',
  method: 'PATCH',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/events/',
  method: 'DELETE',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/events/',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/events/',
  method: 'PUT',
  handler: apiV1Handler,
});

// Friends routes
http.route({
  path: '/api/v1/friends',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/friends/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/friends/',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/friends/',
  method: 'DELETE',
  handler: apiV1Handler,
});

// Posts routes
http.route({
  pathPrefix: '/api/v1/posts/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/posts/',
  method: 'PATCH',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/posts/',
  method: 'DELETE',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/posts/',
  method: 'POST',
  handler: apiV1Handler,
});

// Replies routes
http.route({
  pathPrefix: '/api/v1/replies/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/replies/',
  method: 'PATCH',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/replies/',
  method: 'DELETE',
  handler: apiV1Handler,
});

// Notifications routes
http.route({
  path: '/api/v1/notifications',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  path: '/api/v1/notifications',
  method: 'DELETE',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/notifications/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/notifications/',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/notifications/',
  method: 'DELETE',
  handler: apiV1Handler,
});

// Muting routes
http.route({
  path: '/api/v1/muting',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/muting/',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/muting/',
  method: 'DELETE',
  handler: apiV1Handler,
});

// Profile routes
http.route({
  path: '/api/v1/profile',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  path: '/api/v1/profile',
  method: 'PUT',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/profile/',
  method: 'GET',
  handler: apiV1Handler,
});

// Settings routes
http.route({
  pathPrefix: '/api/v1/settings/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/settings/',
  method: 'PUT',
  handler: apiV1Handler,
});

// Themes routes
http.route({
  path: '/api/v1/themes',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  path: '/api/v1/themes',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/themes/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/themes/',
  method: 'PUT',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/themes/',
  method: 'DELETE',
  handler: apiV1Handler,
});

// Invites routes (note: /events/:eventId/invites is covered by events pathPrefix)
http.route({
  pathPrefix: '/api/v1/invites/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/invites/',
  method: 'POST',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/invites/',
  method: 'DELETE',
  handler: apiV1Handler,
});

// Reports routes
http.route({
  path: '/api/v1/reports',
  method: 'POST',
  handler: apiV1Handler,
});

// Admin routes
http.route({
  pathPrefix: '/api/v1/admin/',
  method: 'GET',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/admin/',
  method: 'DELETE',
  handler: apiV1Handler,
});

http.route({
  pathPrefix: '/api/v1/admin/',
  method: 'PUT',
  handler: apiV1Handler,
});

// Handle OPTIONS for CORS preflight
http.route({
  pathPrefix: '/api/v1/',
  method: 'OPTIONS',
  handler: apiV1Handler,
});

// REST API v2 routes
// These handle all /api/v2/* endpoints with API key authentication
http.route({
  path: '/api/v2/health',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  path: '/api/v2/docs',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  path: '/api/v2/openapi.json',
  method: 'GET',
  handler: apiV2Handler,
});

// Events routes
http.route({
  path: '/api/v2/events',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  path: '/api/v2/events',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/events/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/events/',
  method: 'PATCH',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/events/',
  method: 'DELETE',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/events/',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/events/',
  method: 'PUT',
  handler: apiV2Handler,
});

// Friends routes
http.route({
  path: '/api/v2/friends',
  method: 'GET',
  handler: apiV2Handler,
});

// Private Invite list collection and lookup routes.
http.route({
  pathPrefix: '/api/v2/invite-lists/',
  method: 'POST',
  handler: apiV2Handler,
});
http.route({
  pathPrefix: '/api/v2/invite-lists/',
  method: 'PATCH',
  handler: apiV2Handler,
});
http.route({
  pathPrefix: '/api/v2/invite-lists/',
  method: 'DELETE',
  handler: apiV2Handler,
});
http.route({
  path: '/api/v2/invite-lists',
  method: 'GET',
  handler: apiV2Handler,
});
http.route({
  path: '/api/v2/invite-lists',
  method: 'POST',
  handler: apiV2Handler,
});
http.route({
  pathPrefix: '/api/v2/invite-lists/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/friends/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/friends/',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/friends/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Posts routes
http.route({
  pathPrefix: '/api/v2/posts/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/posts/',
  method: 'PATCH',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/posts/',
  method: 'DELETE',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/posts/',
  method: 'POST',
  handler: apiV2Handler,
});

// Replies routes
http.route({
  pathPrefix: '/api/v2/replies/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/replies/',
  method: 'PATCH',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/replies/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Notifications routes
http.route({
  path: '/api/v2/notifications',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  path: '/api/v2/notifications',
  method: 'DELETE',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/notifications/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/notifications/',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/notifications/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Muting routes
http.route({
  path: '/api/v2/muting',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/muting/',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/muting/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Profile routes
http.route({
  path: '/api/v2/profile',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  path: '/api/v2/profile',
  method: 'PUT',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/profile/',
  method: 'GET',
  handler: apiV2Handler,
});

// Settings routes
http.route({
  pathPrefix: '/api/v2/settings/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/settings/',
  method: 'PUT',
  handler: apiV2Handler,
});

// Themes routes
http.route({
  path: '/api/v2/themes',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  path: '/api/v2/themes',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/themes/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/themes/',
  method: 'PUT',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/themes/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Invites routes (note: /events/:eventId/invites is covered by events pathPrefix)
http.route({
  pathPrefix: '/api/v2/invites/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/invites/',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/invites/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Reports routes
http.route({
  path: '/api/v2/reports',
  method: 'POST',
  handler: apiV2Handler,
});

// Admin routes
http.route({
  pathPrefix: '/api/v2/admin/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/admin/',
  method: 'DELETE',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/admin/',
  method: 'PUT',
  handler: apiV2Handler,
});

// Route every remaining v2 request through Hono so future route groups cannot
// be omitted from this outer router and unknown paths use the v2 error shape.
http.route({
  path: '/api/v2',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/',
  method: 'GET',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/',
  method: 'POST',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/',
  method: 'PUT',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/',
  method: 'PATCH',
  handler: apiV2Handler,
});

http.route({
  pathPrefix: '/api/v2/',
  method: 'DELETE',
  handler: apiV2Handler,
});

// Handle OPTIONS for CORS preflight
http.route({
  pathPrefix: '/api/v2/',
  method: 'OPTIONS',
  handler: apiV2Handler,
});

// Public invite metadata endpoint for OpenGraph previews (no auth required)
const inviteMetaHandler = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const token = url.pathname.replace('/api/invite-meta/', '');

  if (!token) {
    return new Response(JSON.stringify({ error: 'Missing token' }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  const meta = await ctx.runQuery(internal.invites.rest.getInviteOgMeta, {
    token,
  });

  if (!meta) {
    return new Response(JSON.stringify({ error: 'Invite not found' }), {
      status: 404,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  return new Response(JSON.stringify(meta), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=300',
    },
  });
});

http.route({
  pathPrefix: '/api/invite-meta/',
  method: 'GET',
  handler: inviteMetaHandler,
});

http.route({ path: '/api/uploads/app', method: 'POST', handler: appUpload });
http.route({
  path: '/api/uploads/app',
  method: 'OPTIONS',
  handler: httpAction(
    async () =>
      new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      })
  ),
});
import { handler as delegatedSignInHandler } from './delegatedApps/http';
for (const method of ['GET', 'POST', 'OPTIONS'] as const)
  http.route({
    pathPrefix: '/oauth/',
    method,
    handler: delegatedSignInHandler,
  });
export default http;
