import { removeForGroup as removePostsForGroup } from '../groupPosts/model';
import { recordGroupMembershipDeparture } from '../groupEvents/departures';
import { saveDeletedGroupHistoryRestriction } from '../groupEvents/deletionHistory';
import { latestDepartureForPerson } from '../groupEvents/departures';
import { canAccessGroupMemberContent } from './contentAccess';
import { operationError } from './operationReceipts';
import { removeAudiencesForGroup } from '../groupEventAudiences/cleanup';

import { removeToolsForGroup } from '../groupTools/cleanup';
import { removeAnnouncementsForGroup } from '../groupAnnouncements/cleanup';
import { removeApplicationsForGroup } from '../groupApplications/cleanup';
import { removeQuestionnairesForGroup } from '../groupQuestionnaires/cleanup';
import type { MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { removeInvitationsForGroup } from '../groupInvites/cleanup';
import { removeModerationForGroup } from '../groupModeration/cleanup';
import { removeTransfersForGroup } from '../groupTransfers/cleanup';
/** All Group-producing slices extend this atomic retirement boundary. Independent Events are not Group data. */
export async function cascadeDeleteGroupData(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  preserveEventHistory = false
) {
  await retireGroup(ctx, groupId, preserveEventHistory, false);
}

export async function retireFixtureGroups(
  ctx: MutationCtx,
  attempt: Doc<'e2eFixtureAttempts'>
) {
  for (const groupId of attempt.groupIds)
    await retireGroup(ctx, groupId, false, true);
}

async function retireGroup(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  preserveEventHistory: boolean,
  isFixture: boolean
) {
  const exclusions = await ctx.db
    .query('communityExclusions')
    .withIndex('by_group', q => q.eq('groupId', groupId))
    .collect();
  if (!isFixture && exclusions.some(e => e.active))
    operationError(
      'CLEANUP_REQUIRED',
      'Resolve cleanup and explicitly reinstate active community exclusions before deleting this Group.'
    );
  for (const exclusion of exclusions) {
    if (preserveEventHistory)
      await saveDeletedGroupHistoryRestriction(
        ctx,
        groupId,
        exclusion.personId,
        {
          exclusionGeneration: exclusion.generation,
        }
      );
    await ctx.db.delete(exclusion._id);
  }
  for await (const audit of ctx.db
    .query('communityExclusionAudit')
    .withIndex('by_group', q => q.eq('groupId', groupId)))
    await ctx.db.delete(audit._id);
  for await (const membership of ctx.db
    .query('groupMemberships')
    .withIndex('by_groupId', q => q.eq('groupId', groupId))) {
    if (preserveEventHistory) {
      const departure = await latestDepartureForPerson(
        ctx,
        groupId,
        membership.personId
      );
      await saveDeletedGroupHistoryRestriction(
        ctx,
        groupId,
        membership.personId,
        {
          hadGroupMembership: true,
          priorDepartureId: departure?._id,
          memberContentDenied:
            membership.role === 'MEMBER' &&
            !(await canAccessGroupMemberContent(
              ctx,
              groupId,
              membership.personId
            )),
        }
      );
    }
    await recordGroupMembershipDeparture(ctx, membership);
    await ctx.db.delete(membership._id);
  }
  await removeToolsForGroup(ctx, groupId);
  await removePostsForGroup(ctx, groupId);
  await removeInvitationsForGroup(ctx, groupId);
  await removeAudiencesForGroup(ctx, groupId);
  await removeModerationForGroup(ctx, groupId, preserveEventHistory);
  await removeTransfersForGroup(ctx, groupId);
  await removeQuestionnairesForGroup(ctx, groupId);
  await removeApplicationsForGroup(ctx, groupId);
  await removeAnnouncementsForGroup(ctx, groupId);
  if (await ctx.db.get(groupId)) await ctx.db.delete(groupId);
}
