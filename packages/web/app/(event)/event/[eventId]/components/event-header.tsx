'use client';

import React, {
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
} from 'react';
import { Globe } from 'lucide-react';
import { getEventDirectionsUrl } from '@groupi/shared/utils';
import { Icons } from '@/components/icons';
import { StickerIcon } from '@/components/atoms';
import {
  EventHeaderLayout,
  EventTitle,
} from '@/components/templates/event-header-layout';
import Link from 'next/link';
import { EventRSVP } from './event-rsvp';
import {
  GroupEventOrganizerRemoval,
  GroupEventAssociation,
} from '@/features/group-events';
import { LeaveEventDialog } from './leaveEventDialog';
import { ReportDialog } from '@/components/report-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { VisuallyHidden } from '@/components/ui/visually-hidden';
import { useMobile } from '@/hooks/use-mobile';
import {
  useEventManagement,
  useMarkEventNotificationsAsRead,
  useEventHeaderData,
} from '@/hooks/convex';
import { useIsEventMuted, useToggleEventMute } from '@/hooks/convex/use-muting';
import { calculateObjectPosition } from '@/components/image-focal-point-picker';

// Type for the data prop (inferred from useEventHeaderData return type)
type EventHeaderDataType = NonNullable<ReturnType<typeof useEventHeaderData>>;

interface EventHeaderProps {
  data: EventHeaderDataType;
}

/**
 * Event header component - receives data from context
 * - Data is pre-loaded by EventDataProvider in layout
 * - Still uses hooks for mutations (muting, notifications)
 * - No loading state needed - data is guaranteed
 */
