import { randomUUID } from 'node:crypto';
import { makeFunctionReference } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import { ConvexHttpClient } from 'convex/browser';

/**
 * Convex data seeder for E2E tests.
 *
 * Uses ConvexHttpClient to call test-only Convex mutations
 * for seeding test data and managing test state.
 *
 * IMPORTANT: The e2e mutations in Convex are guarded by E2E_TESTING env var.
 */
export class ConvexSeeder {
  private client: ConvexHttpClient;
  private fixtureKey: string;
  private readonly runId =
    process.env.GROUPI_TEST_RUN_ID ?? process.env.GITHUB_RUN_ID ?? randomUUID();
  private readonly attemptId = randomUUID();
  private fixtureIdPromise?: Promise<Id<'e2eFixtureAttempts'>>;
  private started = false;

  getFixtureId(): Promise<Id<'e2eFixtureAttempts'>> {
    this.started = true;
    this.fixtureIdPromise ??= this.client
      .mutation(
        makeFunctionReference<
          'mutation',
          { fixtureKey: string; runId: string; attemptId: string },
          Id<'e2eFixtureAttempts'>
        >('e2e/mutations:beginFixtureAttempt'),
        {
          fixtureKey: this.fixtureKey,
          runId: this.runId,
          attemptId: this.attemptId,
        }
      )
      .catch((error: unknown) => {
        this.fixtureIdPromise = undefined;
        throw error;
      });
    return this.fixtureIdPromise;
  }

  constructor() {
    const convexUrl =
      process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;

    if (!convexUrl) {
      throw new Error(
        'CONVEX_URL or NEXT_PUBLIC_CONVEX_URL environment variable is required'
      );
    }

    const fixtureKey = process.env.E2E_FIXTURE_KEY;
    if (!fixtureKey || fixtureKey.length < 32) {
      throw new Error(
        'E2E_FIXTURE_KEY with at least 32 characters is required for E2E fixtures'
      );
    }

    this.client = new ConvexHttpClient(convexUrl);
    this.fixtureKey = fixtureKey;
  }

  /**
   * Create a test session with user, person, and session token.
   * @param skipPerson - If true, skips creating person record (for onboarding tests)
   */
  async createTestSession(userData: {
    email: string;
    name?: string;
    username?: string;
    skipPerson?: boolean;
  }): Promise<{
    userId: string;
    personId: string | null;
    sessionToken: string;
  }> {
    const result = await this.client.mutation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      'e2e/mutations:createTestSession' as any,
      {
        fixtureKey: this.fixtureKey,
        fixtureId: await this.getFixtureId(),
        email: userData.email,
        name: userData.name || 'Test User',
        username: userData.username || userData.email.split('@')[0],
        skipPerson: userData.skipPerson || false,
      }
    );

    return result;
  }

  /**
   * Create a magic link token directly in Convex.
   * This bypasses email sending entirely - for E2E tests only.
   * @returns The magic link URL that can be used to authenticate
   */
  async createMagicLinkToken(email: string): Promise<string | null> {
    try {
      const result = await this.client.mutation(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        'e2e/mutations:createMagicLinkToken' as any,
        {
          fixtureKey: this.fixtureKey,
          fixtureId: await this.getFixtureId(),
          email,
        }
      );

      return result?.url ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Create a test event.
   */
  async createEvent(data: {
    creatorPersonId: string;
    title: string;
    description?: string;
    location?: string;
    chosenDateTime?: number;
  }): Promise<{
    eventId: string;
    membershipId: string;
  }> {
    const result = await this.client.mutation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      'e2e/mutations:seedEvent' as any,
      {
        fixtureKey: this.fixtureKey,
        fixtureId: await this.getFixtureId(),
        creatorPersonId: data.creatorPersonId,
        title: data.title,
        description: data.description || 'Test event description',
        location: data.location || 'Test Location',
        chosenDateTime: data.chosenDateTime,
      }
    );

    return result;
  }

  /**
   * Create a test post in an event.
   */
  async createPost(data: {
    eventId: string;
    authorPersonId: string;
    title: string;
    content: string;
  }): Promise<{
    postId: string;
  }> {
    const result = await this.client.mutation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      'e2e/mutations:seedPost' as any,
      {
        fixtureKey: this.fixtureKey,
        fixtureId: await this.getFixtureId(),
        ...data,
      }
    );

    return result;
  }

  /**
   * Create a test invite for an event.
   */
  async createInvite(data: {
    eventId: string;
    creatorMembershipId: string;
    name?: string;
    maxUses?: number;
  }): Promise<{
    inviteId: string;
    inviteToken: string;
  }> {
    const result = await this.client.mutation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      'e2e/mutations:seedInvite' as any,
      {
        fixtureKey: this.fixtureKey,
        fixtureId: await this.getFixtureId(),
        ...data,
      }
    );

    return result;
  }

  /**
   * Add a user as a member of an event.
   */
  async addMembership(data: {
    personId: string;
    eventId: string;
    role?: 'ORGANIZER' | 'MODERATOR' | 'ATTENDEE';
    rsvpStatus?: 'YES' | 'MAYBE' | 'NO' | 'PENDING';
  }): Promise<{
    membershipId: string;
  }> {
    const result = await this.client.mutation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      'e2e/mutations:seedMembership' as any,
      {
        fixtureKey: this.fixtureKey,
        fixtureId: await this.getFixtureId(),
        personId: data.personId,
        eventId: data.eventId,
        role: data.role || 'ATTENDEE',
        rsvpStatus: data.rsvpStatus || 'YES',
      }
    );

    return result;
  }

  /**
   * Return a sanitized receipt for the run artifact.
   */
  async cleanup() {
    if (!this.started) return;
    try {
      const fixtureId = await this.getFixtureId();
      const receipt = await this.client.mutation(
        makeFunctionReference<
          'mutation',
          { fixtureKey: string; fixtureId: Id<'e2eFixtureAttempts'> },
          {
            success: true;
            runId: string;
            attemptId: string;
            retiredAt: number;
          }
        >('e2e/mutations:cleanupFixtureAttempt'),
        { fixtureKey: this.fixtureKey, fixtureId }
      );
      if (
        receipt?.success !== true ||
        receipt.runId !== this.runId ||
        receipt.attemptId !== this.attemptId ||
        !Number.isFinite(receipt.retiredAt)
      )
        throw new Error('Fixture retirement was not confirmed');
      return receipt;
    } catch {
      throw new Error('Failed to confirm E2E fixture cleanup');
    }
  }
}
