// @vitest-environment node
import { expect, it } from 'vitest';
import { api } from '../_generated/api';
import { cliRestBridge } from './cli-rest-bridge.helpers';

it('creates a Group Event with the public CLI and preserves its replay identifier', async () => {
  const bridge = await cliRestBridge();
  try {
    const owner = await bridge.actor('cli-group-create-owner');
    const groupId = await owner.auth.mutation(
      api.groups.mutations.createGroup,
      { name: 'CLI community' }
    );
    const requestId = `${Date.now()}.${crypto.randomUUID()}`;
    const args = [
      'events',
      'create',
      '--title',
      'CLI Group plans',
      '--category',
      'group',
      '--group',
      bridge.wireId(groupId),
      '--request-id',
      requestId,
    ];
    const first = await bridge.cli(owner.rawKey, args);
    expect(first.code, first.stderr).toBe(0);
    const result = JSON.parse(first.stdout);
    expect(result.requestId).toBe(requestId);
    const replay = await bridge.cli(owner.rawKey, args);
    expect(replay.code, replay.stderr).toBe(0);
    expect(JSON.parse(replay.stdout)).toEqual(result);
    expect(
      await bridge.t.run(ctx => ctx.db.get(bridge.id<'events'>(result.eventId)))
    ).toMatchObject({
      category: 'GROUP',
      groupId,
      visibility: 'PRIVATE',
      admissionPolicy: 'DIRECT',
    });
    expect(
      await bridge.t.run(ctx =>
        ctx.db.get(bridge.id<'memberships'>(result.membershipId))
      )
    ).toMatchObject({ rsvpStatus: 'PENDING', personId: owner.personId });
    const invalid = await bridge.cli(owner.rawKey, [
      'events',
      'create',
      '--title',
      'Ambiguous',
      '--group',
      bridge.wireId(groupId),
    ]);
    expect(invalid.code).toBe(2);
    expect(invalid.stderr).toContain('--category');
    expect(
      await bridge.t.run(ctx => ctx.db.query('events').collect())
    ).toHaveLength(1);
  } finally {
    await bridge.close();
  }
}, 40000);
