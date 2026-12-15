# Discord integration design

This working design records the agreed scope for personal notifications and event participation in Discord.

## Personal notifications and attendee actions

A person can link their Discord account, explicitly enable Discord DMs, and choose which notification types to receive. Setup sends a test DM. The method applies across their events, including events without the Discord add-on.

Setup starts in Groupi notification settings or from a private response to a Discord command. Someone starting in Discord can sign in or create a Groupi account, confirm the link, and continue to their events. DM setup preselects event reminders, date confirmations, date changes, and dates reopened for voting. The person can adjust each type before the test message.

Each notification DM offers **Manage notifications** to change notification types or turn off Discord DMs. Groupi shows a failed setup test and offers a retry. Linking a different Discord account requires fresh opt-in and a successful test before Groupi sends event details to that account.

When Discord definitively refuses delivery, Groupi pauses DMs, preserves the person's preferences, and shows **Discord DMs paused** in settings. A successful test resumes future notifications. Missed reminders expire. Temporary failures can retry while the notification is timely.

The first interactive release lets attendees view their upcoming events, RSVP, and submit availability for proposed dates. Attendees can act from a relevant notification or invoke a command independently of their DM preference. Personal event lists and responses to personal commands are visible only to the person using them. Sharing event information with a channel requires a deliberate action by someone with permission in Groupi.

An RSVP button saves immediately, confirms the saved response privately, and lets the attendee change it. For proposed dates, the attendee reviews their existing answers, edits them, and saves once.

Buttons check current event access and state when used. An old availability prompt for a now-scheduled event shows the confirmed date and offers to RSVP. Someone who has lost access receives a private explanation without current event details.

The attendee commands are `/event list`, `/event rsvp`, and `/event availability`. All three respond privately. The event list includes upcoming events and events still collecting availability.

The first release includes `/event invite` in server channels, one-to-one DMs, and group DMs. The caller privately searches events they have permission to invite people to. Submitting the selected event creates a fresh invitation link and posts the event title and link to the current conversation. If Discord permits only a private response, Groupi returns a copyable link and tells the caller it was not posted.

The link defaults to unlimited uses and no expiration. The caller can set `expires` and `max_uses` in the command. A forwarded link works under the same limits as the original.

## Shared date-planning prototype

