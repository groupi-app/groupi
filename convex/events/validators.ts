import { admissionPolicyValidator } from './admissionContracts';
import { v } from 'convex/values';
export const eventLocationPlace = v.object({ placeId: v.string() });

export const reminderOffsetValidator = v.union(
  v.literal('30_MINUTES'),
  v.literal('1_HOUR'),
  v.literal('2_HOURS'),
  v.literal('4_HOURS'),
  v.literal('1_DAY'),
  v.literal('2_DAYS'),
  v.literal('3_DAYS'),
  v.literal('1_WEEK'),
  v.literal('2_WEEKS'),
  v.literal('4_WEEKS')
);

const permissionLevelValidator = v.union(
  v.literal('EVERYONE'),
  v.literal('MODERATOR'),
  v.literal('ORGANIZER')
);
export const dateSelectionSourceValidator = v.union(
  v.literal('POLL'),
  v.literal('MANUAL')
);

export const eventDocumentValidator = v.object({
  category: v.optional(v.union(v.literal('INDEPENDENT'), v.literal('GROUP'))),
  groupId: v.optional(v.id('groups')),
  allowExternalGuests: v.optional(v.boolean()),
  guestPolicyEpoch: v.optional(v.number()),
  guestInvitationEpoch: v.optional(v.number()),
  completedAt: v.optional(v.number()),
  friendsAudienceEnabled: v.optional(v.boolean()),
  _id: v.id('events'),
  _creationTime: v.number(),
  title: v.string(),
  description: v.optional(v.string()),
  location: v.optional(v.string()),
  locationPlace: v.optional(eventLocationPlace),
  imageStorageId: v.optional(v.id('_storage')),
  imageFocalPoint: v.optional(
    v.object({
      x: v.number(),
      y: v.number(),
    })
  ),
  chosenDateTime: v.optional(v.number()),
  chosenEndDateTime: v.optional(v.number()),
  creatorId: v.id('persons'),
  createdById: v.optional(v.id('persons')),
  memberCount: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
  timezone: v.string(),
  potentialDateTimes: v.array(v.number()),
  visibility: v.optional(
    v.union(v.literal('PRIVATE'), v.literal('FRIENDS'), v.literal('PUBLIC'))
  ),
  admissionPolicy: v.optional(admissionPolicyValidator),
  reminderOffset: v.optional(reminderOffsetValidator),
  permissions: v.optional(
    v.object({
      createPosts: v.optional(permissionLevelValidator),
      inviteMembers: v.optional(permissionLevelValidator),
      viewAttendeeList: v.optional(permissionLevelValidator),
    })
  ),
});
