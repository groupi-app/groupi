import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
vi.mock('@/hooks/convex/use-muting', () => ({
  useIsEventMutedFromContext: () => ({
    isMuted: false,
    setOptimisticMuted: vi.fn(),
  }),
  useToggleEventMute: () => vi.fn(),
}));
vi.mock('@/hooks/use-action-menu', () => ({
  useActionMenu: () => ({
    sheetOpen: false,
    setSheetOpen: vi.fn(),
    handleContextMenu: vi.fn(),
    handleClick: vi.fn(),
    handleMoreClick: vi.fn(),
  }),
}));
vi.mock('@/components/report-dialog', () => ({ ReportDialog: () => null }));
vi.mock('@/app/(event)/event/[eventId]/components/deleteEventDialog', () => ({
  DeleteEventDialog: () => null,
}));
vi.mock('@/app/(event)/event/[eventId]/components/leaveEventDialog', () => ({
  LeaveEventDialog: () => null,
}));
import { EventCard } from '@/app/(myEvents)/events/components/event-card';
import { VisualEventCard } from '@/app/(myEvents)/events/components/visual-event-card';
const event = {
  _id: 'event-history' as Id<'events'>,
  _creationTime: 1,
  title: 'Completed gathering',
  creatorId: 'person-history' as Id<'persons'>,
  createdAt: 1,
  updatedAt: 1,
  timezone: 'UTC',
  potentialDateTimes: [],
  completedAt: 2,
};
afterEach(cleanup);
it.each([EventCard, VisualEventCard])(
  'opens historical cards without mounting participation actions',
  Card => {
    render(
      <Card
        event={event}
        userRole='ORGANIZER'
        eventId={event._id}
        organizer={null}
        historyOnly
      />
    );
    expect(screen.getByText('Read-only history')).toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/event/event-history'
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('menuitem')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);
