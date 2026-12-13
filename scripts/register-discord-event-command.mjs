import { parseArgs } from 'node:util';
import { rsvpCommand } from './discord-event-commands/rsvp.mjs';

const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' } } });

// POST upserts only the global command with this name and type.
const eventCommand = {
  type: 1,
  name: 'event',
  description: 'Find and manage your Groupi events',
  integration_types: [0, 1], // Guild install and user install
  contexts: [0, 1, 2], // Guild, bot DM, and private channels (including group DMs)
  options: [
    { type: 1, name: 'list', description: 'Privately list your Groupi events' },
    rsvpCommand,
    {
      type: 1,
      name: 'availability',
      description: 'Privately review and edit your proposed dates',
    },
    {
      type: 1,
      name: 'invite',
      description: 'Create and share an invite in this conversation',
      options: [
        {
          type: 3,
          name: 'event',
          description: 'The Groupi event to invite people to',
          required: true,
          autocomplete: true,
        },
        {
          type: 3,
          name: 'expires',
          description:
            'Optional expiry with a timezone, for example 2027-01-01T18:00:00Z',
        },
        {
          type: 4,
          name: 'max_uses',
          description: 'Optional maximum number of people who can use the link',
          min_value: 1,
          max_value: 10000,
        },
      ],
    },
  ],
};

if (values['dry-run']) {
  console.log(JSON.stringify(eventCommand, null, 2));
} else {
  const applicationId = process.env.DISCORD_CLIENT_ID;
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!applicationId || !/^\d{1,20}$/.test(applicationId) || !token) {
    console.error(
      'Set DISCORD_CLIENT_ID and DISCORD_BOT_TOKEN before registering.'
    );
    process.exitCode = 1;
  } else {
    const response = await fetch(
      `https://discord.com/api/v10/applications/${applicationId}/commands`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bot ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventCommand),
      }
    );
    if (response.ok) {
      console.log('Registered the global Groupi /event command.');
    } else {
      console.error(
        `Discord command registration failed with HTTP ${response.status}.`
      );
      process.exitCode = 1;
    }
  }
}
