import { deliveryMessage } from './deliveryCapture/contracts';
import {
  connectionFields as discordConnectionFields,
  mode as discordMode,
} from './groupDiscord/contracts';
import { tables as delegatedTables } from './delegatedApps/contracts';
import {
  principalFields,
  grantFields,
  credentialValidator,
  auditFields,
} from './authorization/contracts';
import {
  addonConfig,
  addonData,
  template as addonTemplateValidator,
} from './addons/contracts';
import {
  voteFields,
  mode as pollMode,
  option as pollOption,
} from './groupPolls/contracts';
import {
  entryFields as groupListEntryFields,
  optionFields as groupListOptionFields,
  claimFields as groupListClaimFields,
} from './groupLists/contracts';
import { toolFields, policyFields } from './groupTools/contracts';
import { responseFields as formResponseFields } from './groupForms/contracts';
import { transferStatus } from './groupTransfers/contracts';
import {
  configuration as groupQuestionnaireConfiguration,
  record as groupQuestionnaireRecord,
  answerFields as groupQuestionnaireAnswerFields,
} from './groupQuestionnaires/contracts';
import { state as announcementState } from './groupAnnouncements/contracts';
import {
  applicationSettingsValidator,
  questionValidator,
  answersValidator,
  applicationStatusValidator,
  decisionValidator,
} from './eventApplications/contracts';
import { admissionPolicyValidator } from './events/admissionContracts';
import { eventLocationPlace } from './events/validators';
import { creationResult } from './invites/contracts';
import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

/**
 * Convex Schema for Groupi Application
 *
 * This schema mirrors the Prisma schema but uses Convex's type system.
 * Key differences from Prisma:
 * - No foreign key constraints (relationships handled in code)
 * - All IDs are Convex generated Id<"tableName"> types
 * - Timestamps are numbers (Unix timestamps in milliseconds)
 * - Enums defined as v.union() with literal values
 */

