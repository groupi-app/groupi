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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function decide(
    applicationId: Id<'groupApplications'>,
    decision: 'APPROVED' | 'DECLINED',
    expectedRevision: number
  ) {
    setBusy(true);
    setMessage('');
    try {
      await review({ applicationId, decision, expectedRevision });
      setMessage(
        decision === 'APPROVED'
          ? 'Applicant admitted to the Group. No Event participation was added.'
          : 'Application declined.'
      );
    } catch {
      setMessage(
        'Review unavailable. Your authority or the application status may have changed.'
      );
    } finally {
      setBusy(false);
    }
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
                  a.applicant.name ?? a.applicant.username ?? 'Applicant';
                return (
                  <View
                    key={a._id}
                    className='gap-2 rounded-card border border-border p-3'
                  >
                    <Text>{applicantName}</Text>
                    <Text>{a.status}</Text>
                    {a.decisionDelivery && (
                      <Text>
                        Decision email: {a.decisionDelivery}. Delivery does not
                        change admission.
                      </Text>
                    )}
                    {(a.decisionDelivery === 'failed' ||
                      a.decisionDelivery === 'queued' ||
                      a.decisionDelivery === 'sending') && (
                      <Button
                        disabled={busy}
                        accessibilityLabel={`Retry decision email for ${applicantName}`}
                        onPress={async () => {
                          setBusy(true);
                          try {
                            await retryDelivery({ applicationId: a._id });
                            setMessage('Decision email queued.');
                          } catch (error) {
                            setMessage(
                              error instanceof Error
                                ? error.message
                                : 'Delivery retry unavailable.'
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Retry decision email
                      </Button>
                    )}
                    {a.questions.map(q => (
                      <Text key={q.id}>
                        {q.label}: {String(a.answers[q.id] ?? '')}
                      </Text>
                    ))}
                    {a.status === 'PENDING' ? (
                      <>
                        <Button
                          accessibilityLabel={`Approve and admit ${applicantName}`}
                          disabled={busy}
                          onPress={() => decide(a._id, 'APPROVED', a.updatedAt)}
                        >
                          Approve and admit
                        </Button>
                        <Button
                          accessibilityLabel={`Decline application for ${applicantName}`}
                          variant='outline'
                          disabled={busy}
                          onPress={() => decide(a._id, 'DECLINED', a.updatedAt)}
                        >
                          Decline
                        </Button>
                      </>
                    ) : (
                      a.decisions.map((d, i) => <Text key={i}>{d.status}</Text>)
                    )}
                  </View>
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
        {message ? <Text accessibilityRole='alert'>{message}</Text> : null}
        {form?.canReview ? settings : null}
      </View>
    </DetailScreenTemplate>
  );
}