export function EventHeader({ data }: EventHeaderProps) {
  // Extract eventId from data for hooks and links
  const eventIdTyped = data.event._id;
  const eventId = data.event._id as string;

  // ALL HOOKS MUST BE CALLED UNCONDITIONALLY AT THE TOP
  // State hooks
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [imageNaturalSize, setImageNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [coverContainerSize, setCoverContainerSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const coverContainerRef = useRef<HTMLButtonElement>(null);

  // Platform hook
  const isMobile = useMobile();

  // Use management hooks for mutations
  // Note: Currently used for event/membership context that feeds into sub-components
  useEventManagement(eventIdTyped);

  // Auto-mark event-related notifications as read when page loads
  const markEventNotificationsAsRead = useMarkEventNotificationsAsRead();

  // Muting state (with optimistic updates)
  const { isMuted, setOptimisticMuted } = useIsEventMuted(
    data.userMembership ? eventIdTyped : undefined
  );
  const toggleMute = useToggleEventMute();

  const handleToggleMute = useCallback(async () => {
    setDrawerOpen(false);
    await toggleMute(eventIdTyped, isMuted, setOptimisticMuted);
  }, [eventIdTyped, isMuted, setOptimisticMuted, toggleMute]);

  // Callback hooks - must be called unconditionally
  const handleMoreClick = useCallback(
    (e: React.MouseEvent) => {
      if (isMobile) {
        e.preventDefault();
        e.stopPropagation();
        setDrawerOpen(true);
      }
    },
    [isMobile]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (!isMobile) return;
      e.preventDefault();
      e.stopPropagation();
      setDrawerOpen(true);
    },
    [isMobile]
  );

  // Handle cover image load to get natural dimensions
  const handleCoverImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const img = e.currentTarget;
      setImageNaturalSize({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
      if (coverContainerRef.current) {
        setCoverContainerSize({
          width: coverContainerRef.current.offsetWidth,
          height: coverContainerRef.current.offsetHeight,
        });
      }
    },
    []
  );

  // Update cover container size on window resize
  useEffect(() => {
    const updateCoverContainerSize = () => {
      if (coverContainerRef.current) {
        setCoverContainerSize({
          width: coverContainerRef.current.offsetWidth,
          height: coverContainerRef.current.offsetHeight,
        });
      }
    };
    window.addEventListener('resize', updateCoverContainerSize);
    return () => window.removeEventListener('resize', updateCoverContainerSize);
  }, []);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        await markEventNotificationsAsRead(eventIdTyped);
      } catch (err) {
        // Silently fail - don't block page rendering
        console.error('Failed to mark event notifications as read:', err);
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [eventIdTyped, markEventNotificationsAsRead]);

  // Extract data from props (guaranteed to be present)
  const { event, userMembership } = data;
  const userRole = data.effectiveRole ?? userMembership?.role;

  // Calculate correct object-position that centers the focal point
  const coverObjectPosition = useMemo(() => {
    const focalPoint = event?.imageFocalPoint;
    if (!focalPoint || !imageNaturalSize || !coverContainerSize) {
      return undefined;
    }
    const pos = calculateObjectPosition(
      focalPoint.x,
      focalPoint.y,
      imageNaturalSize.width,
      imageNaturalSize.height,
      coverContainerSize.width,
      coverContainerSize.height
    );
    return `${pos.x}% ${pos.y}%`;
  }, [event?.imageFocalPoint, imageNaturalSize, coverContainerSize]);

  // Data is guaranteed by parent - no loading/error checks needed

  const {
    title,
    location,
    chosenDateTime,
    chosenEndDateTime,
    description,
    visibility,
  } = event;

  const directionsUrl = getEventDirectionsUrl(
    location,
    event.locationPlace?.placeId
  );

  const visibilityLabel =
    visibility === 'FRIENDS'
      ? 'Friends'
      : visibility === 'PUBLIC'
        ? 'Public'
        : 'Private';

  // Format combined date string with start and optional end time
  const formatEventDateRange = (
    startTimestamp: number,
    endTimestamp?: number
  ): string => {
    const startDate = new Date(startTimestamp);

    const dateFormatOptions: Intl.DateTimeFormatOptions = {
      weekday: 'long',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    };

    const timeOnlyOptions: Intl.DateTimeFormatOptions = {
      hour: 'numeric',
      minute: '2-digit',
    };

    const startStr = startDate.toLocaleString([], dateFormatOptions);

    if (!endTimestamp) {
      return startStr;
    }

    const endDate = new Date(endTimestamp);

    // Check if same day (compare year, month, day)
    const isSameDay =
      startDate.getFullYear() === endDate.getFullYear() &&
      startDate.getMonth() === endDate.getMonth() &&
      startDate.getDate() === endDate.getDate();

    if (isSameDay) {
      // Same day: "Monday, 1/15/2024, 2:00 PM - 5:00 PM"
      const endTimeStr = endDate.toLocaleString([], timeOnlyOptions);
      return `${startStr} - ${endTimeStr}`;
    } else {
      // Different days: "Monday, 1/15/2024, 2:00 PM - Tuesday, 1/16/2024, 5:00 PM"
      const endStr = endDate.toLocaleString([], dateFormatOptions);
      return `${startStr} - ${endStr}`;
    }
  };

  const eventDateStr =
    chosenDateTime != null
      ? formatEventDateRange(chosenDateTime, chosenEndDateTime)
      : null;

  const menuItems =
    userRole === 'ORGANIZER' ? (
      <>
        {userMembership && (
          <Button
            variant='ghost'
            className='w-full justify-start'
            onClick={handleToggleMute}
          >
            {isMuted ? (
              <>
                <Icons.bell className='size-4 mr-2' />
                Unmute Event
              </>
            ) : (
              <>
                <Icons.bellOff className='size-4 mr-2' />
                Mute Event
              </>
            )}
          </Button>
        )}
        {event.category === 'GROUP' && (
          <GroupEventOrganizerRemoval eventId={eventIdTyped} />
        )}
        {event.category === 'GROUP' && userMembership && (
          <Button
            variant='destructive-ghost'
            onClick={() => {
              setDrawerOpen(false);
              setLeaveDialogOpen(true);
            }}
          >
            Leave Event
          </Button>
        )}
        <Link href={`/event/${eventId}/settings`}>
          <Button
            variant='ghost'
            className='w-full justify-start'
            onClick={() => setDrawerOpen(false)}
          >
            <Icons.settings className='size-4 mr-2' />
            Event Settings
          </Button>
        </Link>
      </>
    ) : (
      <>
        {userMembership && (
          <Button
            variant='ghost'
            className='w-full justify-start'
            onClick={handleToggleMute}
          >
            {isMuted ? (
              <>
                <Icons.bell className='size-4 mr-2' />
                Unmute Event
              </>
            ) : (
              <>
                <Icons.bellOff className='size-4 mr-2' />
                Mute Event
              </>
            )}
          </Button>
        )}
        <Button
          asChild
          variant='ghost'
          className='w-full justify-start'
          onClick={() => setDrawerOpen(false)}
        >
          <Link href={`/event/${eventId}/settings/ownership`}>
            <Icons.settings className='size-4 mr-2' />
            Event ownership
          </Link>
        </Button>
        <Button
          variant='ghost'
          className='w-full justify-start'
          onClick={() => {
            setDrawerOpen(false);
            setReportDialogOpen(true);
          }}
        >
          <Icons.flag className='size-4 mr-2' />
          Report Event
        </Button>
        <Button
          variant='destructive-ghost'
          className='w-full justify-start'
          onClick={() => {
            setDrawerOpen(false);
            setLeaveDialogOpen(true);
          }}
        >
          <Icons.leave className='size-4 mr-2' />
          Leave Event
        </Button>
      </>
    );

  return (
    <>
      <EventHeaderLayout
        cover={
          event.imageUrl && (
            <button
              ref={coverContainerRef}
              type='button'
              onClick={() => setLightboxOpen(true)}
              className='w-full aspect-[21/9] md:aspect-[32/9] overflow-hidden rounded-card mb-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 border border-border shadow-raised'
              style={{ touchAction: 'manipulation' }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- Convex storage URLs require native img */}
              <img
                src={event.imageUrl}
                alt={`Cover image for ${title}`}
                className='w-full h-full object-cover transition-transform duration-300'
                style={
                  coverObjectPosition
                    ? { objectPosition: coverObjectPosition }
                    : undefined
                }
                onLoad={handleCoverImageLoad}
              />
            </button>
          )
        }
        title={
          <>
            <EventTitle data-test='event-title'>{title}</EventTitle>
            {isMuted && (
              <Icons.bellOff className='size-7 text-muted-foreground' />
            )}
          </>
        }
        actions={
          isMobile ? (
            <>
              <Button
                variant='ghost'
                size='icon'
                aria-label='Event actions'
                className='size-12 hover:bg-accent/80 transition-all rounded-md'
                onClick={handleMoreClick}
                onContextMenu={handleContextMenu}
                style={{ touchAction: 'manipulation' }}
              >
                <Icons.more className='size-8' />
              </Button>
              <Drawer
                open={drawerOpen}
                onOpenChange={open => {
                  // Prevent opening via onOpenChange - only allow via click/contextmenu handler
                  if (isMobile && open && !drawerOpen) {
                    return;
                  }
                  // Allow closing
                  if (!open) {
                    setDrawerOpen(false);
                  }
                }}
                modal={true}
              >
                <DrawerContent>
                  <DrawerHeader className='text-left'>
                    <VisuallyHidden>
                      <DrawerTitle>Event Options</DrawerTitle>
                    </VisuallyHidden>
                    <div className='flex flex-col gap-2 px-4 pb-4 pt-4'>
                      {menuItems}
                    </div>
                  </DrawerHeader>
                </DrawerContent>
              </Drawer>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label='Event actions'
                className='size-12 hover:bg-accent/80 transition-all rounded-md flex items-center justify-center'
              >
                <Icons.more className='size-8' />
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                {userMembership && (
                  <DropdownMenuItem
                    className='cursor-pointer'
                    onClick={handleToggleMute}
                  >
                    <div className='flex items-center gap-1'>
                      {isMuted ? (
                        <>
                          <Icons.bell className='size-4' />
                          <span>Unmute Event</span>
                        </>
                      ) : (
                        <>
                          <Icons.bellOff className='size-4' />
                          <span>Mute Event</span>
                        </>
                      )}
                    </div>
                  </DropdownMenuItem>
                )}
                {userRole === 'ORGANIZER' ? (
                  <>
                    {event.category === 'GROUP' && (
                      <>
                        <GroupEventOrganizerRemoval eventId={eventIdTyped} />
                        {userMembership && (
                          <DropdownMenuItem
                            variant='destructive'
                            onClick={() => setLeaveDialogOpen(true)}
                          >
                            Leave Event
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                    <Link href={`/event/${eventId}/settings`}>
                      <DropdownMenuItem className='cursor-pointer'>
                        <div className='flex items-center gap-1'>
                          <Icons.settings className='size-4' />
                          <span>Event Settings</span>
                        </div>
                      </DropdownMenuItem>
                    </Link>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem asChild>
                      <Link href={`/event/${eventId}/settings/ownership`}>
                        <Icons.settings className='size-4' />
                        Event ownership
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className='cursor-pointer'
                      onClick={() => setReportDialogOpen(true)}
                    >
                      <div className='flex items-center gap-3'>
                        <Icons.flag className='size-4' />
                        <span>Report Event</span>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant='destructive'
                      className='cursor-pointer'
                      onClick={() => setLeaveDialogOpen(true)}
                    >
                      <div className='flex items-center gap-3'>
                        <Icons.leave className='size-4' />
                        <span>Leave Event</span>
                      </div>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
        metadata={
          <>
            {event.category === 'GROUP' && (
              <GroupEventAssociation eventId={eventIdTyped} />
            )}
            {location && (
              <div className='flex items-center gap-2.5'>
                <StickerIcon icon={Icons.location} size='sm' color='success' />
                {directionsUrl ? (
                  <a
                    data-test='event-location'
                    href={directionsUrl}
                    target='_blank'
                    rel='noopener noreferrer'
                    aria-label={`Get directions to ${location}`}
                    className='min-w-0 break-words font-semibold text-primary underline underline-offset-4'
                  >
                    {location}
                  </a>
                ) : (
                  <span
                    data-test='event-location'
                    className='min-w-0 break-words font-semibold'
                  >
                    {location}
                  </span>
                )}
              </div>
            )}
            {eventDateStr != null ? (
              <div className='flex items-center gap-2.5'>
                <StickerIcon icon={Icons.date} size='sm' color='info' />
                <span data-test='event-datetime' className='font-semibold'>
                  {eventDateStr}
                </span>
              </div>
            ) : userRole === 'ORGANIZER' ? (
              <Link href={`/event/${eventId}/date-select`}>
                <Button className='flex items-center gap-2.5 px-4 py-2.5 h-auto text-base font-semibold rounded-card border-[3px]'>
                  <Icons.date className='size-5' />
                  Choose Date/Time
                  <Icons.arrowRight className='size-4' />
                </Button>
              </Link>
            ) : (
              <Link href={`/event/${eventId}/availability`}>
                <Button className='flex items-center gap-2.5 px-4 py-2.5 h-auto text-base font-semibold rounded-card border-[3px]'>
                  <Icons.date className='size-5' />
                  Set Availability
                  <Icons.arrowRight className='size-4' />
                </Button>
              </Link>
            )}
            <div className='flex items-center gap-2.5'>
              {visibility === 'FRIENDS' ? (
                <Icons.people className='size-4 text-muted-foreground/70' />
              ) : visibility === 'PUBLIC' ? (
                <Globe className='size-4 text-muted-foreground/70' />
              ) : (
                <Icons.lock className='size-4 text-muted-foreground/70' />
              )}
              <span className='text-sm text-muted-foreground/70'>
                {visibilityLabel}
              </span>
            </div>
          </>
        }
        description={
          description && (
            <p
              className='whitespace-pre-wrap break-words'
              data-test='event-description'
            >
              {description}
            </p>
          )
        }
        rsvp={userMembership ? <EventRSVP eventId={eventIdTyped} /> : null}
      />
      {userMembership &&
        (event.category === 'GROUP' || userRole !== 'ORGANIZER') && (
          <Dialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
            <LeaveEventDialog
              eventId={eventIdTyped}
              isGroupEvent={event.category === 'GROUP'}
            />
          </Dialog>
        )}
      <Dialog open={reportDialogOpen} onOpenChange={setReportDialogOpen}>
        <ReportDialog
          targetType='EVENT'
          targetId={eventId}
          targetLabel={title}
          onClose={() => setReportDialogOpen(false)}
        />
      </Dialog>
      {event.imageUrl && (
        <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
          <DialogContent className='max-w-4xl max-h-[90vh] p-0 overflow-hidden'>
            <VisuallyHidden>
              <DialogTitle>Event Cover Image</DialogTitle>
            </VisuallyHidden>
            {/* eslint-disable-next-line @next/next/no-img-element -- Convex storage URLs require native img */}
            <img
              src={event.imageUrl}
              alt={`Cover image for ${title}`}
              className='w-full h-auto max-h-[85vh] object-contain'
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
