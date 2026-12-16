import { render, screen } from '@testing-library/react';
import { baseThemeRegistry } from '@groupi/shared/design/themes';
import { expect, it, vi } from 'vitest';
import HomeContent from '@/app/(home)/components/home-content';
import { generateCompleteCustomThemeCSS } from '@/lib/theme-css';

vi.mock('@/components/molecules', async () => ({
  ...(await import('@/components/molecules/sticker-card')),
  ...(await import('@/components/molecules/step-item')),
}));

it('pairs landing-page copy with the page palette when page and sunken fills are opposite', () => {
  const css = generateCompleteCustomThemeCSS(
    'opposing-fills',
    baseThemeRegistry['groupi-dark'],
    {
      background: { page: '#000', sunken: '#fff' },
      text: { muted: '#000' },
    }
  );
  expect(css).toContain('--bg-page: #000;');
  expect(css).toContain('--text-muted: #ffffff;');
  expect(css).toContain('--muted-foreground: #000;');

  const { container } = render(<HomeContent />);
  expect(container.firstElementChild).toHaveClass('bg-bg-page');
  expect(screen.getByText(/Groupi helps you find a time/)).toHaveClass(
    'text-text-muted'
  );
  expect(screen.getByText(/Create your first event/)).toHaveClass(
    'text-text-muted'
  );
});
