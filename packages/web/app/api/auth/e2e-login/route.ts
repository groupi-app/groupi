import { NextRequest, NextResponse } from 'next/server';
import { ConvexHttpClient } from 'convex/browser';

/**
 * E2E Test Login Endpoint
 *
 * This endpoint is ONLY for E2E testing. It creates a magic link token directly
 * in Convex without sending email. The browser fixture verifies it once.
 *
 * SECURITY: This endpoint should only be available when E2E_TESTING is enabled.
 */

// Check if E2E testing is enabled
const isE2EEnabled = process.env.E2E_TESTING === 'true';

function fixtureKeysMatch(provided: string, expected: string): boolean {
  if (provided.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function POST(request: NextRequest) {
  // Guard: Only allow in E2E testing mode
  if (!isE2EEnabled) {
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

  try {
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

    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!convexUrl) {
      return NextResponse.json(
        { error: 'E2E fixture access is not configured' },
        { status: 500 }
      );
    }

    const client = new ConvexHttpClient(convexUrl);

    // Create a magic link token directly in Convex (bypasses email sending)
    const tokenResult = await client.mutation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      'e2e/mutations:createMagicLinkToken' as any,
      { fixtureKey, email, fixtureId }
    );

    if (!tokenResult?.url) {
      return NextResponse.json(
        { error: 'Failed to create magic link token' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { magicLinkUrl: tokenResult.url },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to create fixture login' },
      { status: 500 }
    );
  }
}