export default defineSchema({
  bugReportRateLimits: defineTable({
    key: v.string(),
    attempts: v.array(v.number()),
    expiresAt: v.number(),
  })
    .index('by_key', ['key'])
    .index('by_expiresAt', ['expiresAt']),
  // Technical delivery receipts only. Never store report text, contact, or images.
  bugReportReceipts: defineTable({
    submissionId: v.string(),
    payloadDigest: v.string(),
    eventId: v.string(),
    status: v.union(
      v.literal('in-progress'),
      v.literal('accepted'),
      v.literal('failed'),
      v.literal('outcome-unknown')
    ),
    code: v.optional(v.string()),
    retryAt: v.optional(v.number()),
    leaseUntil: v.number(),
    expiresAt: v.number(),
  })
    .index('by_submissionId', ['submissionId'])
    .index('by_status_and_leaseUntil', ['status', 'leaseUntil'])
    .index('by_expiresAt', ['expiresAt']),
  testDeliveryCaptures: defineTable({
    runId: v.string(),
    ...deliveryMessage,
  }).index('by_runId', ['runId']),
  testDeliveryRetirements: defineTable({ runId: v.string() }).index(
    'by_runId',
    ['runId']
  ),
  discordInteractionReceipts: defineTable({
    interactionId: v.string(),
    personId: v.id('persons'),
    command: v.string(),
    result: v.string(),
  }).index('by_interaction_id', ['interactionId']),

  discordInteractionJobs: defineTable({
    interactionId: v.string(),
  }).index('by_interaction_id', ['interactionId']),

  groupDiscordJourneys: defineTable({
    stateHash: v.string(),
    credentialId: v.id('authorizationCredentials'),
    appId: v.id('delegatedApps'),
    personId: v.id('persons'),
    groupId: v.id('groups'),
    connectionId: v.id('groupDiscordConnections'),
    generation: v.number(),
    returnUrl: v.string(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
  })
    .index('by_state', ['stateHash'])
    .index('by_expiresAt', ['expiresAt']),

  groupDiscordProviderState: defineTable({
    scope: v.string(),
    retryAt: v.number(),
  }).index('by_scope', ['scope']),
  groupDiscordSyncAlerts: defineTable({
    groupId: v.id('groups'),
    notifiedAt: v.number(),
    pending: v.boolean(),
    cursor: v.optional(v.string()),
    viewerOffset: v.optional(v.number()),
    nextDeliveryAt: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_delivery', ['pending', 'nextDeliveryAt']),
  groupDiscordManagedIdentities: defineTable({
    personId: v.id('persons'),
    discordUserId: v.optional(v.string()),
    latestLinkHash: v.optional(v.string()),
  }).index('by_person', ['personId']),
  groupDiscordRetiredIdentities: defineTable({
    personId: v.id('persons'),
    discordUserId: v.string(),
  }).index('by_person_identity', ['personId', 'discordUserId']),
  groupDiscordEnrollments: defineTable({
    handedBack: v.optional(v.boolean()),
    groupId: v.id('groups'),
    personId: v.id('persons'),
    discordUserId: v.string(),
    connectionGeneration: v.number(),
    generation: v.number(),
    guildId: v.string(),
    mode: v.optional(discordMode),
    cleanupDesired: v.optional(
      v.union(v.literal('removed'), v.literal('banned'))
    ),
    roleId: v.optional(v.string()),
    desired: v.union(v.literal('granted'), v.literal('removed')),
    status: v.union(
      v.literal('pending'),
      v.literal('screening'),
      v.literal('connected'),
      v.literal('blocked')
    ),
    error: v.optional(v.string()),
    externalException: v.optional(v.string()),
    grantAttemptedAt: v.optional(v.number()),
    connectPending: v.optional(v.boolean()),
    nextObservationAt: v.optional(v.number()),
    observationError: v.optional(v.string()),
    startedAt: v.number(),
    updatedAt: v.number(),
    lastObservedAt: v.optional(v.number()),
    attempts: v.number(),
    nextAttemptAt: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_person', ['personId'])
    .index('by_person_removed_exception', [
      'personId',
      'mode',
      'desired',
      'externalException',
    ])
    .index('by_guild_identity', ['guildId', 'discordUserId'])
    .index('by_observation', ['nextObservationAt'])
    .index('by_group_observationError', [
      'groupId',
      'connectionGeneration',
      'observationError',
    ])
    .index('by_group_person', ['groupId', 'personId'])
    .index('by_status_nextAttemptAt', ['status', 'nextAttemptAt']),
  groupDiscordAuditStreams: defineTable({
    guildId: v.string(),
    action: v.number(),
    cursor: v.string(),
    overlapCursor: v.optional(v.string()),
    retryAt: v.optional(v.number()),
    notificationPending: v.optional(v.boolean()),
    notificationCursor: v.optional(v.string()),
    nextNotificationAt: v.optional(v.number()),
    observedAt: v.optional(v.number()),
    error: v.optional(v.string()),
  })
    .index('by_guild_action', ['guildId', 'action'])
    .index('by_notification', ['notificationPending', 'nextNotificationAt']),
  groupDiscordAuditEntries: defineTable({
    guildId: v.string(),
    entryId: v.string(),
    expiresAt: v.number(),
  })
    .index('by_guild_entry', ['guildId', 'entryId'])
    .index('by_expiry', ['expiresAt']),
  groupDiscordConnections: defineTable(discordConnectionFields)
    .index('by_group', ['groupId'])
    .index('by_guild', ['guildId'])
    .index('by_guild_status', ['guildId', 'status']),
  // Cleanup is intentionally independent of live Group/configuration lifetime.
  // Later lifecycle slices enqueue obligations here before invalidating enrollment.
  groupDiscordCleanup: defineTable({
    groupId: v.string(),
    personId: v.optional(v.string()),
    enrollmentGeneration: v.optional(v.number()),
    generation: v.number(),
    guildId: v.string(),
    mode: discordMode,
    discordUserId: v.string(),
    roleId: v.optional(v.string()),
    desired: v.union(
      v.literal('role_removed'),
      v.literal('removed'),
      v.literal('banned')
    ),
    observed: v.union(
      v.literal('unknown'),
      v.literal('present'),
      v.literal('absent'),
      v.literal('banned')
    ),
    status: v.union(
      v.literal('pending'),
      v.literal('blocked'),
      v.literal('completed')
    ),
    error: v.optional(v.string()),
    attempts: v.number(),
    nextAttemptAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_group_status', ['groupId', 'status'])
    .index('by_group_person', ['groupId', 'personId', 'status'])
    .index('by_person_status', ['personId', 'status'])
    .index('by_target_status', ['guildId', 'discordUserId', 'roleId', 'status'])
    .index('by_target_group_status', [
      'guildId',
      'discordUserId',
      'roleId',
      'generation',
      'groupId',
      'status',
    ])
    .index('by_target_group_enrollment', [
      'guildId',
      'discordUserId',
      'roleId',
      'generation',
      'enrollmentGeneration',
      'groupId',
    ])
    .index('by_target', [
      'guildId',
      'discordUserId',
      'roleId',
      'generation',
      'enrollmentGeneration',
    ])
    .index('by_status_nextAttemptAt', ['status', 'nextAttemptAt']),
  ...delegatedTables,
  communityOperationReceipts: defineTable({
    operationId: v.string(),
    binding: v.string(),
    result: v.string(),
    acceptedAt: v.number(),
    expiresAt: v.number(),
  }).index('by_operationId', ['operationId']),
  authorizationPrincipals: defineTable(principalFields).index(
    'by_ownerPersonId',
    ['ownerPersonId']
  ),
  authorizationGrants: defineTable(grantFields)
    .index('by_grantorPersonId', ['grantorPersonId'])
    .index('by_principalId', ['principalId']),
  authorizationCredentials: defineTable(credentialValidator)
    .index('by_secretHash', ['secretHash'])
    .index('by_grantId', ['grantId']),
  authorizationAudit: defineTable(auditFields)
    .index('by_grantId', ['grantId'])
    .index('by_createdAt', ['createdAt']),
  groupToolPolicies: defineTable(policyFields)
    .index('by_groupId', ['groupId'])
    .index('by_groupId_and_kind', ['groupId', 'kind']),
  groupTools: defineTable(toolFields)
    .index('by_eventId', ['eventId'])
    .index('by_eventId_and_kind', ['eventId', 'kind'])
    .index('by_groupId', ['groupId'])
    .index('by_groupId_and_kind', ['groupId', 'kind'])
    .index('by_creatorId', ['creatorId']),
  contentFeedToolPins: defineTable({
    toolId: v.id('groupTools'),
    groupId: v.optional(v.id('groups')),
    eventId: v.optional(v.id('events')),
    pinnedAt: v.optional(v.number()),
    pinRevision: v.number(),
  })
    .index('by_toolId', ['toolId'])
    .index('by_groupId_and_pinnedAt', ['groupId', 'pinnedAt'])
    .index('by_eventId_and_pinnedAt', ['eventId', 'pinnedAt']),
  groupLists: defineTable({
    ...groupListOptionFields,
    toolId: v.id('groupTools'),
    groupId: v.optional(v.id('groups')),
    eventId: v.optional(v.id('events')),
    version: v.number(),
    updatedAt: v.number(),
  })
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId']),
  groupListEntries: defineTable(groupListEntryFields)
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_actorId', ['actorId'])
    .index('by_completedById', ['completedById'])
    .index('by_toolId_and_personId', ['toolId', 'personId']),
  groupListClaims: defineTable(groupListClaimFields)
    .index('by_toolId', ['toolId'])
    .index('by_entryId', ['entryId'])
    .index('by_entryId_and_personId', ['entryId', 'personId'])
    .index('by_entryId_and_quantity', ['entryId', 'quantity'])
    .index('by_personId', ['personId']),
  groupListRequests: defineTable({
    toolId: v.id('groupTools'),
    groupId: v.optional(v.id('groups')),
    eventId: v.optional(v.id('events')),
    personId: v.id('persons'),
    requestId: v.string(),
    fingerprint: v.string(),
    entryId: v.id('groupListEntries'),
    expiresAt: v.number(),
    scheduledId: v.optional(v.id('_scheduled_functions')),
  })
    .index('by_toolId', ['toolId'])
    .index('by_personId', ['personId'])
    .index('by_toolId_and_personId_and_requestId', [
      'toolId',
      'personId',
      'requestId',
    ]),
  groupForms: defineTable({
    toolId: v.id('groupTools'),
    groupId: v.optional(v.id('groups')),
    eventId: v.optional(v.id('events')),
    version: v.number(),
    questions: v.array(questionValidator),
    updatedAt: v.number(),
  })
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId']),
  groupFormResponses: defineTable(formResponseFields)
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_toolId_and_personId', ['toolId', 'personId']),
  groupFormRevisions: defineTable(formResponseFields)
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_toolId_and_personId', ['toolId', 'personId']),

  groupPolls: defineTable({
    toolId: v.id('groupTools'),
    groupId: v.optional(v.id('groups')),
    eventId: v.optional(v.id('events')),
    version: v.number(),
    semanticVersion: v.number(),
    mode: pollMode,
    options: v.array(pollOption),
    updatedAt: v.number(),
  })
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId']),
  groupPollVotes: defineTable(voteFields)
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_toolId_and_personId', ['toolId', 'personId']),
  groupPollRevisions: defineTable(voteFields)
    .index('by_toolId', ['toolId'])
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_toolId_and_personId', ['toolId', 'personId']),

  groupOnboardingJobs: defineTable({
    groupId: v.id('groups'),
    actorId: v.optional(v.id('persons')),
    semanticKey: v.string(),
    cursor: v.union(v.string(), v.null()),
  })
    .index('by_groupId', ['groupId'])
    .index('by_actorId', ['actorId']),
  groupOnboardingDispatches: defineTable({
    groupId: v.id('groups'),
    personId: v.id('persons'),
    notificationId: v.id('notifications'),
    claimedAt: v.optional(v.number()),
  })
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_notificationId', ['notificationId']),
  groupQuestionnaires: defineTable(groupQuestionnaireConfiguration).index(
    'by_groupId',
    ['groupId']
  ),
  groupQuestionnaireRecords: defineTable(groupQuestionnaireRecord)
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_groupId_and_personId', ['groupId', 'personId']),
  groupQuestionnaireIdentities: defineTable({
    groupId: v.id('groups'),
    questionId: v.string(),
    version: v.number(),
    fingerprint: v.string(),
  })
    .index('by_groupId', ['groupId'])
    .index('by_groupId_and_questionId', ['groupId', 'questionId']),
  groupQuestionnaireAnswers: defineTable({
    ...groupQuestionnaireAnswerFields,
    questionId: v.string(),
    semanticVersion: v.number(),
  })
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_group_person_question_version', [
      'groupId',
      'personId',
      'questionId',
      'semanticVersion',
    ]),
  groupQuestionnaireHistory: defineTable(groupQuestionnaireAnswerFields)
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_groupId_and_personId', ['groupId', 'personId']),
  groupDecisionDispatches: defineTable({
    applicationId: v.id('groupApplications'),
    notificationId: v.id('notifications'),
    state: v.union(
      v.literal('queued'),
      v.literal('sending'),
      v.literal('sent'),
      v.literal('failed'),
      v.literal('suppressed')
    ),
    createdAt: v.number(),
    claimedAt: v.optional(v.number()),
    attempt: v.number(),
    delivered: v.array(v.string()),
    messages: v.optional(
      v.array(
        v.object({
          from: v.string(),
          to: v.string(),
          subject: v.string(),
          html: v.string(),
          key: v.string(),
        })
      )
    ),
  }).index('by_applicationId', ['applicationId']),
  groupApplications: defineTable({
    sourceAppId: v.optional(v.id('delegatedApps')),
    sourceGrantId: v.optional(v.id('authorizationGrants')),
    decisionDelivery: v.optional(
      v.union(
        v.literal('queued'),
        v.literal('sending'),
        v.literal('sent'),
        v.literal('failed'),
        v.literal('suppressed')
      )
    ),
    groupId: v.id('groups'),
    personId: v.id('persons'),
    questions: v.array(questionValidator),
    answers: answersValidator,
    status: applicationStatusValidator,
    submittedAt: v.number(),
    updatedAt: v.number(),
    decisions: v.array(decisionValidator),
  })
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_groupId_and_personId', ['groupId', 'personId'])
    .index('by_groupId_and_status', ['groupId', 'status'])
    .index('by_groupId_and_personId_and_status', [
      'groupId',
      'personId',
      'status',
    ]),
  groupApplicationActors: defineTable({
    applicationId: v.id('groupApplications'),
    personId: v.id('persons'),
  })
    .index('by_applicationId', ['applicationId'])
    .index('by_personId', ['personId']),
  groupAnnouncementBrands: defineTable({
    groupId: v.id('groups'),
    appId: v.id('delegatedApps'),
    returnUrl: v.string(),
  }).index('by_groupId', ['groupId']),
  groupEventAnnouncements: defineTable({
    groupId: v.id('groups'),
    eventId: v.id('events'),
    senderId: v.id('persons'),
    brandBinding: v.string(),
    createdAt: v.number(),
    cursor: v.union(v.string(), v.null()),
    cutoff: v.number(),
    processed: v.boolean(),
  })
    .index('by_groupId', ['groupId'])
    .index('by_senderId', ['senderId'])
    .index('by_eventId', ['eventId']),
  groupEventMail: defineTable({
    announcementId: v.id('groupEventAnnouncements'),
    personId: v.id('persons'),
    state: v.union(
      v.literal('queued'),
      v.literal('sending'),
      v.literal('delivered'),
      v.literal('failed'),
      v.literal('suppressed')
    ),
    createdAt: v.number(),
    claimedAt: v.optional(v.number()),
    attempt: v.number(),
    delivered: v.array(v.string()),
    messages: v.optional(
      v.array(
        v.object({
          from: v.string(),
          to: v.string(),
          subject: v.string(),
          html: v.string(),
          key: v.string(),
        })
      )
    ),
  })
    .index('by_announcementId', ['announcementId'])
    .index('by_personId', ['personId']),
  groupAnnouncementPreferences: defineTable({
    groupId: v.id('groups'),
    personId: v.id('persons'),
    sourceMembershipId: v.optional(v.id('groupMemberships')),
    subscribed: v.boolean(),
    updatedAt: v.number(),
    sourceAppId: v.optional(v.id('delegatedApps')),
    sourceGrantId: v.optional(v.id('authorizationGrants')),
  })
    .index('by_groupId_and_personId', ['groupId', 'personId'])
    .index('by_personId', ['personId'])
    .index('by_groupId', ['groupId']),
  groupAnnouncements: defineTable({
    groupId: v.id('groups'),
    senderId: v.optional(v.id('persons')),
    requestId: v.string(),
    title: v.string(),
    message: v.string(),
    state: announcementState,
    notified: v.number(),
    skipped: v.number(),
    cursor: v.union(v.string(), v.null()),
    cutoff: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_groupId', ['groupId'])
    .index('by_senderId', ['senderId'])
    .index('by_groupId_and_senderId_and_requestId', [
      'groupId',
      'senderId',
      'requestId',
    ]),

  communityExclusionAudit: defineTable({
    groupId: v.id('groups'),
    personId: v.id('persons'),
    actorId: v.optional(v.id('persons')),
    generation: v.number(),
    operationId: v.string(),
    action: v.union(
      v.literal('expel'),
      v.literal('resume'),
      v.literal('reinstate')
    ),
    at: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_person', ['personId'])
    .index('by_actor', ['actorId']),
  communityExclusions: defineTable({
    ownedEventCursor: v.optional(v.string()),
    ownedEventScanComplete: v.optional(v.boolean()),
    groupId: v.id('groups'),
    personId: v.id('persons'),
    actorId: v.optional(v.id('persons')),
    reinstatedBy: v.optional(v.id('persons')),
    reinstatedAt: v.optional(v.number()),
    events: v.optional(
      v.array(
        v.object({
          eventId: v.id('events'),
          state: v.union(
            v.literal('pending'),
            v.literal('blocked'),
            v.literal('complete'),
            v.literal('preserved'),
            v.literal('retired')
          ),
          code: v.optional(v.string()),
        })
      )
    ),
    active: v.boolean(),
    generation: v.number(),
    operationId: v.string(),
    eventIds: v.array(v.id('events')),
    createdAt: v.number(),
    updatedAt: v.number(),
    cleanup: v.union(
      v.literal('pending'),
      v.literal('blocked'),
      v.literal('complete')
    ),
    conflicts: v.array(v.object({ eventId: v.id('events'), code: v.string() })),
  })
    .index('by_group_person', ['groupId', 'personId'])
    .index('by_person', ['personId'])
    .index('by_actor', ['actorId'])
    .index('by_reinstatedBy', ['reinstatedBy'])
    .index('by_group', ['groupId']),

  groupBans: defineTable({
    groupId: v.id('groups'),
    personId: v.id('persons'),
    actorId: v.optional(v.id('persons')),
    liftedBy: v.optional(v.id('persons')),
    active: v.boolean(),
    bannedAt: v.number(),
    liftedAt: v.optional(v.number()),
  })
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_actorId', ['actorId'])
    .index('by_liftedBy', ['liftedBy'])
    .index('by_groupId_and_personId', ['groupId', 'personId'])
    .index('by_groupId_and_active', ['groupId', 'active']),
  groupInvites: defineTable({
    groupId: v.id('groups'),
    inviterId: v.id('persons'),
    inviteeId: v.id('persons'),
    status: v.union(
      v.literal('PENDING'),
      v.literal('ACCEPTED'),
      v.literal('DECLINED'),
      v.literal('CANCELLED')
    ),
    createdAt: v.number(),
    respondedAt: v.optional(v.number()),
  })
    .index('by_groupId', ['groupId'])
    .index('by_groupId_and_inviteeId', ['groupId', 'inviteeId'])
    .index('by_inviteeId', ['inviteeId'])
    .index('by_inviterId', ['inviterId'])
    .index('by_inviteeId_and_status', ['inviteeId', 'status'])
    .index('by_groupId_and_status', ['groupId', 'status']),
  groupTransfers: defineTable({
    groupId: v.id('groups'),
    offeredById: v.optional(v.id('persons')),
    recipientId: v.optional(v.id('persons')),
    status: transferStatus,
    offeredAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index('by_group', ['groupId'])
    .index('by_group_status', ['groupId', 'status'])
    .index('by_offeredBy', ['offeredById'])
    .index('by_recipient', ['recipientId']),
  groups: defineTable({
    admissionRevision: v.optional(v.number()),
    eventCreationPolicy: v.optional(
      v.union(v.literal('MANAGERS'), v.literal('MEMBERS'))
    ),
    eventSharingPolicy: v.optional(
      v.union(v.literal('MANAGERS'), v.literal('MEMBERS'))
    ),
    invitationsEnabled: v.optional(v.boolean()),
    applicationsEnabled: v.optional(v.boolean()),
    applicationQuestions: v.optional(v.array(questionValidator)),
    memberCount: v.number(),
    ownerId: v.id('persons'),
    name: v.string(),
    description: v.optional(v.string()),
    image: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_ownerId', ['ownerId']),
  groupMemberships: defineTable({
    joinedAfterDepartureId: v.optional(v.id('groupMembershipDepartures')),
    admissionRevision: v.optional(v.number()),
    groupId: v.id('groups'),
    personId: v.id('persons'),
    role: v.union(
      v.literal('OWNER'),
      v.literal('MODERATOR'),
      v.literal('MEMBER')
    ),
    joinedAt: v.number(),
  })
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId'])
    .index('by_groupId_and_personId', ['groupId', 'personId'])
    .index('by_groupId_and_role', ['groupId', 'role']),
  groupMembershipDepartures: defineTable({
    admissionRevision: v.optional(v.number()),
    joinedAt: v.optional(v.number()),
    joinedAfterDepartureId: v.optional(v.id('groupMembershipDepartures')),
    groupId: v.id('groups'),
    personId: v.id('persons'),
    groupMembershipId: v.id('groupMemberships'),
    endedAt: v.number(),
    cleanup: v.optional(v.union(v.literal('PENDING'), v.literal('COMPLETE'))),
    cleanupCursor: v.optional(v.id('events')),
    cleanupCompletedAt: v.optional(v.number()),
  })
    .index('by_groupMembershipId', ['groupMembershipId'])
    .index('by_groupId_and_personId', ['groupId', 'personId']),
  groupEventHistoryRestrictions: defineTable({
    groupId: v.id('groups'),
    personId: v.id('persons'),
    groupBanActive: v.optional(v.boolean()),
    exclusionGeneration: v.optional(v.number()),
    memberContentDenied: v.optional(v.boolean()),
    hadGroupMembership: v.optional(v.boolean()),
    priorDepartureId: v.optional(v.id('groupMembershipDepartures')),
  })
    .index('by_groupId_and_personId', ['groupId', 'personId'])
    .index('by_groupId', ['groupId'])
    .index('by_personId', ['personId']),
  groupEventParticipationHistory: defineTable({
    membershipId: v.id('memberships'),
    departureId: v.optional(v.id('groupMembershipDepartures')),
    groupId: v.id('groups'),
    groupMembershipId: v.optional(v.id('groupMemberships')),
    guestInviteId: v.optional(v.id('groupEventGuestInvites')),
    guestRetirementId: v.optional(v.id('groupEventGuestRetirements')),
    disposition: v.optional(
      v.union(v.literal('ACTIVE'), v.literal('COMPLETED'))
    ),
    rsvpNote: v.optional(v.string()),
    eventId: v.id('events'),
    personId: v.id('persons'),
    role: v.union(
      v.literal('ORGANIZER'),
      v.literal('MODERATOR'),
      v.literal('ATTENDEE')
    ),
    rsvpStatus: v.union(
      v.literal('YES'),
      v.literal('MAYBE'),
      v.literal('NO'),
      v.literal('PENDING')
    ),
    joinedAt: v.number(),
    retiredAt: v.number(),
  })
    .index('by_membershipId', ['membershipId'])
    .index('by_eventId', ['eventId'])
    .index('by_personId_and_disposition', ['personId', 'disposition'])
    .index('by_eventId_and_personId', ['eventId', 'personId']),
  groupEventGuestRetirements: defineTable({
    eventId: v.id('events'),
    groupId: v.id('groups'),
    kind: v.union(v.literal('DISABLED'), v.literal('REVOKED')),
    policyEpoch: v.number(),
    invitationEpoch: v.number(),
    admissionRevision: v.optional(v.number()),
    inviteId: v.optional(v.id('groupEventGuestInvites')),
    endedAt: v.number(),
    completedAtInvalidation: v.boolean(),
    cleanup: v.union(v.literal('PENDING'), v.literal('COMPLETE')),
    cursor: v.optional(v.id('groupEventGuestInvites')),
    createdAt: v.number(),
    updatedAt: v.number(),
    cleanupCompletedAt: v.optional(v.number()),
  })
    .index('by_eventId', ['eventId'])
    .index('by_eventId_and_kind_and_policyEpoch', [
      'eventId',
      'kind',
      'policyEpoch',
    ]),
  // Private saved selections contain stable identities, never profile snapshots.
  inviteLists: defineTable({
    creatorId: v.id('persons'),
    name: v.string(),
    normalizedName: v.string(),
    personIds: v.array(v.id('persons')),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_creator', ['creatorId'])
    .index('by_creator_normalizedName', ['creatorId', 'normalizedName']),
  uploads: defineTable({
    storageId: v.id('_storage'),
    personId: v.union(v.id('persons'), v.id('authorizationPrincipals')),
    eventId: v.optional(v.id('events')),
    mimeType: v.string(),
    size: v.number(),
    purpose: v.union(
      v.literal('attachment'),
      v.literal('avatar'),
      v.literal('cover')
    ),
    createdAt: v.number(),
    claimed: v.boolean(),
  })
    .index('by_storage', ['storageId'])
    .index('by_createdAt', ['createdAt']),
  uploadTickets: defineTable({
    purpose: v.union(
      v.literal('attachment'),
      v.literal('avatar'),
      v.literal('cover')
    ),
    token: v.string(),
    personId: v.id('persons'),
    expiresAt: v.number(),
  }).index('by_token', ['token']),
  // Retry records expire 24h after the timestamp embedded in the request ID.
  // Expired IDs remain invalid even after this row is removed.
  inviteCreationRequests: defineTable({
    userId: v.string(),
    operation: v.string(),
    requestId: v.string(),
    payloadHash: v.string(),
    expiresAt: v.number(),
    result: creationResult,
  }).index('by_userId_and_operation_and_requestId', [
    'userId',
    'operation',
    'requestId',
  ]),

  // ===== AUTHENTICATION TABLES =====
  // NOTE: users, sessions, accounts, verifications are managed by Better Auth component
  // See convex.config.ts for betterAuth component registration

  // Short-lived browser consent, bound to a single CLI listener and PKCE verifier.
  // Only hashes of authorization codes are persisted; API keys live in Better Auth.
  cliAuthGrants: defineTable({
    userId: v.string(),
    personId: v.id('persons'),
    codeHash: v.string(),
    challenge: v.string(),
    state: v.string(),
    callbackPort: v.number(),
    expiresAt: v.number(),
  })
    .index('by_codeHash', ['codeHash'])
    .index('by_userId_and_state', ['userId', 'state']),

  // Email verification for additional emails (app-managed, not component)
  emailVerifications: defineTable({
    userId: v.string(), // Better Auth component user ID (stored as string)
    email: v.string(),
    token: v.string(),
    expiresAt: v.number(), // Unix timestamp
    createdAt: v.number(), // Unix timestamp
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_token', ['token'])
    .index('by_user', ['userId'])
    .index('by_email', ['email']),

  // Replay records last 24h from the caller timestamp. Expired request keys
  // are rejected independently of row retention, even after scheduled cleanup.
  eventCreationRequests: defineTable({
    userId: v.string(),
    operation: v.literal('events.create'),
    requestId: v.string(),
    payloadHash: v.string(),
    expiresAt: v.number(),
    eventId: v.id('events'),
    membershipId: v.id('memberships'),
  }).index('by_userId_and_operation_and_requestId', [
    'userId',
    'operation',
    'requestId',
  ]),

  // ===== APPLICATION TABLES =====

  // Private store-review delivery configuration. Never exposed by public queries.
  appReviewAccounts: defineTable({
    userId: v.string(),
    email: v.string(),
    personId: v.id('persons'),
    accessKeyHash: v.string(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    eventIds: v.array(v.id('events')),
    createdAt: v.number(),
  })
    .index('by_user_id', ['userId'])
    .index('by_email', ['email']),

  persons: defineTable({
    // Link to Better Auth component user (stored as string since it's a component table)
    userId: v.string(), // Better Auth component user ID
    // Denormalized user fields for efficient querying
    bio: v.optional(v.string()),
    pronouns: v.optional(v.string()),
    // Presence tracking
    lastSeen: v.optional(v.number()), // Unix timestamp of last activity
    updatedAt: v.optional(v.number()), // Unix timestamp
    // Discord-style status system
    status: v.optional(
      v.union(
        v.literal('ONLINE'),
        v.literal('IDLE'),
        v.literal('DO_NOT_DISTURB'),
        v.literal('INVISIBLE')
      )
    ),
    statusExpiresAt: v.optional(v.number()), // Unix timestamp when status should revert to ONLINE
    statusSetAt: v.optional(v.number()), // When status was manually set
    autoIdleEnabled: v.optional(v.boolean()), // Default true - whether to auto-set IDLE on AFK
    statusSource: v.optional(v.union(v.literal('manual'), v.literal('auto'))), // Whether status was set manually or by auto-idle
    statusVisibility: v.optional(
      v.union(v.literal('EVERYONE'), v.literal('FRIENDS'), v.literal('NONE'))
    ),
  }).index('by_user_id', ['userId']),

  e2eFixtureAttempts: defineTable({
    runId: v.string(),
    attemptId: v.string(),
    expiresAt: v.number(),
    retiredAt: v.optional(v.number()),
    recoveryAt: v.optional(v.number()),
    personIds: v.array(v.id('persons')),
    userIds: v.array(v.string()),
    eventIds: v.array(v.id('events')),
    groupIds: v.array(v.id('groups')),
    postIds: v.array(v.id('posts')),
    inviteIds: v.array(v.id('invites')),
    membershipIds: v.array(v.id('memberships')),
    verificationIds: v.array(v.string()),
  })
    .index('by_runId_and_attemptId', ['runId', 'attemptId'])
    .index('by_recoveryAt', ['recoveryAt']),

  e2eFixtureUsers: defineTable({
    fixtureId: v.id('e2eFixtureAttempts'),
    userId: v.string(),
    email: v.string(),
  })
    .index('by_userId', ['userId'])
    .index('by_fixtureId', ['fixtureId']),

  // New room tokens bind to canonical content access; legacy tokens stay compatible.
  presenceRoomAccess: defineTable({
    roomToken: v.string(),
    roomId: v.string(),
  })
    .index('by_roomToken', ['roomToken'])
    .index('by_roomId', ['roomId']),
  personPresence: defineTable({
    personId: v.id('persons'),
    lastSeen: v.number(),
  }).index('by_person', ['personId']),

  personSettings: defineTable({
    personId: v.id('persons'),
    updatedAt: v.optional(v.number()), // Unix timestamp
    // Privacy settings
    allowFriendRequestsFrom: v.optional(
      v.union(
        v.literal('EVERYONE'),
        v.literal('EVENT_MEMBERS'),
        v.literal('NO_ONE')
      )
    ),
    allowGroupInvitesFrom: v.optional(
      v.union(v.literal('EVERYONE'), v.literal('FRIENDS'), v.literal('NO_ONE'))
    ),
    allowEventInvitesFrom: v.optional(
      v.union(
        v.literal('EVERYONE'),
        v.literal('EVENT_MEMBERS'),
        v.literal('FRIENDS'),
        v.literal('NO_ONE')
      )
    ),
  }).index('by_person', ['personId']),

  groupEventOrganizerOffers: defineTable({
    eventId: v.id('events'),
    recipientId: v.id('persons'),
    offeredById: v.id('persons'),
    membershipId: v.id('memberships'),
    groupMembershipId: v.id('groupMemberships'),
    status: v.union(
      v.literal('PENDING'),
      v.literal('ACCEPTED'),
      v.literal('DECLINED'),
      v.literal('REVOKED')
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_eventId', ['eventId'])
    .index('by_eventId_and_recipientId', ['eventId', 'recipientId']),

  eventTransfers: defineTable({
    eventId: v.id('events'),
    offeredById: v.id('persons'),
    recipientId: v.id('persons'),
    status: v.union(
      v.literal('PENDING'),
      v.literal('ACCEPTED'),
      v.literal('DECLINED'),
      v.literal('CANCELLED')
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_event', ['eventId'])
    .index('by_event_status', ['eventId', 'status']),

  eventApplicationActors: defineTable({
    applicationId: v.id('eventApplications'),
    personId: v.id('persons'),
  })
    .index('by_person', ['personId'])
    .index('by_application', ['applicationId']),
  eventApplications: defineTable({
    eventId: v.id('events'),
    personId: v.id('persons'),
    questions: v.array(questionValidator),
    answers: answersValidator,
    status: applicationStatusValidator,
    submittedAt: v.number(),
    updatedAt: v.number(),
    decisions: v.array(decisionValidator),
  })
    .index('by_event', ['eventId'])
    .index('by_person', ['personId'])
    .index('by_event_person', ['eventId', 'personId'])
    .index('by_event_person_status', ['eventId', 'personId', 'status'])
    .index('by_event_status', ['eventId', 'status']),
  groupEventAudiences: defineTable({
    groupId: v.id('groups'),
    eventId: v.id('events'),
    sharedById: v.optional(v.id('persons')),
    createdAt: v.number(),
  })
    .index('by_groupId', ['groupId'])
    .index('by_eventId', ['eventId'])
    .index('by_groupId_and_eventId', ['groupId', 'eventId'])
    .index('by_sharedById', ['sharedById']),
  events: defineTable({
    groupDeletedAt: v.optional(v.number()),
    formerGroupName: v.optional(v.string()),
    category: v.optional(v.union(v.literal('INDEPENDENT'), v.literal('GROUP'))),
    groupId: v.optional(v.id('groups')),
    allowExternalGuests: v.optional(v.boolean()),
    guestPolicyEpoch: v.optional(v.number()),
    guestInvitationEpoch: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    friendsAudienceEnabled: v.optional(v.boolean()),
    title: v.string(),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    locationPlace: v.optional(eventLocationPlace),
    imageStorageId: v.optional(v.id('_storage')), // Optional cover image
    imageFocalPoint: v.optional(
      v.object({
        x: v.number(), // 0-1 normalized (0.5 = center)
        y: v.number(), // 0-1 normalized (0.5 = center)
      })
    ), // Focal point for cropping cover image
    // Date/time range for the event (must be updated together to stay in sync)
    // INVARIANT: chosenEndDateTime can only be set if chosenDateTime is set
    // INVARIANT: chosenEndDateTime must be > chosenDateTime when both are set
    chosenDateTime: v.optional(v.number()), // Unix timestamp for start
    chosenEndDateTime: v.optional(v.number()), // Unix timestamp for end (optional)
    creatorId: v.id('persons'), // Current responsible Organizer / Friends principal
    createdById: v.optional(v.id('persons')), // Immutable creation provenance
    memberCount: v.optional(v.number()), // Denormalized count of memberships
    createdAt: v.number(), // Unix timestamp
    updatedAt: v.number(), // Unix timestamp
    timezone: v.string(),
    potentialDateTimes: v.array(v.number()), // Array of Unix timestamps (deprecated, use potentialDateTimes table)
    // Event visibility - who can discover this event (undefined = PRIVATE)
    visibility: v.optional(
      v.union(v.literal('PRIVATE'), v.literal('FRIENDS'), v.literal('PUBLIC'))
    ),
    admissionPolicy: v.optional(admissionPolicyValidator),
    applicationSettings: v.optional(applicationSettingsValidator),
    // Reminder offset - how far before the event to remind attendees (undefined = never)
    reminderOffset: v.optional(
      v.union(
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
      )
    ),
    // Configurable permissions (undefined = use defaults)
    permissions: v.optional(
      v.object({
        createPosts: v.optional(
          v.union(
            v.literal('EVERYONE'),
            v.literal('MODERATOR'),
            v.literal('ORGANIZER')
          )
        ),
        inviteMembers: v.optional(
          v.union(
            v.literal('EVERYONE'),
            v.literal('MODERATOR'),
            v.literal('ORGANIZER')
          )
        ),
        viewAttendeeList: v.optional(
          v.union(
            v.literal('EVERYONE'),
            v.literal('MODERATOR'),
            v.literal('ORGANIZER')
          )
        ),
      })
    ),
  })
    .index('by_groupId', ['groupId'])
    .index('by_creator', ['creatorId'])
    .index('by_creator_category', ['creatorId', 'category'])
    .index('by_creator_visibility', ['creatorId', 'visibility']),

  participationRevisions: defineTable({
    eventId: v.id('events'),
    personId: v.id('persons'),
    revision: v.number(),
  })
    .index('by_person_event', ['personId', 'eventId'])
    .index('by_event', ['eventId']),

  memberships: defineTable({
    groupMembershipId: v.optional(v.id('groupMemberships')),
    groupGuestInviteId: v.optional(v.id('groupEventGuestInvites')),
    participationRevision: v.optional(v.number()),
    personId: v.id('persons'),
    eventId: v.id('events'),
    role: v.union(
      v.literal('ORGANIZER'),
      v.literal('MODERATOR'),
      v.literal('ATTENDEE')
    ),
    rsvpStatus: v.union(
      v.literal('YES'),
      v.literal('MAYBE'),
      v.literal('NO'),
      v.literal('PENDING')
    ),
    rsvpNote: v.optional(v.string()), // Optional RSVP note (max 200 chars, visible to author + organizers/moderators)
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_person_and_groupGuestInviteId', [
      'personId',
      'groupGuestInviteId',
    ])
    .index('by_eventId_and_groupGuestInviteId', [
      'eventId',
      'groupGuestInviteId',
    ])
    .index('by_groupMembershipId_and_eventId', ['groupMembershipId', 'eventId'])
    .index('by_person', ['personId'])
    .index('by_event', ['eventId'])
    .index('by_event_role', ['eventId', 'role'])
    .index('by_person_event', ['personId', 'eventId']),

  discordAvailabilityDrafts: defineTable({
    eventId: v.id('events'),
    membershipId: v.id('memberships'),
    discordUserId: v.string(),
    openedBy: v.string(),
    expiresAt: v.number(),
    revision: v.number(),
    page: v.number(),
    lastInteractionId: v.optional(v.string()),
    saved: v.boolean(),
    proposals: v.array(
      v.object({
        id: v.id('potentialDateTimes'),
        startsAt: v.number(),
        endsAt: v.optional(v.number()),
        status: v.union(
          v.literal('YES'),
          v.literal('MAYBE'),
          v.literal('NO'),
          v.literal('PENDING')
        ),
        edit: v.optional(
          v.union(v.literal('YES'), v.literal('MAYBE'), v.literal('NO'))
        ),
      })
    ),
  }).index('by_opened_by', ['openedBy']),

  potentialDateTimes: defineTable({
    eventId: v.id('events'),
    // Date/time range for a potential event option
    // INVARIANT: endDateTime must be > dateTime when set
    dateTime: v.number(), // Unix timestamp for start time
    endDateTime: v.optional(v.number()), // Unix timestamp for end time (optional)
    note: v.optional(v.string()), // Optional organizer note (max 200 chars, visible to all members)
    updatedAt: v.optional(v.number()), // Unix timestamp
  }).index('by_event', ['eventId']),

  availabilities: defineTable({
    membershipId: v.id('memberships'),
    potentialDateTimeId: v.id('potentialDateTimes'),
    status: v.union(
      v.literal('YES'),
      v.literal('MAYBE'),
      v.literal('NO'),
      v.literal('PENDING')
    ),
    note: v.optional(v.string()), // Optional note (max 200 chars, visible to author + organizers/moderators)
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_membership', ['membershipId'])
    .index('by_potential_date', ['potentialDateTimeId'])
    .index('by_membership_date', ['membershipId', 'potentialDateTimeId']),

  posts: defineTable({
    repliesDisabled: v.optional(v.boolean()),
    repliesRevision: v.optional(v.number()),
    pinnedAt: v.optional(v.number()),
    pinRevision: v.optional(v.number()),
    title: v.string(),
    content: v.string(),
    editedAt: v.optional(v.number()), // Unix timestamp for last edit (only set when edited)
    membershipId: v.optional(v.id('memberships')),
    // Denormalized fields for efficient querying
    authorId: v.union(v.id('persons'), v.id('authorizationPrincipals')),
    eventId: v.optional(v.id('events')),
    groupId: v.optional(v.id('groups')),
    updatedAt: v.optional(v.number()), // Unix timestamp for tracking changes
  })
    .index('by_event', ['eventId'])
    .index('by_groupId', ['groupId'])
    .index('by_author', ['authorId'])
    .index('by_membership', ['membershipId'])
    .index('by_event_and_pinnedAt', ['eventId', 'pinnedAt'])
    .index('by_groupId_and_pinnedAt', ['groupId', 'pinnedAt']),

  replies: defineTable({
    text: v.string(),
    membershipId: v.optional(v.id('memberships')),
    updatedAt: v.optional(v.number()), // Unix timestamp for last edit
    // Denormalized fields
    authorId: v.union(v.id('persons'), v.id('authorizationPrincipals')),
    postId: v.id('posts'),
  })
    .index('by_post', ['postId'])
    .index('by_author', ['authorId'])
    .index('by_membership', ['membershipId']),

  invites: defineTable({
    eventId: v.id('events'),
    createdById: v.id('memberships'), // Membership that created the invite
    expiresAt: v.optional(v.number()),
    usesRemaining: v.optional(v.number()),
    maxUses: v.optional(v.number()),
    usesConsumed: v.optional(v.number()), // Canonical usage; old REST/app rows normalize lazily.
    usesTotal: v.optional(v.number()), // Total number of uses
    name: v.optional(v.string()),
    token: v.string(), // Invite token for sharing
    updatedAt: v.optional(v.number()), // Unix timestamp
    // Email invite fields
    email: v.optional(v.string()), // Recipient email address
    recipientName: v.optional(v.string()), // Recipient name (from CSV/manual)
    emailSentAt: v.optional(v.number()), // Unix timestamp when email was sent (null = pending)
    customMessage: v.optional(v.string()), // Custom message for email (max 480 chars)
  })
    .index('by_event', ['eventId'])
    .index('by_creator', ['createdById'])
    .index('by_token', ['token'])
    .index('by_event_email', ['eventId', 'email']),

  groupEventGuestInvites: defineTable({
    eventId: v.id('events'),
    issuerPersonId: v.optional(v.id('persons')),
    operationId: v.optional(v.string()),
    payloadHash: v.optional(v.string()),
    token: v.string(),
    policyEpoch: v.number(),
    invitationEpoch: v.optional(v.number()),
    exclusionGeneration: v.optional(v.number()),
    acceptedAt: v.optional(v.number()),
    acceptedMembershipId: v.optional(v.id('memberships')),
    retirementId: v.optional(v.id('groupEventGuestRetirements')),
    delivery: v.optional(
      v.object({
        state: v.union(
          v.literal('QUEUED'),
          v.literal('SENDING'),
          v.literal('SENT'),
          v.literal('FAILED'),
          v.literal('SUPPRESSED')
        ),
        firstQueuedAt: v.number(),
        updatedAt: v.number(),
        attempt: v.number(),
      })
    ),
    recipientEmail: v.string(),
    recipientPersonId: v.optional(v.id('persons')),
    departureId: v.optional(v.id('groupMembershipDepartures')),
    expiresAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_token', ['token'])
    .index('by_event_issuer_operation', [
      'eventId',
      'issuerPersonId',
      'operationId',
    ])
    .index('by_event', ['eventId']),

  notifications: defineTable({
    discussionDispatched: v.optional(v.boolean()),
    eventRemovalNotice: v.optional(v.boolean()),
    personId: v.id('persons'),
    authorId: v.optional(v.id('persons')),
    type: v.union(
      v.literal('EVENT_EDITED'),
      v.literal('NEW_POST'),
      v.literal('NEW_REPLY'),
      v.literal('DATE_CHOSEN'),
      v.literal('DATE_CHANGED'),
      v.literal('DATE_RESET'),
      v.literal('EVENT_APPLICATION_RECEIVED'),
      v.literal('EVENT_APPLICATION_APPROVED'),
      v.literal('EVENT_APPLICATION_DECLINED'),
      v.literal('USER_JOINED'),
      v.literal('USER_LEFT'),
      v.literal('USER_PROMOTED'),
      v.literal('USER_DEMOTED'),
      v.literal('USER_RSVP'),
      v.literal('USER_MENTIONED'),
      v.literal('EVENT_REMINDER'),
      v.literal('FRIEND_REQUEST_RECEIVED'),
      v.literal('FRIEND_REQUEST_ACCEPTED'),
      v.literal('GROUP_INVITE_RECEIVED'),
      v.literal('GROUP_INVITE_ACCEPTED'),
      v.literal('GROUP_MEMBER_REMOVED'),
      v.literal('GROUP_MEMBER_BANNED'),
      v.literal('GROUP_APPLICATION_RECEIVED'),
      v.literal('GROUP_APPLICATION_APPROVED'),
      v.literal('GROUP_APPLICATION_DECLINED'),
      v.literal('GROUP_ANNOUNCEMENT'),
      v.literal('GROUP_ONBOARDING_REQUIRED'),
      v.literal('GROUP_DISCORD_SYNC_BLOCKED'),
      v.literal('EVENT_INVITE_RECEIVED'),
      v.literal('EVENT_INVITE_ACCEPTED'),
      v.literal('ADDON_CONFIG_RESET'),
      v.literal('ADDON_AUTOMATION')
    ),
    groupId: v.optional(v.id('groups')),
    groupAnnouncementId: v.optional(v.id('groupAnnouncements')),
    announcementDispatched: v.optional(v.boolean()),
    groupInviteId: v.optional(v.id('groupInvites')),
    groupApplicationId: v.optional(v.id('groupApplications')),
    eventId: v.optional(v.id('events')),
    postId: v.optional(v.id('posts')),
    read: v.boolean(),
    datetime: v.optional(v.number()),
    rsvp: v.optional(
      v.union(
        v.literal('YES'),
        v.literal('MAYBE'),
        v.literal('NO'),
        v.literal('PENDING')
      )
    ),
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_groupId', ['groupId'])
    .index('by_groupAnnouncementId', ['groupAnnouncementId'])
    .index('by_authorId', ['authorId'])
    .index('by_groupInviteId', ['groupInviteId'])
    .index('by_groupApplicationId', ['groupApplicationId'])
    .index('by_person', ['personId'])
    .index('by_event', ['eventId'])
    .index('by_post', ['postId'])
    .index('by_person_and_type', ['personId', 'type'])
    .index('by_person_type_group', ['personId', 'type', 'groupId'])
    .index('by_person_read', ['personId', 'read'])
    .index('by_person_post_read', ['personId', 'postId', 'read']),

  notificationMethods: defineTable({
    settingsId: v.id('personSettings'),
    type: v.union(
      v.literal('EMAIL'),
      v.literal('PUSH'),
      v.literal('WEBHOOK'),
      v.literal('DISCORD_DM')
    ),
    discordDm: v.optional(
      v.object({
        linkedAccountId: v.string(),
        generation: v.string(),
        channelId: v.optional(v.string()),
        status: v.union(
          v.literal('off'),
          v.literal('testing'),
          v.literal('failed'),
          v.literal('active'),
          v.literal('paused')
        ),
      })
    ),
    enabled: v.boolean(),
    name: v.optional(v.string()), // "Work Email", "Personal Webhook"
    value: v.string(), // Email address, webhook URL, etc.
    // Webhook-specific configuration
    webhookHeaders: v.optional(v.record(v.string(), v.string())), // JSON object
    customTemplate: v.optional(v.string()),
    webhookFormat: v.optional(
      v.union(
        v.literal('DISCORD'),
        v.literal('SLACK'),
        v.literal('TEAMS'),
        v.literal('GENERIC'),
        v.literal('CUSTOM')
      )
    ),
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_settings', ['settingsId'])
    .index('by_settings_type', ['settingsId', 'type']),

  notificationSettings: defineTable({
    notificationType: v.union(
      v.literal('EVENT_EDITED'),
      v.literal('NEW_POST'),
      v.literal('NEW_REPLY'),
      v.literal('DATE_CHOSEN'),
      v.literal('DATE_CHANGED'),
      v.literal('DATE_RESET'),
      v.literal('EVENT_APPLICATION_RECEIVED'),
      v.literal('EVENT_APPLICATION_APPROVED'),
      v.literal('EVENT_APPLICATION_DECLINED'),
      v.literal('USER_JOINED'),
      v.literal('USER_LEFT'),
      v.literal('USER_PROMOTED'),
      v.literal('USER_DEMOTED'),
      v.literal('USER_RSVP'),
      v.literal('USER_MENTIONED'),
      v.literal('EVENT_REMINDER'),
      v.literal('FRIEND_REQUEST_RECEIVED'),
      v.literal('FRIEND_REQUEST_ACCEPTED'),
      v.literal('GROUP_INVITE_RECEIVED'),
      v.literal('GROUP_INVITE_ACCEPTED'),
      v.literal('GROUP_MEMBER_REMOVED'),
      v.literal('GROUP_MEMBER_BANNED'),
      v.literal('GROUP_APPLICATION_RECEIVED'),
      v.literal('GROUP_APPLICATION_APPROVED'),
      v.literal('GROUP_APPLICATION_DECLINED'),
      v.literal('GROUP_ANNOUNCEMENT'),
      v.literal('GROUP_ONBOARDING_REQUIRED'),
      v.literal('GROUP_DISCORD_SYNC_BLOCKED'),
      v.literal('EVENT_INVITE_RECEIVED'),
      v.literal('EVENT_INVITE_ACCEPTED'),
      v.literal('ADDON_CONFIG_RESET'),
      v.literal('ADDON_AUTOMATION')
    ),
    methodId: v.id('notificationMethods'),
    enabled: v.boolean(),
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_method', ['methodId'])
    .index('by_type_method', ['notificationType', 'methodId']),

  // Expo push tokens are kept separate from user-visible notification methods.
  // A notification method stores preferences; this table stores per-device secrets.
  pushTokens: defineTable({
    personId: v.id('persons'),
    token: v.string(),
    deviceId: v.string(),
    platform: v.union(v.literal('ios'), v.literal('android')),
    projectId: v.optional(v.string()),
    appId: v.optional(v.string()),
    deviceName: v.optional(v.string()),
    active: v.boolean(),
    lastRegisteredAt: v.number(),
    deactivatedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_person', ['personId'])
    .index('by_person_and_active', ['personId', 'active'])
    .index('by_person_and_device', ['personId', 'deviceId'])
    .index('by_active_and_deactivated_at', ['active', 'deactivatedAt'])
    .index('by_token', ['token']),

  // Durable audit trail for ticket and receipt state. Token values are never
  // copied here so delivery history cannot expose a device credential.
  pushDeliveries: defineTable({
    notificationId: v.id('notifications'),
    pushTokenId: v.id('pushTokens'),
    title: v.string(),
    body: v.string(),
    destination: v.union(
      v.literal('group'),
      v.literal('groupApplication'),
      v.literal('groupApplications'),
      v.literal('notifications'),
      v.literal('invites'),
      v.literal('friends'),
      v.literal('event'),
      v.literal('eventApplications'),
      v.literal('eventApplication'),
      v.literal('post'),
      v.literal('groupPost')
    ),
    groupId: v.optional(v.id('groups')),
    eventId: v.optional(v.id('events')),
    postId: v.optional(v.id('posts')),
    status: v.union(
      v.literal('PENDING'),
      v.literal('SENDING'),
      v.literal('RETRY_SCHEDULED'),
      v.literal('TICKET_OK'),
      v.literal('TICKET_ERROR'),
      v.literal('RECEIPT_OK'),
      v.literal('RECEIPT_ERROR')
    ),
    ticketId: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    attempts: v.number(),
    receiptCheckAttempts: v.number(),
    nextAttemptAt: v.optional(v.number()),
    leaseExpiresAt: v.optional(v.number()),
    receiptCheckedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_notification', ['notificationId'])
    .index('by_push_token', ['pushTokenId'])
    .index('by_ticket', ['ticketId'])
    .index('by_status_and_next_attempt', ['status', 'nextAttemptAt'])
    .index('by_status_and_updated_at', ['status', 'updatedAt']),

  // ===== ATTACHMENT TABLES =====
  // Store file attachments for posts and replies (Discord-style)

  attachments: defineTable({
    storageId: v.id('_storage'), // Convex file storage reference
    type: v.union(
      v.literal('IMAGE'),
      v.literal('VIDEO'),
      v.literal('AUDIO'),
      v.literal('FILE')
    ),
    filename: v.string(), // Original filename
    size: v.number(), // File size in bytes
    mimeType: v.string(), // MIME type (e.g., "image/png")
    width: v.optional(v.number()), // Image/video width (for gallery layout)
    height: v.optional(v.number()), // Image/video height (for gallery layout)
    // Spoiler and description (Discord-style)
    isSpoiler: v.optional(v.boolean()), // Mark as spoiler (blur until clicked)
    altText: v.optional(v.string()), // Alt text / description for accessibility
    // Parent reference (exactly one should be set)
    postId: v.optional(v.id('posts')),
    replyId: v.optional(v.id('replies')),
    // Uploader reference
    uploaderId: v.union(v.id('persons'), v.id('authorizationPrincipals')),
    createdAt: v.number(), // Unix timestamp
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_post', ['postId'])
    .index('by_reply', ['replyId'])
    .index('by_storage', ['storageId'])
    .index('by_uploader', ['uploaderId']),

  // ===== MUTING TABLES =====
  // Track muted events and posts to suppress notifications

  mutedEvents: defineTable({
    personId: v.id('persons'),
    eventId: v.id('events'),
    mutedAt: v.number(), // Unix timestamp
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_person', ['personId'])
    .index('by_event', ['eventId'])
    .index('by_person_event', ['personId', 'eventId']),

  mutedPosts: defineTable({
    personId: v.id('persons'),
    postId: v.id('posts'),
    mutedAt: v.number(), // Unix timestamp
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_person', ['personId'])
    .index('by_post', ['postId'])
    .index('by_person_post', ['personId', 'postId']),

  // ===== REMINDER OPT-OUT TABLES =====
  // Track users who opted out of event reminders

  reminderOptOuts: defineTable({
    personId: v.id('persons'),
    eventId: v.id('events'),
    optedOutAt: v.number(), // Unix timestamp
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_person', ['personId'])
    .index('by_event', ['eventId'])
    .index('by_person_event', ['personId', 'eventId']),

  // ===== ADD-ON TABLES =====
  // Generic add-on configuration for events (replaces per-feature fields like reminderOffset)

  eventAddonConfigs: defineTable({
    eventId: v.id('events'),
    addonType: v.string(), // e.g. 'reminders'
    enabled: v.boolean(),
    config: addonConfig, // Registered add-on configuration
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_event', ['eventId'])
    .index('by_event_addon', ['eventId', 'addonType']),

  discordActivitySessions: defineTable({
    instanceId: v.string(),
    starterDiscordUserId: v.string(),
    eventId: v.optional(v.id('events')),
  }).index('by_instance', ['instanceId']),

  discordGuildAuthorizations: defineTable({
    personId: v.id('persons'),
    guildId: v.string(),
    guildName: v.string(),
    botInstalled: v.boolean(),
    authorizedAt: v.number(),
  })
    .index('by_person', ['personId'])
    .index('by_person_guild', ['personId', 'guildId']),

  addonData: defineTable({
    eventId: v.id('events'),
    membershipId: v.optional(v.id('memberships')),
    addonType: v.string(),
    key: v.string(), // addon-defined key (e.g. 'vote:option1', 'expense:123')
    data: addonData, // Answers, claims, votes, toggles and service metadata
    createdBy: v.optional(v.id('persons')),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_event_addon', ['eventId', 'addonType'])
    .index('by_event_addon_key', ['eventId', 'addonType', 'key'])
    .index('by_event_addon_creator', ['eventId', 'addonType', 'createdBy']),

  addonTemplates: defineTable({
    ownerId: v.id('persons'),
    name: v.string(),
    description: v.string(),
    iconName: v.string(),
    template: addonTemplateValidator, // Known draft structure; completeness checked before publication
    version: v.number(),
    isPublished: v.boolean(), // draft vs ready to use
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_published', ['ownerId', 'isPublished']),

  addonOptOuts: defineTable({
    personId: v.id('persons'),
    eventId: v.id('events'),
    addonType: v.string(),
    optedOutAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index('by_person', ['personId'])
    .index('by_event', ['eventId'])
    .index('by_person_event_addon', ['personId', 'eventId', 'addonType']),

  // ===== BAN TABLES =====
  // Track banned users from events

  eventBans: defineTable({
    personId: v.id('persons'),
    eventId: v.id('events'),
    bannedAt: v.number(), // Unix timestamp
    bannedById: v.id('persons'),
    reason: v.optional(v.string()),
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_person', ['personId'])
    .index('by_event', ['eventId'])
    .index('by_person_event', ['personId', 'eventId']),

  // ===== CONTENT REPORTS =====
  // Track user-submitted reports of harmful content

  reports: defineTable({
    reporterId: v.id('persons'),
    targetType: v.union(
      v.literal('USER'),
      v.literal('EVENT'),
      v.literal('POST'),
      v.literal('REPLY')
    ),
    targetId: v.string(),
    contextEventId: v.optional(v.id('events')),
    contextPostId: v.optional(v.id('posts')),
    reason: v.union(
      v.literal('SPAM'),
      v.literal('HARASSMENT'),
      v.literal('HATE_SPEECH'),
      v.literal('INAPPROPRIATE_CONTENT'),
      v.literal('IMPERSONATION'),
      v.literal('OTHER')
    ),
    details: v.optional(v.string()),
    status: v.union(
      v.literal('PENDING'),
      v.literal('DISMISSED'),
      v.literal('ACTION_TAKEN')
    ),
    resolvedById: v.optional(v.id('persons')),
    resolvedAt: v.optional(v.number()),
    adminNote: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index('by_reporter', ['reporterId'])
    .index('by_target', ['targetType', 'targetId'])
    .index('by_status', ['status'])
    .index('by_reporter_target', ['reporterId', 'targetType', 'targetId']),

  // ===== REMINDER TABLES =====
  // Track scheduled event reminders

  eventReminders: defineTable({
    eventId: v.id('events'),
    scheduledTime: v.number(), // When reminder should fire (Unix ms)
    reminderOffset: v.union(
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
    ),
    scheduledFunctionId: v.optional(v.id('_scheduled_functions')), // Convex scheduler ID
    status: v.union(
      v.literal('SCHEDULED'),
      v.literal('SENT'),
      v.literal('CANCELLED')
    ),
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_event', ['eventId'])
    .index('by_status', ['status']),

  // ===== THEME TABLES =====
  // Store custom themes and user theme preferences

  customThemes: defineTable({
    personId: v.id('persons'),
    name: v.string(),
    description: v.optional(v.string()),
    baseThemeId: v.string(), // Which base theme this extends (e.g., 'groupi-light')
    mode: v.union(v.literal('light'), v.literal('dark')), // Inherited from base theme
    // Token overrides - only stores values that differ from base theme
    tokenOverrides: v.object({
      brand: v.optional(
        v.object({
          primary: v.optional(v.string()),
          primaryHover: v.optional(v.string()),
          secondary: v.optional(v.string()),
          secondaryHover: v.optional(v.string()),
          accent: v.optional(v.string()),
          accentHover: v.optional(v.string()),
        })
      ),
      background: v.optional(
        v.object({
          page: v.optional(v.string()),
          surface: v.optional(v.string()),
          elevated: v.optional(v.string()),
          sunken: v.optional(v.string()),
        })
      ),
      text: v.optional(
        v.object({
          primary: v.optional(v.string()),
          secondary: v.optional(v.string()),
          heading: v.optional(v.string()),
          muted: v.optional(v.string()),
        })
      ),
      status: v.optional(
        v.object({
          success: v.optional(v.string()),
          warning: v.optional(v.string()),
          error: v.optional(v.string()),
          info: v.optional(v.string()),
        })
      ),
      shadow: v.optional(
        v.object({
          raised: v.optional(v.string()),
          floating: v.optional(v.string()),
        })
      ),
    }),
    createdAt: v.number(), // Unix timestamp
    updatedAt: v.number(), // Unix timestamp
  }).index('by_person', ['personId']),

  themePreferences: defineTable({
    personId: v.id('persons'),
    selectedThemeType: v.union(v.literal('base'), v.literal('custom')),
    selectedThemeId: v.string(), // Base theme ID (e.g., 'groupi-light')
    selectedCustomThemeId: v.optional(v.id('customThemes')), // If type is 'custom'
    useSystemPreference: v.boolean(), // Whether to auto-switch based on OS setting
    systemLightThemeId: v.string(), // Base theme for light mode
    systemDarkThemeId: v.string(), // Base theme for dark mode
    updatedAt: v.number(), // Unix timestamp
  }).index('by_person', ['personId']),

  // ===== FRIENDSHIP TABLES =====
  // Track friend relationships between users

  friendships: defineTable({
    requesterId: v.id('persons'), // Who sent the friend request
    addresseeId: v.id('persons'), // Who received the friend request
    status: v.union(
      v.literal('PENDING'),
      v.literal('ACCEPTED'),
      v.literal('DECLINED')
    ),
    createdAt: v.number(), // Unix timestamp
    updatedAt: v.optional(v.number()), // Unix timestamp
  })
    .index('by_requester', ['requesterId'])
    .index('by_addressee', ['addresseeId'])
    .index('by_requester_addressee', ['requesterId', 'addresseeId'])
    .index('by_requester_status', ['requesterId', 'status'])
    .index('by_addressee_status', ['addresseeId', 'status']),

  // ===== USER BLOCK TABLES =====
  // Track blocked users - blocked users cannot send friend requests or event invites

  userBlocks: defineTable({
    blockerId: v.id('persons'), // Who blocked
    blockedId: v.id('persons'), // Who is blocked
    createdAt: v.number(), // Unix timestamp
  })
    .index('by_blocker', ['blockerId'])
    .index('by_blocked', ['blockedId'])
    .index('by_blocker_blocked', ['blockerId', 'blockedId']),

  // ===== EVENT INVITE TABLES =====
  // Track internal event invites sent between users

  eventInvites: defineTable({
    eventId: v.id('events'),
    inviterId: v.id('persons'), // Who sent the invite
    inviteeId: v.id('persons'), // Who receives the invite
    status: v.union(
      v.literal('PENDING'),
      v.literal('ACCEPTED'),
      v.literal('DECLINED'),
      v.literal('CANCELLED')
    ),
    message: v.optional(v.string()), // Optional personal message
    role: v.union(v.literal('ATTENDEE'), v.literal('MODERATOR')),
    createdAt: v.number(),
    respondedAt: v.optional(v.number()),
  })
    .index('by_event', ['eventId'])
    .index('by_invitee', ['inviteeId'])
    .index('by_invitee_status', ['inviteeId', 'status'])
    .index('by_event_invitee', ['eventId', 'inviteeId']),
});
