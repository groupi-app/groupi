import { createRequire } from 'node:module';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { UsernameSection } from './username-section';

const nativeRequire = createRequire(
  import.meta.resolve('@testing-library/react-native')
);
const renderer = nativeRequire('react-test-renderer');

vi.unmock('react');
vi.unmock('convex/_generated/api');
vi.mock('@groupi/shared/hooks', () => ({
  useUsernameAvailability: () => ({
    username: 'current-name',
    feedback: 'Checking availability…',
    canSubmit: false,
  }),
}));

it('renders live username feedback with the surrounding card foreground', async () => {
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(<UsernameSection currentUsername='current-name' />);
  });
  try {
    const feedback = view!.root.findByProps({
      accessibilityLiveRegion: 'polite',
    });
    expect(feedback.props.children).toBe('Checking availability…');
    expect(feedback.findByType('Text').props.className.split(' ')).toContain(
      'text-card-foreground'
    );
  } finally {
    await act(async () => view!.unmount());
  }
});
