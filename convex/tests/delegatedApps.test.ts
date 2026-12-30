import { afterEach, expect, test, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance, createTestUser } from './test_helpers';
import { secretHash } from '../authorization/model';
import type { Id } from '../_generated/dataModel';
import type { Infer } from 'convex/values';
import { scope } from '../delegatedApps/contracts';
const register = api.delegatedApps.mutations.registerApp;
const list = api.delegatedApps.queries.listOwnedApps;

afterEach(() => vi.unstubAllEnvs());

test('delegated artifacts expire before the sweep and pruning preserves live artifacts and revocations', async () => {
  const t = createTestInstance();
  const now = Date.now();
  const { expired, active, revocation } = await t.run(async ctx => ({
    expired: await ctx.db.insert('delegatedArtifacts', {
      model: 'ReplayDetection',
      key: 'expired',
      payload: JSON.stringify({ iss: 'test-issuer' }),
      expiresAt: now - 1,
    }),
    active: await ctx.db.insert('delegatedArtifacts', {
      model: 'ReplayDetection',
      key: 'active',
      payload: JSON.stringify({ iss: 'test-issuer' }),
      expiresAt: now + 60 * 60 * 1000,
    }),
    revocation: await ctx.db.insert('delegatedRevocations', {
      grantKey: 'revoked',
      revokedAt: now - 60 * 60 * 1000,
    }),
  }));

  expect(
    await t.query(internal.delegatedApps.storage.find, {
      model: 'ReplayDetection',
      keyHash: 'expired',
      now,
    })
  ).toBeNull();
  expect(await t.run(ctx => ctx.db.get(expired))).toMatchObject({
    key: 'expired',
  });

  await t.mutation(internal.delegatedApps.storage.pruneExpired, {});

  expect(await t.run(ctx => ctx.db.get(expired))).toBeNull();
  expect(await t.run(ctx => ctx.db.get(active))).toMatchObject({
    key: 'active',
  });
  expect(await t.run(ctx => ctx.db.get(revocation))).toMatchObject({
    grantKey: 'revoked',
  });
});

test('registration keeps testing apps private to their owner and rejects wildcard callbacks', async () => {
  const t = createTestInstance();
  const owner = await createTestUser(t);
  const stranger = await createTestUser(t);
  const authenticated = t.withIdentity({ subject: owner.userId });
  await expect(
    authenticated.mutation(register, {
      name: 'Calendar',
      purpose: 'Display my events',
      clientType: 'native',
      redirectUris: ['https://*.example.com/callback'],
    })
  ).rejects.toThrow('callback');
  const appId = await authenticated.mutation(register, {
    name: 'Calendar',
    purpose: 'Display my events',
    clientType: 'native',
    redirectUris: ['https://app.example.com/callback'],
  });
  expect(await authenticated.query(list, {})).toMatchObject([
    { _id: appId, status: 'testing', reviewStatus: 'not-requested' },
  ]);
  expect(
    await t.withIdentity({ subject: stranger.userId }).query(list, {})
  ).toEqual([]);
  await expect(
    t.mutation(register, {
      name: 'Calendar',
      purpose: 'Display my events',
      clientType: 'native',
      redirectUris: ['https://app.example.com/callback'],
    })
  ).rejects.toThrow('Authentication required');
});

