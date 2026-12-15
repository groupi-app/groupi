export function getEventSettingsNav(
  eventId: string,
  { canManageGuests = false, isGroupEvent = false } = {}
) {
  const items = [
    {
      title: 'Details',
      href: `/event/${eventId}/settings/details`,
      icon: 'edit' as const,
    },
    {
      title: 'Ownership',
      href: `/event/${eventId}/settings/ownership`,
      icon: 'people' as const,
    },
    {
      title: 'Date & Time',
      href: `/event/${eventId}/settings/date`,
      icon: 'date' as const,
    },
    {
      title: 'Add-ons',
      href: `/event/${eventId}/settings/addons`,
      icon: 'blocks' as const,
    },
    {
      title: 'Applications',
      href: `/event/${eventId}/settings/applications`,
      icon: 'shield' as const,
    },
    {
      title: 'Permissions',
      href: `/event/${eventId}/settings/permissions`,
      icon: 'shield' as const,
    },
  ];
  if (canManageGuests)
    items.splice(4, 0, {
      title: 'External guests',
      href: `/event/${eventId}/settings/guests`,
      icon: 'people' as const,
    });
  return isGroupEvent
    ? items.filter(item => !['Ownership', 'Applications'].includes(item.title))
    : items;
}
