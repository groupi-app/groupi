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
