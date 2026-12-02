'use client';

import { createContext, useContext, ReactNode, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { Id } from '@/convex/_generated/dataModel';
import { useEventHeaderData, useEventAttendeesData } from '@/hooks/convex';
import { useEventAvailabilityDataWithSkip } from '@/hooks/convex/use-availability';
import { usePostDetail, usePostDetailWithSkip } from '@/hooks/convex/use-posts';
import {
  useRepliesByPost,
  useRepliesByPostWithSkip,
} from '@/hooks/convex/use-replies';
import { useGlobalUser } from '@/context/global-user-context';

// ===== Types =====

// Infer types from hook return values
type EventHeaderData = ReturnType<typeof useEventHeaderData>;
type EventMembersData = ReturnType<typeof useEventAttendeesData>;
type EventAvailabilityData = ReturnType<
  typeof useEventAvailabilityDataWithSkip
>;
// CurrentUserData is derived from GlobalUserContext to avoid duplicate query
// Include 'id' aliases for backward compatibility with components that expect id instead of _id
type CurrentUserData =
  | {
      user: {
        _id: string;
        id: string; // Alias for _id
        email: string;
        name: string | null;
        image: string | null;
        username: string | null;
        role: string;
      };
      person: {
        _id: string;
        id: string; // Alias for _id
        bio: string | null;
      } | null;
    }
  | undefined;
// These types are inferred from hooks but we use direct useQuery with skip pattern
type PostDetailData = ReturnType<typeof usePostDetail>;
type RepliesData = ReturnType<typeof useRepliesByPost>;

interface EventDataContextValue {
  eventId: string;
  // Raw data from hooks (undefined = loading, null = not found)
  headerData: EventHeaderData;
  membersData: EventMembersData;
  availabilityData: EventAvailabilityData;
  currentUser: CurrentUserData;
  // Post-specific data (only populated when on a post page)
  postId: string | null;
  postDetailData: PostDetailData;
  repliesData: RepliesData;
  // Computed loading states
  isLoading: boolean;
  isHeaderLoading: boolean;
  isMembersLoading: boolean;
  isAvailabilityLoading: boolean;
  isCurrentUserLoading: boolean;
  isPostLoading: boolean;
  isRepliesLoading: boolean;
}

// ===== Context =====

const EventDataContext = createContext<EventDataContextValue | null>(null);

// ===== Provider =====

interface EventDataProviderProps {
  eventId: string;
  children: ReactNode;
}

/**
 * Provides all event-related data to child components via context.
 * Data is fetched once at the layout level and shared across all child pages.
 *
 * Also fetches post-specific data when on a post page (detected via URL params).
 *
 * This prevents:
 * - Duplicate queries when navigating between event pages
 * - Skeleton flashes when data is already cached
 * - Inconsistent loading states across components
 */
export function EventDataProvider({
  eventId,
  children,
}: EventDataProviderProps) {
  const eventIdTyped = eventId as Id<'events'>;

  // Detect if we're on a post page by checking URL params
  const params = useParams();
  const postId = (params?.postId as string) || null;
  const postIdTyped = postId ? (postId as Id<'posts'>) : null;

  // Fetch all event-related data at the provider level
  const headerData = useEventHeaderData(eventIdTyped);
  const membersData = useEventAttendeesData(eventIdTyped);

  // Always fetch availability data - skipping based on pathname caused
  // production-only issues where client-side navigation didn't update
  // the pathname check correctly, leaving the query permanently skipped.
  const availabilityData = useEventAvailabilityDataWithSkip(eventIdTyped);

  // Use GlobalUserContext instead of separate useCurrentUser query
  // This eliminates 1 duplicate query since GlobalUserProvider already fetches user data
  const {
    user: globalUser,
    person: globalPerson,
    isLoading: isGlobalUserLoading,
  } = useGlobalUser();

  // Map GlobalUserContext data to expected CurrentUserData shape
  // Include 'id' aliases for backward compatibility with components that expect id instead of _id
  const currentUser = useMemo<CurrentUserData>(() => {
    if (!globalUser) return undefined;
    return {
      user: {
        ...globalUser,
        id: globalUser._id, // Alias for backward compatibility
      },
      person: globalPerson
        ? {
            ...globalPerson,
            id: globalPerson._id, // Alias for backward compatibility
          }
        : null,
    };
  }, [globalUser, globalPerson]);

  // Fetch replies separately when on a post page
  // Use skip-aware hook for conditional fetching
  const repliesData = useRepliesByPostWithSkip(postIdTyped);

  // Always fetch full post detail when on a post page (for attachments and complete data)
  // Use skip-aware hook for conditional fetching
  const postDetailData = usePostDetailWithSkip(postIdTyped);

  // Compute loading states
  const isHeaderLoading = headerData === undefined;
  const isMembersLoading = membersData === undefined;
  const isAvailabilityLoading = availabilityData === undefined;
  // Use GlobalUserContext loading state instead of checking currentUser === undefined
  const isCurrentUserLoading = isGlobalUserLoading;
  const isPostLoading = Boolean(postId && postDetailData === undefined);
  const isRepliesLoading = postId ? repliesData === undefined : false;
  const isLoading = isHeaderLoading || isCurrentUserLoading;

  const value = useMemo<EventDataContextValue>(
    () => ({
      eventId,
      headerData,
      membersData,
      availabilityData,
      currentUser,
      postId,
      postDetailData: postId ? postDetailData : undefined,
      repliesData: postId ? repliesData : undefined,
      isLoading,
      isHeaderLoading,
      isMembersLoading,
      isAvailabilityLoading,
      isCurrentUserLoading,
      isPostLoading,
      isRepliesLoading,
    }),
    [
      eventId,
      headerData,
      membersData,
      availabilityData,
      currentUser,
      postId,
      postDetailData,
      repliesData,
      isLoading,
      isHeaderLoading,
      isMembersLoading,
      isAvailabilityLoading,
      isCurrentUserLoading,
      isPostLoading,
      isRepliesLoading,
    ]
  );

  return (
    <EventDataContext.Provider value={value}>
      {children}
    </EventDataContext.Provider>
  );
}

// ===== Consumer Hooks =====

/**
 * Access the full event data context.
 * Must be used within an EventDataProvider.
 */
export function useEventData() {
  const context = useContext(EventDataContext);
  if (!context) {
    throw new Error('useEventData must be used within an EventDataProvider');
  }
  return context;
}

/**
 * Access event header data from context.
 * Drop-in replacement for useEventHeader/useEventHeaderData.
 */
export function useEventHeaderFromContext() {
  const { headerData, isHeaderLoading } = useEventData();
  return { data: headerData, isLoading: isHeaderLoading };
}

/**
 * Access event members data from context.
 * Drop-in replacement for useEventMembers/useEventAttendeesData.
 */
export function useEventMembersFromContext() {
  const { membersData, isMembersLoading } = useEventData();
  return { data: membersData, isLoading: isMembersLoading };
}

/**
 * Access event availability data from context.
 * Drop-in replacement for useEventAvailabilityData.
 */
export function useEventAvailabilityFromContext() {
  const { availabilityData, isAvailabilityLoading } = useEventData();
  return { data: availabilityData, isLoading: isAvailabilityLoading };
}

/**
 * Access current user data from context.
 * Drop-in replacement for useCurrentUser.
 */
export function useCurrentUserFromContext() {
  const { currentUser, isCurrentUserLoading } = useEventData();
  return { data: currentUser, isLoading: isCurrentUserLoading };
}

/**
 * Access post detail data from context.
 * Only available when on a post page.
 * Drop-in replacement for usePostDetail.
 */
export function usePostDetailFromContext() {
  const { postDetailData, isPostLoading } = useEventData();
  return { data: postDetailData, isLoading: isPostLoading };
}

/**
 * Access replies data from context.
 * Only available when on a post page.
 * Drop-in replacement for useReplies.
 */
export function useRepliesFromContext() {
  const { repliesData, isRepliesLoading } = useEventData();
  return { data: repliesData, isLoading: isRepliesLoading };
}
