import { EventApplicationBoundary } from '@/components/events/event-application-boundary';
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Text } from '@/components/ui/text';
import {
  ApplicationReviewCard,
  type ApplicationDecision,
} from '@/components/applications/application-review-card';
import { useApplicationReviewActions } from '@/components/applications/use-application-review-actions';
import { Button } from '@/components/ui/button';
import {
  useApplicationForm,
  useApplicationReviewQueue,
  useDecideApplication,
} from '@/hooks/use-event-applications';
export default function ApplicationsScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  return <EventReview key={eventId} eventId={eventId as Id<'events'>} />;
}

function EventReview({ eventId }: { eventId: Id<'events'> }) {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  return (
    <EventApplicationBoundary>
      <ReviewContent
        eventId={eventId}
        reasons={reasons}
        updateReason={(id, reason) =>
          setReasons(current => ({ ...current, [id]: reason }))
        }
      />
    </EventApplicationBoundary>
  );
}

function ReviewContent({
  eventId,
  reasons,
  updateReason,
}: {
  eventId: Id<'events'>;
  reasons: Readonly<Record<string, string>>;
  updateReason: (id: Id<'eventApplications'>, reason: string) => void;
}) {
  const form = useApplicationForm({ eventId });
  const [cursor, setCursor] = useState<string | null>(null);
  const queue = useApplicationReviewQueue(
    form?.canReview
      ? { eventId, paginationOpts: { cursor, numItems: 10 } }
      : 'skip'
  );
  const decide = useDecideApplication();
  const { busy, settledDecisions, message, run } = useApplicationReviewActions(
    form?.canReview === true
  );

  function review(
    applicationId: Id<'eventApplications'>,
    decision: ApplicationDecision
  ) {
    return run(
      () =>
        decide({
          applicationId,
          decision,
          reason: reasons[applicationId]?.trim() || undefined,
        }),
      decision === 'APPROVED'
        ? 'Applicant admitted with a Pending RSVP.'
        : 'Application declined.',
      error =>
        error instanceof Error
          ? error.message
          : 'Could not review application.',
      applicationId
    );
  }
  return (
    <DetailScreenTemplate
      title='Review applications'
      keyboardShouldPersistTaps='handled'
    >
      <View className='gap-4 pt-4'>
        {form === undefined ? (
          <Text>Loading review permissions…</Text>
        ) : !form.canReview ? (
          <Text>You cannot review applications for this event.</Text>
        ) : (
          <>
            {queue === undefined ? (
              <Text>Loading application queue…</Text>
            ) : queue.page.length === 0 ? (
              <Text>No applications on this page.</Text>
            ) : null}
            {queue?.page.map(application => {
              return (
                <ApplicationReviewCard
                  key={application._id}
                  applicant={application.applicant}
                  status={application.status}
                  questions={application.questions}
                  answers={application.answers}
                  decisions={application.decisions}
                  busy={busy || settledDecisions.has(application._id)}
                  onDecision={decision => review(application._id, decision)}
                  reason={{
                    value: reasons[application._id] ?? '',
                    onChangeText: reason =>
                      updateReason(application._id, reason),
                  }}
                />
              );
            })}
            {queue && !queue.isDone ? (
              <Button
                accessibilityLabel='Next review page'
                onPress={() => setCursor(queue.continueCursor)}
              >
                Next review page
              </Button>
            ) : null}
            {cursor ? (
              <Button
                accessibilityLabel='First review page'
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
      </View>
    </DetailScreenTemplate>
  );
}
