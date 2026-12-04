import {
  Groupi,
  type EventCreateResponse,
  type EventSummary,
} from '../src/index.js';
const client = new Groupi({
  instance: 'https://example.com',
  credential: { type: 'apiKey', key: 'key' },
});
const created: Promise<EventCreateResponse> = client.createEvent({
  body: { title: 'Dinner' },
});
const events: AsyncIterable<EventSummary> = client.iterateEvents({ limit: 20 });
client.createEvent({
  body: {
    title: 'Community plans',
    category: 'GROUP',
    groupId: 'selected-group',
  },
});
client.createEvent({
  // @ts-expect-error creation categories are a closed public enum
  body: { title: 'Invalid category', category: 'PUBLIC_GROUP' },
});
// @ts-expect-error an event title must be a string
client.createEvent({ body: { title: 123 } });
// @ts-expect-error event IDs are explicit path parameters
client.getEvent({ path: { wrongId: 'event' } });
new Groupi({
  instance: 'https://example.com',
  // @ts-expect-error credential modes cannot silently fall back
  credential: { type: 'delegated', key: 'owner-key' },
});
void created;
void events;
// @ts-expect-error a resource read requires its path input
client.getEvent();
// @ts-expect-error event roles are a closed public enum
const invalidRole: EventSummary['userRole'] = 'ADMIN';
client.createEvent({ body: { title: 'Dinner' } }).then(result => {
  // @ts-expect-error response fields follow the public wire schema
  return result.unknownField;
});
void invalidRole;
import type { MemberListResponse, InviteListDetail } from '../src/index.js';
function readComposedSchemas(
  members: MemberListResponse,
  invite: InviteListDetail
) {
  const userId: string | undefined = members[0].user?.id;
  const note: string | null = members[0].rsvpNote;
  const personId: string = invite.people[0].personId;
  return { userId, note, personId };
}
// @ts-expect-error search requires its query input
client.searchUsers();
// @ts-expect-error search requires the q field
client.searchUsers({ query: {} });
void readComposedSchemas;
client
  .setCommunityAnnouncementPreference(
    { path: { groupId: 'group' }, body: { subscribed: true } },
    { idempotencyKey: 'intent' }
  )
  .then(receipt => {
    const subscribed: boolean = receipt.result.subscribed;
    // @ts-expect-error own preference receipts do not expose arbitrary recipient addresses
    const email: string = receipt.result.email;
    return { subscribed, email };
  });
client.setCommunityAnnouncementPreference({
  path: { groupId: 'group' },
  // @ts-expect-error arbitrary recipient preferences are not accepted
  body: { subscribed: true, personId: 'someone-else' },
});
client.joinCommunityEvent(
  { path: { groupId: 'group', eventId: 'event' }, body: {} },
  { idempotencyKey: 'intent' }
);
client.joinCommunityEvent({
  path: { groupId: 'group', eventId: 'event' },
  // @ts-expect-error Join cannot assert attendance
  body: { rsvp: 'YES' },
});
client.leaveCommunityEvent({
  path: { groupId: 'group', eventId: 'event' },
  body: { expectedRevision: 3 },
});
client.leaveCommunityEvent({
  path: { groupId: 'group', eventId: 'event' },
  // @ts-expect-error Event Leave requires the observed participation revision
  body: {},
});
client.leaveCommunity({
  path: { groupId: 'group' },
  body: { expectedMembershipId: 'own-membership' },
});
// @ts-expect-error Group Leave cannot use an unbound empty destructive intent
client.leaveCommunity({ path: { groupId: 'group' }, body: {} });
client.readOwnGroupDiscordStatus({ path: { groupId: 'group' } });
client.beginOwnGroupDiscordConnect({
  path: { groupId: 'group' },
  body: { returnUrl: 'https://app.example/callback' },
});
// @ts-expect-error Hosted Connect requires an explicit registered return URL.
client.beginOwnGroupDiscordConnect({ path: { groupId: 'group' }, body: {} });
client.explicitlyDeleteAGroupAsOwner({
  path: { groupId: 'group' },
  query: { acknowledgeDiscordHandback: 'true' },
});
client.explicitlyDeleteAGroupAsOwner({
  path: { groupId: 'group' },
  // @ts-expect-error Handback acknowledgement uses the explicit supported query literals.
  query: { acknowledgeDiscordHandback: 'yes' },
});

client
  .verifyOwnGroupEventGuestInvitation({ path: { token: 'named-guest-token' } })
  .then(preview => {
    if (preview.state === 'READY') return preview.event.title;
    if (preview.state === 'JOINED') return preview.rsvpStatus;
    return preview.state;
  });
client.acceptOwnGroupEventGuestInvitation({
  path: { token: 'named-guest-token' },
});
client.acceptOwnGroupEventGuestInvitation({
  // @ts-expect-error a verified recipient is derived from credentials, not a path person ID
  path: { personId: 'someone-else' },
});
client.setGroupEventGuestPolicy({
  path: { eventId: 'event' },
  body: { enabled: false, confirmGuestRemoval: true },
});
client.setGroupEventGuestPolicy({
  path: { eventId: 'event' },
  // @ts-expect-error guest policy is an explicit boolean
  body: { enabled: 'false' },
});
client
  .listGroupEventGuestInvitations({
    path: { eventId: 'event' },
    query: { limit: 20 },
  })
  .then(result => result.page.map(row => row.email));
client.sendGroupEventGuestInvitation(
  {
    path: { eventId: 'event' },
    body: { email: 'guest@example.com' },
  },
  { idempotencyKey: 'stable' }
);
client.retryGroupEventGuestInvitation({
  path: { eventId: 'event', inviteId: 'invite' },
});
client.revokeGroupEventGuestInvitation({
  path: { eventId: 'event', inviteId: 'invite' },
});
