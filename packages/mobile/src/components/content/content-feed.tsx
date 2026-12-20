import {
  Component,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { FlatList, ScrollView, View, type ListRenderItem } from 'react-native';
import { router } from 'expo-router';
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import { toast } from '@groupi/shared/platform';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { LoadingState } from '@/components/molecules/loading-state';
import {
  useActionMenu,
  type ActionMenuOption,
} from '@/components/ui/action-menu';
import { PostCard } from '@/components/posts/post-card';
import { InlineGroupPollVote } from '@/components/groups/group-polls';
import { cn } from '@/lib/utils';
import { ContentCardActions } from './content-card-actions';
import { EventToolScope } from './event-tool-scope';

type FeedItem = FunctionReturnType<
  typeof api.contentFeed.queries.listPinned
>[number];
type ToolItem = Exclude<FeedItem, { kind: 'POST' }>;
type FeedParent = { eventId: Id<'events'> } | { groupId: Id<'groups'> };
const PAGE_SIZE = 15;
const toolLabels = {
  FORM: { kind: 'Form', action: 'Fill out form', path: 'forms' },
  POLL: { kind: 'Poll', action: 'Open poll', path: 'polls' },
  LIST: { kind: 'List', action: 'Open list', path: 'lists' },
} as const;

interface ContentFeedProps {
  parent: FeedParent;
  currentPersonId: string;
  userRole?: string;
  header?: ReactElement;
  newAction?: ReactNode;
}

class FeedErrorBoundary extends Component<
  Pick<ContentFeedProps, 'header'> & { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const error = (
      <View className='gap-3 p-4'>
        <Text variant='h4' accessibilityRole='header'>
          Feed
        </Text>
        <Text accessibilityRole='alert'>Could not load the feed.</Text>
        <Button
          variant='outline'
          onPress={() => this.setState({ failed: false })}
        >
          Try again
        </Button>
      </View>
    );
    return this.props.header ? (
      <ScrollView keyboardShouldPersistTaps='handled'>
        {this.props.header}
        {error}
      </ScrollView>
    ) : (
      error
    );
  }
}

export function ContentFeed(props: ContentFeedProps) {
  const key =
    'eventId' in props.parent ? props.parent.eventId : props.parent.groupId;
  return (
    <FeedErrorBoundary key={key} header={props.header}>
      <FeedBody {...props} />
    </FeedErrorBoundary>
  );
}

function FeedBody({
  parent,
  currentPersonId,
  userRole,
  header,
  newAction,
}: ContentFeedProps) {
  const pinned = useQuery(api.contentFeed.queries.listPinned, parent);
  const { results, status, loadMore } = usePaginatedQuery(
    api.contentFeed.queries.list,
    parent,
    { initialNumItems: PAGE_SIZE }
  );
  const items = useMemo(() => {
    const byId = new Map<string, FeedItem>();
    for (const item of pinned ?? []) byId.set(item.id, item);
    for (const item of results) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return [...byId.values()];
  }, [pinned, results]);
  const eventId = 'eventId' in parent ? parent.eventId : undefined;
  const groupId = 'groupId' in parent ? parent.groupId : undefined;
  const renderCard = useCallback(
    (item: FeedItem) => (
      <FeedCard
        item={item}
        eventId={eventId}
        groupId={groupId}
        currentPersonId={currentPersonId}
        userRole={userRole}
      />
    ),
    [currentPersonId, eventId, groupId, userRole]
  );
  const renderItem = useCallback<ListRenderItem<FeedItem>>(
    ({ item }) => <View className='px-4'>{renderCard(item)}</View>,
    [renderCard]
  );

  const heading = (
    <View
      className={cn(
        'flex-row items-center justify-between gap-3',
        header && 'mt-4 px-4'
      )}
    >
      <Text variant='h4' accessibilityRole='header'>
        Feed
      </Text>
      {newAction}
    </View>
  );
  const empty =
    status === 'LoadingFirstPage' || pinned === undefined ? (
      <LoadingState message='Loading feed…' className='min-h-[140px]' />
    ) : (
      <Text variant='muted' className='px-4 py-6 text-center'>
        Nothing has been shared yet.
      </Text>
    );
  const continuation =
    status === 'CanLoadMore' || status === 'LoadingMore' ? (
      <View className='px-4 py-2'>
        <Button
          variant='outline'
          isLoading={status === 'LoadingMore'}
          loadingText='Loading more…'
          accessibilityLabel='Load more feed items'
          onPress={() => loadMore(PAGE_SIZE)}
        >
          Load more
        </Button>
      </View>
    ) : null;

  const feed = header ? (
    <FlatList
      className='flex-1'
      contentContainerClassName='gap-3 pb-24'
      data={items}
      keyExtractor={item => item.id}
      renderItem={renderItem}
      ListHeaderComponent={
        <View className='gap-3'>
          {header}
          {heading}
        </View>
      }
      ListEmptyComponent={empty}
      ListFooterComponent={continuation}
      initialNumToRender={PAGE_SIZE}
      keyboardShouldPersistTaps='handled'
      showsVerticalScrollIndicator={false}
    />
  ) : (
    <View className='gap-3'>
      {heading}
      {items.length
        ? items.map(item => <View key={item.id}>{renderCard(item)}</View>)
        : empty}
      {continuation}
    </View>
  );

  return eventId ? (
    <EventToolScope eventId={eventId}>{feed}</EventToolScope>
  ) : (
    feed
  );
}

