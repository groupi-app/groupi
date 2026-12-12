export function getEventDirectionsUrl(
  location?: string,
  placeId?: string
): string | undefined {
  if (!location?.trim() || !placeId?.trim()) return undefined;

  const params = new URLSearchParams({
    api: '1',
    destination: location,
    destination_place_id: placeId,
  });
  return `https://www.google.com/maps/dir/?${params}`;
}
