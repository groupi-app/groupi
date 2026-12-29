import { expect, it } from 'vitest';
import { buildDiscordPublication } from './discord-publication';

const event = {
  title: 'Reading night',
  location: 'Private address',
  description: 'Door code',
  eventUrl: 'https://groupi.gg/event/123',
};

it('defaults restricted announcements to limited details and an ordinary Groupi link', () => {
  expect(
    buildDiscordPublication(event, {
      admissionEnabled: true,
      admissionMode: 'approval',
    })
  ).toEqual({
    name: 'Reading night',
    location: 'See Groupi',
    publicationMode: 'limited',
    description: 'Request to join on Groupi: https://groupi.gg/event/123',
    chosenDateTime: null,
    chosenEndDateTime: null,
  });
});

it('preserves legacy details and reserves space for the link on long full announcements', () => {
  expect(buildDiscordPublication(event, {})).toMatchObject({
    description: 'Door code\n\nView on Groupi: https://groupi.gg/event/123',
    location: 'Private address',
  });
  const config = { admissionEnabled: true, roleIds: ['role'] };
  expect(buildDiscordPublication(event, config).location).toBe('See Groupi');
  const full = buildDiscordPublication(
    { ...event, description: 'a'.repeat(2000) },
    { ...config, publicationMode: 'full' }
  );
  expect(full.description.length).toBeLessThanOrEqual(1000);
  expect(
    full.description.endsWith('Join on Groupi: https://groupi.gg/event/123')
  ).toBe(true);
});
