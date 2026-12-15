import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCSSVariable } from 'uniwind';
import type { Id } from 'convex/_generated/dataModel';
import { MemberAvatar } from '@/components/members/member-avatar';
import { UserAvatar } from '@/components/ui/user-avatar';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';

const statusLabels = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
} as const;

export type ApplicationDecision = 'APPROVED' | 'DECLINED';

export function ApplicationReviewCard({
  applicant,
  status,
  questions,
  answers,
  decisions,
  onDecision,
  busy,
  reason,
  renderDelivery,
}: {
  applicant: {
    personId: Id<'persons'>;
    name: string | null;
    username: string | null;
    image: string | null;
  };
  status: keyof typeof statusLabels;
  questions: readonly { id: string; label: string }[];
  answers: Readonly<Record<string, unknown>>;
  decisions: readonly { status: keyof typeof statusLabels; reason?: string }[];
  onDecision: (decision: ApplicationDecision) => Promise<void>;
  busy: boolean;
  reason?: { value: string; onChangeText: (value: string) => void };
  renderDelivery?: (applicantName: string) => ReactNode;
}) {
  const primaryForeground = String(
    useCSSVariable('--color-primary-foreground') ?? 'transparent'
  );
  const foreground = String(
    useCSSVariable('--color-foreground') ?? 'transparent'
  );
  const hasProfile = Boolean(
    applicant.name || applicant.username || applicant.image
  );
  const name =
    applicant.name ||
    applicant.username ||
    (hasProfile ? 'Applicant' : 'Profile unavailable');

  return (
    <View className='gap-4 rounded-card border border-border p-4'>
      <View className='flex-row items-center gap-3'>
        {hasProfile ? (
          <MemberAvatar
            personId={applicant.personId}
            src={applicant.image}
            name={name}
          />
        ) : (
          <UserAvatar name={name} />
        )}
        <View className='flex-1'>
          <Text className='font-semibold'>{name}</Text>
          {applicant.username ? (
            <Text className='text-muted-foreground'>{`@${applicant.username}`}</Text>
          ) : null}
          <Text
            accessibilityLiveRegion='polite'
            className='text-muted-foreground'
          >
            {statusLabels[status]}
          </Text>
        </View>
      </View>
      {questions.map(question => {
        const value = answers[question.id];
        const answer = Array.isArray(value)
          ? value.join(', ')
          : String(value ?? '');
        return (
          <View key={question.id} className='gap-1 border-t border-border pt-3'>
            <Text className='font-semibold'>{question.label}</Text>
            <Text>{answer || 'No answer'}</Text>
          </View>
        );
      })}
      {status === 'PENDING' ? (
        <View className='gap-3'>
          {reason ? (
            <View className='gap-1'>
              <Text>Decision reason (optional)</Text>
              <Textarea
                accessibilityLabel={`Optional decision reason for ${name}`}
                maxLength={2000}
                {...reason}
              />
            </View>
          ) : null}
          <Button
            className='h-auto sm:h-auto'
            accessibilityLabel={`Approve ${name}`}
            disabled={busy}
            onPress={() => onDecision('APPROVED')}
          >
            <Ionicons
              name='checkmark'
              size={18}
              color={primaryForeground}
              accessible={false}
            />
            <Text className='shrink'>Approve</Text>
          </Button>
          <Button
            className='h-auto sm:h-auto'
            accessibilityLabel={`Decline ${name}`}
            disabled={busy}
            variant='outline'
            onPress={() => onDecision('DECLINED')}
          >
            <Ionicons
              name='close'
              size={18}
              color={foreground}
              accessible={false}
            />
            <Text className='shrink'>Decline</Text>
          </Button>
        </View>
      ) : (
        decisions
          .filter(decision => decision.reason)
          .map((decision, index) => (
            <View key={index} className='gap-1 border-t border-border pt-3'>
              <Text className='font-semibold'>
                {statusLabels[decision.status]} reason
              </Text>
              <Text>{decision.reason}</Text>
            </View>
          ))
      )}
      {renderDelivery?.(name)}
    </View>
  );
}
