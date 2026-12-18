import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LocationInput } from '@/components/location-input';

const maps = vi.hoisted(() => ({ isLoaded: false, init: vi.fn() }));
vi.mock('@/env.mjs', () => ({ env: { NEXT_PUBLIC_GOOGLE_API_KEY: 'test' } }));
vi.mock('@react-google-maps/api', () => ({
  useLoadScript: () => ({ isLoaded: maps.isLoaded }),
}));
vi.mock('use-places-autocomplete', () => ({
  default: () => ({
    init: maps.init,
    suggestions: { data: [], status: '' },
    setValue: vi.fn(),
    clearSuggestions: vi.fn(),
  }),
}));

it('waits for the Maps script before initializing location suggestions', () => {
  const props = { dataTest: 'location', value: '', onLocationChange: vi.fn() };
  const { rerender } = render(<LocationInput {...props} />);
  expect(maps.init).not.toHaveBeenCalled();

  maps.isLoaded = true;
  rerender(<LocationInput {...props} />);
  expect(maps.init).toHaveBeenCalledTimes(1);
});
