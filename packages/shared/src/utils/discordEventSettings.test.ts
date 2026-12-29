import {
  createDiscordEventDraft,
  updateDiscordEventDraft as update,
  validateDiscordEventDraft as validate,
} from './discordEventSettings';
import { expect, it } from 'vitest';

const server = { guildId: '123', guildName: 'Book Club' };
it('only enables direct admission by default for new setups', () => {
  expect(createDiscordEventDraft()).toMatchObject({
    admissionEnabled: true,
    admissionMode: 'direct',
    audience: 'all',
    publicationMode: 'full',
  });
  expect(createDiscordEventDraft(server)).toMatchObject({
    ...server,
    admissionEnabled: false,
    publicationMode: 'full',
  });
});

it('defaults restrictions to limited details and respects a deliberate full choice', () => {
  const draft = createDiscordEventDraft(server);
  const restricted = update(draft, { audience: 'selected' });
  expect(restricted.publicationMode).toBe('limited');
  expect(update(draft, { admissionMode: 'approval' }).publicationMode).toBe(
    'limited'
  );
  const full = update(restricted, { publicationMode: 'full' });
  expect(update(full, { roleIds: ['42'] }).publicationMode).toBe('full');
  expect(
    createDiscordEventDraft({ ...server, roleIds: ['42'] }).publicationMode
  ).toBe('limited');
  expect(
    createDiscordEventDraft({
      ...server,
      roleIds: ['42'],
      publicationMode: 'full',
    }).publicationMode
  ).toBe('full');
});

const saved = { ...server, admissionEnabled: true, roleIds: ['deleted', '42'] };
const other = { guildId: '456', guildName: 'Film Club' };
it('keeps missing role IDs on refresh and clears server-specific choices on switch', () => {
  const draft = createDiscordEventDraft(saved);
  expect(
    update(draft, { ...server, guildName: 'Reading Club' }).roleIds
  ).toEqual(['deleted', '42']);
  expect(update(draft, other)).toMatchObject({
    ...other,
    roleIds: [],
    audience: 'all',
  });
  expect(update(draft, { audience: 'all' }).roleIds).toEqual([]);
});

it('requires a server and never saves an empty selected audience as everyone', () => {
  expect(validate(createDiscordEventDraft())).toMatchObject({
    error: expect.stringMatching(/server/),
  });
  const draft = createDiscordEventDraft(saved);
  expect(validate(update(draft, { roleIds: [] }), saved)).toMatchObject({
    error: expect.stringMatching(/role/),
  });
  expect(validate(update(draft, { roleIds: ['deleted'] }), saved)).toEqual({
    config: {
      ...saved,
      roleIds: ['deleted'],
      admissionMode: 'direct',
      publicationMode: 'limited',
    },
  });
});

it('requires confirmation specific to the new server and access rules', () => {
  const switched = update(createDiscordEventDraft(saved), other);
  const { confirmation } = validate(switched, saved);
  expect(confirmation?.message).toContain('All members of Film Club can join');
  expect(validate(switched, saved, confirmation?.key).config).toMatchObject(
    other
  );
  for (const change of [
    { roleIds: ['77'] },
    { admissionMode: 'approval' as const },
    { guildId: '789', guildName: 'Chess Club' },
  ]) {
    expect(
      validate(update(switched, change), saved, confirmation?.key).confirmation
    ).toBeDefined();
  }
});

it('confirms enabling, adding eligible roles, lifting restrictions and skipping approval', () => {
  const draft = createDiscordEventDraft(saved);
  expect(validate(draft, server).confirmation).toBeDefined();
  expect(
    validate(draft, { ...saved, admissionMode: 'approval' }).confirmation
  ).toBeDefined();
  expect(
    validate(update(draft, { audience: 'all' }), saved).confirmation
  ).toBeDefined();
  expect(
    validate(
      update(draft, { roleIds: ['99'], admissionMode: 'approval' }),
      saved
    ).confirmation?.message
  ).toContain(
    'Members of Book Club with any selected role can request to join'
  );
  expect(
    validate(update(draft, { admissionEnabled: false }), saved).config
  ).toBeDefined();
  expect(validate(draft, { ...saved, roleIds: [] }).config).toBeDefined();
  expect(
    validate(update(draft, { roleIds: ['42', 'deleted'] }), saved).config
  ).toBeDefined();
});

it('explains the loss of the old server path when switching servers', () => {
  const draft = update(createDiscordEventDraft(saved), other);
  expect(validate(draft, saved).confirmation?.message).toContain(
    'Book Club will no longer grant access'
  );
});
