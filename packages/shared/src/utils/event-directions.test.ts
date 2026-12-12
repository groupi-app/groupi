import { describe, expect, it } from 'vitest';

import { getEventDirectionsUrl } from './event-directions';

describe('getEventDirectionsUrl', () => {
  it('routes to the selected place with its full address', () => {
    const address = 'Café & Library, 700 Boylston St #1, Boston, MA';
    const url = new URL(getEventDirectionsUrl(address, 'ChIJ123')!);

    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      api: '1',
      destination: address,
      destination_place_id: 'ChIJ123',
    });
  });

  it('omits directions for free text or a missing destination', () => {
    expect(getEventDirectionsUrl('My house')).toBeUndefined();
    expect(getEventDirectionsUrl('', 'ChIJ123')).toBeUndefined();
  });
});