test('only platform administrators can review apps, and rejected wider access preserves owner-only testing', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'app-review-owner');
  const operator = await createAuthAccount(t, 'app-review-operator');
  const appId = await owner.auth.mutation(
    api.delegatedApps.mutations.registerApp,
    {
      name: 'Calendar',
      purpose: 'Read chosen events',
      clientType: 'native',
      redirectUris: ['com.example.calendar:/callback'],
    }
  );
  await owner.auth.mutation(api.delegatedApps.mutations.requestReview, {
    appId,
  });
  expect(
    await owner.auth.query(api.delegatedApps.queries.listReviewableApps, {})
  ).toEqual([]);
  await expect(
    owner.auth.mutation(api.delegatedApps.mutations.reviewApp, {
      appId,
      status: 'approved',
    })
  ).rejects.toThrow('Platform administrator required');
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: '_id', operator: 'eq', value: operator.user._id }],
      update: { role: 'admin' },
    },
  });
  const pending = await operator.auth.query(
    api.delegatedApps.queries.listReviewableApps,
    {}
  );
  expect(pending).toMatchObject([
    {
      _id: appId,
      ownerDisplayName: 'app-review-owner',
      reviewStatus: 'pending',
      status: 'testing',
    },
  ]);
  expect(pending[0]).not.toHaveProperty('publicJwks');
  await operator.auth.mutation(api.delegatedApps.mutations.reviewApp, {
    appId,
    status: 'rejected',
  });
  expect(
    await owner.auth.query(api.delegatedApps.queries.listOwnedApps, {})
  ).toMatchObject([{ status: 'testing', reviewStatus: 'rejected' }]);
  await owner.auth.mutation(api.delegatedApps.mutations.requestReview, {
    appId,
  });
  await operator.auth.mutation(api.delegatedApps.mutations.reviewApp, {
    appId,
    status: 'approved',
  });
  expect(
    await owner.auth.query(api.delegatedApps.queries.listOwnedApps, {})
  ).toMatchObject([{ status: 'approved', reviewStatus: 'reviewed' }]);
  await operator.auth.mutation(api.delegatedApps.mutations.reviewApp, {
    appId,
    status: 'suspended',
  });
  expect(
    await owner.auth.query(api.delegatedApps.queries.listOwnedApps, {})
  ).toMatchObject([{ status: 'suspended' }]);
});

test('only administrators configure hosted appearance and interaction metadata expires closed', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'hosted-owner');
  const administrator = await createAuthAccount(t, 'hosted-admin');
  const appId = await owner.auth.mutation(register, {
    name: 'Reading Circle',
    purpose: 'Connect the community',
    clientType: 'native',
    redirectUris: ['https://reading.example/callback'],
  });
  const appearance = {
    brandName: 'Reading Circle',
    accent: '#991b1b',
    senderName: 'Reading Circle',
    statusReturnUrl: 'https://reading.example/community/application',
  };
  await expect(
    owner.auth.mutation(api.delegatedApps.hosted.configureAppearance, {
      appId,
      appearance,
    })
  ).rejects.toThrow('Platform administrator');
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: '_id', operator: 'eq', value: administrator.user._id }],
      update: { role: 'admin' },
    },
  });
  for (const url of [
    'https://evil.example/status',
    'http://reading.example/status',
    'https://user@reading.example/status',
    'https://reading.example/status#redirect',
  ]) {
    await expect(
      administrator.auth.mutation(
        api.delegatedApps.hosted.configureAppearance,
        { appId, appearance: { ...appearance, statusReturnUrl: url } }
      )
    ).rejects.toThrow('approved HTTPS app origin');
  }
  await administrator.auth.mutation(
    api.delegatedApps.hosted.configureAppearance,
    { appId, appearance }
  );
  await administrator.auth.mutation(api.delegatedApps.mutations.reviewApp, {
    appId,
    status: 'approved',
  });
  const requestId = await t.run(ctx =>
    ctx.db.insert('delegatedConsentRequests', {
      interactionId: 'trusted-hosted-interaction',
      appId,
      instanceId: 'https://issuer.example/oidc',
      requestedScopes: ['openid'],
      expiresAt: Date.now() + 60000,
    })
  );
  expect(
    await t.query(api.delegatedApps.hosted.getAppearance, {
      interactionId: 'trusted-hosted-interaction',
    })
  ).toMatchObject({
    appName: 'Reading Circle',
    appearance,
    providerName: 'Groupi',
  });
  await t.run(ctx => ctx.db.patch(requestId, { expiresAt: Date.now() - 1 }));
  expect(
    await t.query(api.delegatedApps.hosted.getAppearance, {
      interactionId: 'trusted-hosted-interaction',
    })
  ).toBeNull();
});

test('hosted sender configuration cannot inject another mailbox or control characters', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const administrator = await createAuthAccount(t, 'sender-admin');
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: '_id', operator: 'eq', value: administrator.user._id }],
      update: { role: 'admin' },
    },
  });
  const appId = await administrator.auth.mutation(register, {
    name: 'Reading Circle',
    purpose: 'Community sign-in',
    clientType: 'native',
    redirectUris: ['https://reading.example/callback'],
  });
  await expect(
    administrator.auth.mutation(api.delegatedApps.hosted.configureAppearance, {
      appId,
      appearance: {
        brandName: 'Reading Circle',
        senderName: 'Reading Circle, attacker@example.test',
        accent: '#991b1b',
      },
    })
  ).rejects.toThrow('sender');
});

