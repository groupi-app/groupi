import { TooltipProvider } from '@/components/ui/tooltip';
vi.mock('@/components/member-action-dialog', () => ({
  MemberAction: { KICK: 'KICK' },
  MemberActionDialog: () => null,
}));
vi.unmock('@/convex/_generated/api');
import { render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { Attendees } from '@/app/(event)/event/[eventId]/attendees/components/attendees';

vi.mock('@/components/member-icon', () => ({ default: () => null }));
vi.mock('convex/react', () => ({
  useQuery: (_ref: unknown, args: unknown) =>
    args === 'skip'
      ? undefined
      : { memberships: { neighbor: 'Discord · Neighbors' } },
}));

it('shows the admission source to managers and removes it when their role changes', () => {
  const data = {
    userMembership: { role: 'MODERATOR' },
    event: {
      _id: 'event-one',
      memberships: [
        {
          _id: 'neighbor',
          role: 'ATTENDEE',
          person: { user: { name: 'Jamie' } },
          availabilities: [],
        },
      ],
    },
  } as unknown as ComponentProps<typeof Attendees>['data'];
  const view = render(
    <TooltipProvider>
      <Attendees data={data} />
    </TooltipProvider>
  );
  expect(screen.getByText('Discord · Neighbors')).toBeVisible();
  view.rerender(
    <TooltipProvider>
      <Attendees
        data={{
          ...data,
          userMembership: { ...data.userMembership, role: 'ATTENDEE' },
        }}
      />
    </TooltipProvider>
  );
  expect(screen.getByText('Jamie')).toBeVisible();
  expect(screen.queryByText('Discord · Neighbors')).toBeNull();
});