Explore a Discord Activity where attendees open the same Groupi event, enter their own availability, and see the overlap update during a call. The prototype should establish whether doing this together in Discord makes choosing a date easier. [Discord Activities](https://docs.discord.com/developers/activities/overview)

Groupi verifies each participant's event access before showing event details. Totals include saved responses from all attendees, including people outside the call. Each participant edits their own availability.

The person starting the Activity privately selects an event that is collecting availability. Other participants join that same event. A participant without access sees a private explanation. Someone with invite permission can invite them through `/event invite`.

A participant with permission to finalize the date can select a proposal, review it, and confirm it for the event. Everyone viewing the event in the Activity then sees the confirmed date.

Personal DMs and slash commands can ship independently of the Activity. To evaluate the prototype, two event members join the same session on desktop and mobile. They see an absent attendee's saved vote in the totals, update their own answers, and see totals change on both devices. An authorized participant confirms a date and both participants see the same date in the Activity and Groupi.

## Test deployment setup

Discord exposes one HTTP Interactions Endpoint URL for each application. Groupi supports the existing Groupi Discord application for both event commands and Activity launches. A separate Activity application can also use its own endpoint. [Discord interaction delivery](https://docs.discord.com/developers/interactions/receiving-and-responding)

### Event commands and personal DMs

- Use the Discord application already configured for Groupi account linking. On the test Convex deployment, `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` configure OAuth, `DISCORD_PUBLIC_KEY` verifies incoming interactions, and `DISCORD_BOT_TOKEN` sends DMs. The existing `SITE_URL` and `BETTER_AUTH_SECRET` supply the site origin and sign the account-link continuation. Keep credentials server-side.
- Set the application's Interactions Endpoint URL to `https://<test-convex-site-host>/discord/interactions`. Enable guild and user installs and the `applications.commands` scope for the test contexts. Inspect the command payload locally with `node scripts/register-discord-event-command.mjs --dry-run`. It should declare `list`, `rsvp`, `availability`, and `invite`, with server, bot DM, and private channel contexts. The same script without `--dry-run` uses `DISCORD_CLIENT_ID` and `DISCORD_BOT_TOKEN` to register the global `/event` command on the configured application. Do that only against the intended test application. [Discord application commands](https://docs.discord.com/developers/interactions/application-commands)
- If the conversation only supports private replies, the invite command returns a copyable link and says it was not posted. If Discord refuses DM delivery, Groupi pauses the method, retains the recipient's choices, and resumes future delivery after a successful test. Missed reminders expire.

### Shared planning Activity

- Enable Activities on the application that will host the prototype. Set `NEXT_PUBLIC_DISCORD_ACTIVITY_CLIENT_ID` on the test web deployment to this application's ID. On test Convex, set `DISCORD_ACTIVITY_CLIENT_ID`, `DISCORD_ACTIVITY_CLIENT_SECRET`, and `DISCORD_ACTIVITY_BOT_TOKEN` for that same application. The test web host and Convex HTTP Actions host must be reachable from Discord. [Discord Activity setup](https://docs.discord.com/developers/activities/building-an-activity)
- Under Activities → URL Mappings, route `/` to the test Groupi web host and `/activity-api` to the test Convex HTTP Actions host. The root redirect forwards framed launches with `frame_id` and `instance_id` to `/discord-activity`. The Activity sends requests to `/activity-api/api/discord-activity`, which the proxy forwards to `/api/discord-activity` on Convex. [Discord Activity networking](https://docs.discord.com/developers/activities/development-guides/networking)
- **Shared application.** Keep `https://<test-convex-site-host>/discord/interactions` as the application's endpoint. Set `DISCORD_ACTIVITY_CLIENT_ID`, `DISCORD_ACTIVITY_CLIENT_SECRET`, and `DISCORD_ACTIVITY_BOT_TOKEN` to the same values as `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and `DISCORD_BOT_TOKEN`, respectively. The Activity reads its own variable names. The shared endpoint verifies both command and launch signatures with `DISCORD_PUBLIC_KEY`.
- **Separate application.** Keep the event application's endpoint at `/discord/interactions`. On the Activity application set the endpoint to `https://<test-convex-site-host>/api/discord-activity/interactions` and set `DISCORD_ACTIVITY_PUBLIC_KEY` on Convex to that application's public key. Use the separate application's own credentials for the Activity variables.
- On the Activity application, enable the application handler on the global Primary Entry Point command. Discord normally creates a default Launch command when Activities are enabled. Find its ID in the global commands list, then update it with `PATCH /applications/<application-id>/commands/<command-id>` and `{"handler": 1}` (`APP_HANDLER`). The Groupi registration script registers `/event`. The Activity entry point is configured separately. Groupi verifies the signed launch, responds to Discord with callback type 12 (`LAUNCH_ACTIVITY`), and records the returned Activity instance ID and the identity of the person who launched it. A missing Activity configuration leaves the prototype unavailable. When Discord authorization fails, reopen the Activity to retry. [Discord Entry Point commands](https://docs.discord.com/developers/interactions/application-commands#entry-point-commands)

### Deferred live acceptance

Live Discord verification is deferred. With two authorized Discord accounts, confirm private event lists and responses, actual DM delivery and actions for an Event without the Discord add-on, and invitation visibility in a server channel, one-to-one DM, group DM, and a context limited to private replies. For the Activity, join one instance from desktop and mobile, verify a saved vote from an absent attendee is counted, edit each participant's own answers, and confirm a date with scheduling permission. Verify both clients and Groupi agree, and verify a person without access receives no event details.
