import { parseArgs } from 'node:util';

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
    {
      type: 1,
      name: 'availability',
      description: 'Privately review and edit your proposed dates',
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
