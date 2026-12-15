import { useState, type ReactNode } from 'react';
import { useMutation } from 'convex/react';
import { api } from 'convex/_generated/api';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';
import {
  useGroupApplicationForm,
  useGroupApplications,
  useReviewGroupApplication,
} from '@/hooks/use-group-applications';
import { useApplicationReviewActions } from '@/components/applications/use-application-review-actions';
import {
  ApplicationReviewCard,
  type ApplicationDecision,
} from '@/components/applications/application-review-card';
import { GroupApplicationBoundary } from './group-application-screen';
export function GroupApplicationReviewScreen({
  settings,
}: { settings?: ReactNode } = {}) {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return (
    <GroupApplicationBoundary key={groupId}>
      <Review groupId={groupId as Id<'groups'>} settings={settings} />
    </GroupApplicationBoundary>
  );
}
function Review({
  groupId,
  settings,
}: {
  groupId: Id<'groups'>;
  settings?: ReactNode;
}) {
  const form = useGroupApplicationForm({ groupId });
  const [cursor, setCursor] = useState<string | null>(null);
  const queue = useGroupApplications(
    form?.canReview
      ? { groupId, paginationOpts: { cursor, numItems: 10 } }
      : 'skip'
  );
  const review = useReviewGroupApplication();
  const retryDelivery = useMutation(
    api.groupApplications.decisionDelivery.retry
  );
  const { busy, settledDecisions, message, run } = useApplicationReviewActions(
    form?.canReview === true
  );
  function decide(
    applicationId: Id<'groupApplications'>,
    decision: ApplicationDecision,
    expectedRevision: number
  ) {
    return run(
      () => review({ applicationId, decision, expectedRevision }),
      decision === 'APPROVED'
        ? 'Applicant admitted to the Group.'
        : 'Application declined.',
      () =>
        'Review unavailable. Your authority or the application status may have changed.',
      applicationId
    );
  }
  return (
    <DetailScreenTemplate title='Review Group applications'>
      <View className='gap-4 pt-4'>
        {form === undefined ? (
          <Text>Loading review permissions…</Text>
        ) : !form.canReview ? (
          <Text>Application review unavailable.</Text>
        ) : (
          <>
            {queue === undefined ? (
              <Text>Loading applications…</Text>
            ) : queue.page.length === 0 ? (
              <Text>No applications on this page.</Text>
            ) : (
              queue.page.map(a => {
                const applicantName =
                  a.applicant.name ||
                  a.applicant.username ||
                  'Profile unavailable';
                return (
                  <ApplicationReviewCard
                    key={a._id}
                    applicant={a.applicant}
                    status={a.status}
                    questions={a.questions}
                    answers={a.answers}
                    decisions={a.decisions}
                    busy={busy || settledDecisions.has(a._id)}
                    onDecision={decision =>
                      decide(a._id, decision, a.updatedAt)
                    }
                    delivery={
                      a.decisionDelivery && (
                        <View className='gap-2'>
                          <Text>Decision email: {a.decisionDelivery}</Text>
                          {(a.decisionDelivery === 'failed' ||
                            a.decisionDelivery === 'queued' ||
                            a.decisionDelivery === 'sending') && (
                            <Button
                              disabled={busy}
                              variant='outline'
                              accessibilityLabel={`Retry decision email for ${applicantName}`}
                              onPress={() =>
                                run(
                                  () => retryDelivery({ applicationId: a._id }),
                                  'Decision email retry requested.',
                                  error =>
                                    error instanceof Error
                                      ? error.message
                                      : 'Delivery retry unavailable.'
                                )
                              }
                            >
                              Retry email
                            </Button>
                          )}
                        </View>
                      )
                    }
                  />
                );
              })
            )}
            {queue && !queue.isDone ? (
              <Button
                accessibilityLabel='Next Group review page'
                onPress={() => setCursor(queue.continueCursor)}
              >
                Next review page
              </Button>
            ) : null}
            {cursor ? (
              <Button
                accessibilityLabel='First Group review page'
                onPress={() => setCursor(null)}
              >
                First review page
              </Button>
            ) : null}
          </>
        )}
        <Text
          accessibilityRole='alert'
          accessibilityLiveRegion='polite'
          className={message ? undefined : 'absolute'}
        >
          {message || null}
        </Text>
        {form?.canReview ? settings : null}
      </View>
    </DetailScreenTemplate>
  );
}
