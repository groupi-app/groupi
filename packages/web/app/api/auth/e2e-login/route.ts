import { NextRequest, NextResponse } from 'next/server';
import { ConvexHttpClient } from 'convex/browser';
import {
  fixtureLoginFailureHeader,
  fixtureOrigins,
  type FixtureLoginFailure,
} from '@/lib/fixture-origins';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';

/**
 * E2E Test Login Endpoint
 *
 * This endpoint is ONLY for E2E testing. It creates a magic link token directly
 * in Convex without sending email. The browser fixture verifies it once.
 *
 * SECURITY: This endpoint should only be available when E2E_TESTING is enabled.
 */

function fixtureKeysMatch(provided: string, expected: string): boolean {
  if (provided.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

// Hosted smoke checks read the same runtime switch as the write handler.
export function GET() {
  if (
    process.env.VERCEL_ENV !== 'preview' ||
    process.env.VERCEL_GIT_COMMIT_REF !== 'test'
  ) {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.json(
    { testAuthentication: process.env.E2E_TESTING === 'true' },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  // Guard: Only allow in E2E testing mode
  if (process.env.E2E_TESTING !== 'true') {
    return NextResponse.json(
      { error: 'E2E testing is not enabled' },
      { status: 403 }
    );
  }

  const fixtureKey = process.env.E2E_FIXTURE_KEY;
  const providedFixtureKey = request.headers.get('x-e2e-fixture-key') ?? '';
  if (
    !fixtureKey ||
    fixtureKey.length < 32 ||
    !fixtureKeysMatch(providedFixtureKey, fixtureKey)
  ) {
    return NextResponse.json(
      { error: 'E2E testing is not enabled' },
      { status: 403 }
    );
  }

  let failure: FixtureLoginFailure | undefined;
  try {
    const { origin, api: convexUrl } = fixtureOrigins(
      process.env.NEXT_PUBLIC_BASE_URL
    );
    // Next normalizes loopback hostnames in nextUrl. Check the incoming Host.
    if (request.headers.get('host') !== new URL(origin).host) {
      return NextResponse.json(
        { error: 'Invalid fixture origin' },
        { status: 403 }
      );
    }
    const { email, fixtureId } = await request.json();

    if (
      typeof email !== 'string' ||
      typeof fixtureId !== 'string' ||
      !email ||
      !fixtureId
    ) {
      return NextResponse.json(
        { error: 'Email and fixture attempt are required' },
        { status: 400 }
      );
    }

    const client = new ConvexHttpClient(convexUrl, {
      logger: false,
      async fetch(...args) {
        failure = 'backend-fixture-login-transport';
        const response = await fetch(...args);
        // Convex HTTP uses 560 when application code fails inside a function.
        failure =
          response.status === 560
            ? 'backend-fixture-login-mutation'
            : response.ok
              ? 'backend-fixture-login-response'
              : 'backend-fixture-login-http';
        return response;
      },
    });
    const tokenResult = await client.mutation(
      api.e2e.mutations.createMagicLinkToken,
      { fixtureKey, email, fixtureId: fixtureId as Id<'e2eFixtureAttempts'> }
    );

    if (!tokenResult?.url) {
      return NextResponse.json(
        { error: 'Failed to create magic link token' },
        {
          status: 500,
          headers: {
            [fixtureLoginFailureHeader]: 'backend-fixture-login-response',
          },
        }
      );
    }

    return NextResponse.json(
      { magicLinkUrl: tokenResult.url },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to create fixture login' },
      {
        status: 500,
        headers: failure ? { [fixtureLoginFailureHeader]: failure } : undefined,
      }
    );
  }
}
