import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PlanningActivity } from './planning-activity';

vi.mock('./api', async importOriginal => ({
  ...(await importOriginal<typeof import('./api')>()),
  connectDiscord: async () => 'session-token',
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('preserves the event across a temporary outage and clears it on access loss', async () => {
  vi.useFakeTimers();
  const provider = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        status: 'confirmed',
        event: {
          id: 'dinner',
          title: 'Dinner plans',
          timezone: 'Legacy/Invalid',
          chosenDateTime: 1893492000000,
          chosenEndDateTime: null,
        },
      })
    )
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({ message: 'Planning access expired.' }, { status: 401 })
    );
  vi.stubGlobal('fetch', provider);
  render(<PlanningActivity />);
  await act(async () => {});
  expect(screen.queryByText('Dinner plans')).not.toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
  expect(screen.queryByText('Dinner plans')).not.toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(provider).toHaveBeenCalledTimes(3);
  expect(screen.queryByText('Dinner plans')).toBeNull();
  expect(screen.queryByText('Planning access expired.')).not.toBeNull();
});