async function rememberedConsentFixture() {
  const issuer = 'https://consent.example/oauth';
  vi.stubEnv('DELEGATED_ISSUER', issuer);
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'remembered-consent-owner');
  const appId = await owner.auth.mutation(register, {
    name: 'Community connection',
    purpose: 'Read my community context',
    clientType: 'native',
    redirectUris: ['https://community.example/callback'],
  });
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Remembered community',
  });
  async function prepare(
    interactionId: string,
    options: {
      scopes?: Infer<typeof scope>[];
      groupId?: Id<'groups'>;
      instanceId?: string;
      appId?: Id<'delegatedApps'>;
      forceConsent?: boolean;
      forceLogin?: boolean;
    } = {}
  ) {
    await t.mutation(internal.delegatedApps.storage.prepareConsent, {
      interactionId,
      appId: options.appId ?? appId,
      instanceId: options.instanceId ?? issuer,
      requestedScopes: options.scopes ?? ['openid', 'groups.context.read'],
      selectedGroupId: options.groupId ?? groupId,
      expiresAt: Date.now() + 60000,
      ...(options.forceConsent === undefined
        ? {}
        : { forceConsent: options.forceConsent }),
      ...(options.forceLogin === undefined
        ? {}
        : { forceLogin: options.forceLogin }),
    });
  }
  async function finalize(interactionId: string, resumeUrl: string) {
    const ticket = new URL(resumeUrl).searchParams.get('approval');
    expect(ticket).toBeTypeOf('string');
    await t.mutation(internal.delegatedApps.storage.finalizeConsent, {
      interactionId,
      ticketHash: await secretHash(ticket!),
      instanceId: issuer,
      appId,
    });
  }
  await prepare('original-consent');
  const original = await owner.auth.mutation(
    api.delegatedApps.mutations.approveConsent,
    {
      interactionId: 'original-consent',
      actions: ['groups.context.read'],
      selector: { kind: 'selected-group', groupId },
      background: false,
    }
  );
  await finalize('original-consent', original.resumeUrl);
  const [connection] = await owner.auth.query(
    api.delegatedApps.queries.listConnections,
    { now: Date.now() }
  );
  return { t, owner, appId, groupId, issuer, prepare, finalize, connection };
}

test('saved selected-Group consent returns a fresh browser-bound ticket and reuses one authoritative grant', async () => {
  const f = await rememberedConsentFixture();
  await f.prepare('returning-browser');
  expect(
    await f.owner.auth.query(api.delegatedApps.queries.getConsentRequest, {
      interactionId: 'returning-browser',
    })
  ).toMatchObject({ canResume: true, forceLogin: false });
  const resume = await f.owner.auth.mutation(
    api.delegatedApps.mutations.resumeConsent,
    { interactionId: 'returning-browser' }
  );
  expect(resume).not.toBeNull();
  expect(new URL(resume!.resumeUrl).origin).toBe(new URL(f.issuer).origin);
  const before = await f.t.run(ctx =>
    ctx.db
      .query('delegatedConsentRequests')
      .withIndex('by_interactionId', q =>
        q.eq('interactionId', 'returning-browser')
      )
      .unique()
  );
  expect(before?.decision).toBeUndefined();
  await f.finalize('returning-browser', resume!.resumeUrl);
  const saved = await f.t.run(async ctx => ({
    requests: await ctx.db.query('delegatedConsentRequests').collect(),
    bindings: await ctx.db.query('delegatedGrantBindings').collect(),
    grants: await ctx.db.query('authorizationGrants').collect(),
  }));
  expect(saved.bindings).toHaveLength(1);
  expect(saved.grants).toHaveLength(1);
  expect(
    saved.requests.find(r => r.interactionId === 'returning-browser')
  ).toMatchObject({ decision: 'approved', grantId: f.connection.grantId });
  expect(saved.grants[0].expiresAt).toBe(f.connection.expiresAt);
  await expect(
    f.finalize('returning-browser', resume!.resumeUrl)
  ).rejects.toThrow('approval');
});