function FeedCard({
  item,
  eventId,
  groupId,
  currentPersonId,
  userRole,
}: {
  item: FeedItem;
  eventId?: Id<'events'>;
  groupId?: Id<'groups'>;
  currentPersonId: string;
  userRole?: string;
}) {
  const pinAction = usePinAction(item);
  if (item.kind === 'POST') {
    return (
      <PostCard
        post={item.post}
        eventId={eventId}
        groupId={groupId}
        currentPersonId={currentPersonId}
        userRole={userRole}
        pinAction={pinAction}
      />
    );
  }
  const ownerId = eventId ?? groupId;
  if (!ownerId) return null;
  return (
    <ToolCard
      item={item}
      ownerId={ownerId}
      base={eventId ? `/event/${eventId}` : `/groups/${ownerId}`}
      pinAction={pinAction}
    />
  );
}

function ToolCard({
  item,
  ownerId,
  base,
  pinAction,
}: {
  item: ToolItem;
  ownerId: Id<'events'> | Id<'groups'>;
  base: string;
  pinAction?: ActionMenuOption;
}) {
  const { showActionMenu } = useActionMenu();
  const label = toolLabels[item.kind];
  return (
    <Card className='gap-3'>
      <View className='flex-row items-start justify-between gap-2'>
        <CardHeader className='min-w-0 flex-1'>
          <Text variant='muted'>
            {item.pinnedAt === undefined
              ? label.kind
              : `Pinned · ${label.kind}`}
          </Text>
          <CardTitle>{item.title}</CardTitle>
          {item.description ? (
            <CardDescription numberOfLines={3}>
              {item.description}
            </CardDescription>
          ) : null}
        </CardHeader>
        {pinAction ? (
          <ContentCardActions
            title={item.title}
            onPress={() =>
              showActionMenu({ title: item.title, options: [pinAction] })
            }
          />
        ) : null}
      </View>
      {item.kind === 'POLL' ? (
        <InlineGroupPollVote groupId={ownerId} toolId={item.id} />
      ) : null}
      <Button
        variant={item.kind === 'POLL' ? 'ghost' : 'outline'}
        accessibilityLabel={`${label.action}: ${item.title}`}
        onPress={() => router.push(`${base}/${label.path}/${item.id}`)}
      >
        {label.action}
      </Button>
    </Card>
  );
}

function usePinAction(item: FeedItem): ActionMenuOption | undefined {
  const setPinned = useMutation(api.contentFeed.mutations.setPinned);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  if (!item.canPin) return undefined;
  const pinned = item.pinnedAt !== undefined;

  return {
    label: pinned ? 'Unpin' : 'Pin',
    icon: pinned ? 'remove-circle-outline' : 'pin-outline',
    disabled: pending,
    onPress: async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPending(true);
      try {
        await setPinned({
          item:
            item.kind === 'POST'
              ? { kind: item.kind, id: item.id }
              : { kind: item.kind, id: item.id },
          pinned: !pinned,
          expectedRevision: item.pinRevision,
        });
      } catch (error) {
        const data: unknown =
          error instanceof ConvexError ? error.data : undefined;
        const message =
          data &&
          typeof data === 'object' &&
          'message' in data &&
          typeof data.message === 'string'
            ? data.message
            : 'Could not update pin. Try again.';
        toast.error(message);
      } finally {
        setPending(false);
        inFlight.current = false;
      }
    },
  };
}