test.each([
  'new-action',
  'background-access',
  'different-group',
  'different-app',
  'different-account',
  'different-instance',
  'force-consent',
  'force-login',
] as const)('saved consent requires a new decision for %s', async change => {
  const f = await rememberedConsentFixture();
  const interactionId = `changed-${change}`;
  if (change === 'new-action')
    await f.prepare(interactionId, {
      scopes: ['openid', 'groups.context.read', 'groups.events.read'],
    });
  else if (change === 'background-access')
    await f.prepare(interactionId, {
      scopes: ['openid', 'groups.context.read', 'offline_access'],
    });
  else if (change === 'different-group') {
    const groupId = await f.owner.auth.mutation(
      api.groups.mutations.createGroup,
      {
        name: 'Other community',
      }
    );
    await f.prepare(interactionId, { groupId });
  } else if (change === 'different-app') {
    const appId = await f.owner.auth.mutation(register, {
      name: 'Other app',
      purpose: 'Other community client',
      clientType: 'native',
      redirectUris: ['https://other-app.example/callback'],
    });
    await f.prepare(interactionId, { appId });
  } else if (change === 'different-instance')
    await f.prepare(interactionId, {
      instanceId: 'https://other.example/oauth',
    });
  else if (change === 'force-consent')
    await f.prepare(interactionId, { forceConsent: true });
  else if (change === 'force-login')
    await f.prepare(interactionId, { forceLogin: true });
  else await f.prepare(interactionId);
  const reader =
    change === 'different-account'
      ? (await createAuthAccount(f.t, 'other-consent-account')).auth
      : f.owner.auth;
  if (change === 'different-account')
    await f.t.run(ctx => ctx.db.patch(f.appId, { status: 'approved' }));
  const request = await reader.query(
    api.delegatedApps.queries.getConsentRequest,
    {
      interactionId,
    }
  );
  expect(request?.canResume ?? false).toBe(false);
  if (change === 'force-login') expect(request?.forceLogin).toBe(true);
  expect(
    await reader.mutation(api.delegatedApps.mutations.resumeConsent, {
      interactionId,
    })
  ).toBeNull();
});

test.each(['revoked', 'expired', 'inactive-binding', 'suspended-app'] as const)(
  'a %s connection cannot silently authorize another return',
  async change => {
    const f = await rememberedConsentFixture();
    await f.prepare('unavailable-connection');
    if (change === 'revoked')
      await f.owner.auth.mutation(api.delegatedApps.mutations.disconnect, {
        grantId: f.connection.grantId,
      });
    else if (change === 'expired')
      await f.t.run(ctx =>
        ctx.db.patch(f.connection.grantId, {
          expiresAt: Date.now() - 1,
        })
      );
    else if (change === 'inactive-binding')
      await f.t.run(async ctx => {
        const binding = await ctx.db
          .query('delegatedGrantBindings')
          .withIndex('by_grantId', q => q.eq('grantId', f.connection.grantId))
          .unique();
        await ctx.db.patch(binding!._id, { active: false });
      });
    else await f.t.run(ctx => ctx.db.patch(f.appId, { status: 'suspended' }));
    const request = await f.owner.auth.query(
      api.delegatedApps.queries.getConsentRequest,
      {
        interactionId: 'unavailable-connection',
      }
    );
    expect(request?.canResume ?? false).toBe(false);
    expect(
      await f.owner.auth.mutation(api.delegatedApps.mutations.resumeConsent, {
        interactionId: 'unavailable-connection',
      })
    ).toBeNull();
  }
);

test('disconnect after a remembered approval ticket is issued prevents finalization', async () => {
  const f = await rememberedConsentFixture();
  await f.prepare('revoked-during-return');
  const resume = await f.owner.auth.mutation(
    api.delegatedApps.mutations.resumeConsent,
    {
      interactionId: 'revoked-during-return',
    }
  );
  expect(resume).not.toBeNull();
  await f.owner.auth.mutation(api.delegatedApps.mutations.disconnect, {
    grantId: f.connection.grantId,
  });
  await expect(
    f.finalize('revoked-during-return', resume!.resumeUrl)
  ).rejects.toThrow();
  const requests = await f.t.run(ctx =>
    ctx.db.query('delegatedConsentRequests').collect()
  );
  expect(
    requests.find(r => r.interactionId === 'revoked-during-return')?.decision
  ).toBeUndefined();
});
