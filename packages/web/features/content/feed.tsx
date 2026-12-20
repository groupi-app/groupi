'use client';

import { Component, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { MoreHorizontal, Pin, PinOff } from 'lucide-react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { GroupFormInteraction } from '@/components/organisms/group-forms';
import { GroupListInteraction } from '@/components/organisms/group-lists';
import { GroupPollInteraction } from '@/components/organisms/group-polls';
import {
  EventToolScope,
  useContentBase,
  type ContentOwnerId,
} from './tool-scope';

type FeedRow = FunctionReturnType<
  typeof api.contentFeed.queries.list
>['page'][number];
export type PostRow = Extract<FeedRow, { kind: 'POST' }>;
type ToolRow = Exclude<FeedRow, PostRow>;

type FeedProps = {
  parent: { groupId: Id<'groups'> } | { eventId: Id<'events'> };
  newAction?: ReactNode;
  renderPost: (row: PostRow) => ReactNode;
};

class FeedBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className='space-y-2'>
        <p role='alert' className='text-sm text-muted-foreground'>
          The feed is unavailable. Access may have changed.
        </p>
        <Button variant='outline' onClick={this.props.onRetry}>
          Retry feed
        </Button>
      </div>
    );
  }
}

export function ContentFeed({ parent, newAction, renderPost }: FeedProps) {
  const [attempt, setAttempt] = useState(0);
  const ownerId = 'eventId' in parent ? parent.eventId : parent.groupId;
  const headingId = useId();
  const body = <FeedEntries parent={parent} renderPost={renderPost} />;
  return (
    <section id='posts' aria-labelledby={headingId} className='space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h2 id={headingId} className='font-heading text-xl font-semibold'>
          Feed
        </h2>
        {newAction}
      </div>
      <FeedBoundary
        key={`${ownerId}:${attempt}`}
        onRetry={() => setAttempt(n => n + 1)}
      >
        {'eventId' in parent ? (
          <EventToolScope eventId={parent.eventId}>{body}</EventToolScope>
        ) : (
          body
        )}
      </FeedBoundary>
    </section>
  );
}

function FeedEntries({ parent, renderPost }: Omit<FeedProps, 'newAction'>) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.contentFeed.queries.list,
    parent,
    { initialNumItems: 12 }
  );
  const pinned = useQuery(api.contentFeed.queries.listPinned, parent);
  const ownerId = 'eventId' in parent ? parent.eventId : parent.groupId;
  const pinnedIds = new Set(pinned?.map(row => row.id));
  const entries = [
    ...(pinned ?? []),
    ...results.filter(row => !pinnedIds.has(row.id)),
  ];

  return (
    <>
      {entries.length > 0 && (
        <ul className='space-y-3'>
          {entries.map(row => (
            <li key={row.id}>
              {row.kind === 'POST' ? (
                renderPost(row)
              ) : (
                <FeedToolCard ownerId={ownerId} row={row} />
              )}
            </li>
          ))}
        </ul>
      )}
      {status === 'LoadingFirstPage' || pinned === undefined ? (
        <div role='status'>
          <span className='sr-only'>Loading feed…</span>
          <Skeleton className='h-24 w-full rounded-card' />
        </div>
      ) : entries.length === 0 && status === 'Exhausted' ? (
        <p className='text-sm text-muted-foreground'>
          Nothing has been shared yet.
        </p>
      ) : null}
      {(status === 'CanLoadMore' || status === 'LoadingMore') && (
        <Button
          variant='outline'
          disabled={status === 'LoadingMore'}
          onClick={() => loadMore(12)}
        >
          {status === 'LoadingMore' ? 'Loading more…' : 'Load more'}
        </Button>
      )}
    </>
  );
}

function FeedToolCard({
  ownerId,
  row,
}: {
  ownerId: ContentOwnerId;
  row: ToolRow;
}) {
  const base = useContentBase(ownerId);
  const setPinned = useMutation(api.contentFeed.mutations.setPinned);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ack, setAck] = useState<{ pinned: boolean; revision: number }>();
  const [panel, setPanel] = useState<'unopened' | 'expanded' | 'collapsed'>(
    'unopened'
  );
  const expanded = panel === 'expanded';
  const detailsId = useId();
  const revision = Math.max(row.pinRevision, ack?.revision ?? 0);
  const pinned =
    ack && ack.revision > row.pinRevision
      ? ack.pinned
      : row.pinnedAt !== undefined;
  const pinLabel = pinned ? 'Unpin' : 'Pin';
  const PinIcon = pinned ? PinOff : Pin;

  async function togglePin() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      setAck(
        await setPinned({
          item: { kind: row.kind, id: row.id },
          pinned: !pinned,
          expectedRevision: revision,
        })
      );
    } catch (cause) {
      const data: unknown = cause instanceof ConvexError ? cause.data : null;
      setError(
        data &&
          typeof data === 'object' &&
          'message' in data &&
          typeof data.message === 'string'
          ? data.message
          : 'Unable to update this pin. Try again.'
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (row.kind === 'POLL')
    return (
      <GroupPollInteraction
        groupId={ownerId}
        toolId={row.id}
        embedded
        titleLevel={3}
        pinned={pinned}
        extraActions={
          row.canPin ? (
            <Button
              variant='ghost'
              size='sm'
              disabled={busy}
              onClick={() => void togglePin()}
            >
              <PinIcon data-icon='inline-start' aria-hidden />
              {pinLabel}
            </Button>
          ) : undefined
        }
        actionError={error}
      />
    );

  const type = row.kind === 'FORM' ? 'Form' : 'List';
  const href = `${base}/${type.toLowerCase()}s/${row.id}`;
  return (
    <Card className='space-y-3 p-4' treatment='quiet'>
      <div className='flex items-start justify-between gap-3'>
        <div className='min-w-0 space-y-1'>
          <p className='flex items-center gap-2 text-xs text-muted-foreground'>
            {type}
            {pinned && (
              <span className='flex items-center gap-1'>
                <Pin className='size-3' aria-hidden />
                Pinned
              </span>
            )}
          </p>
          <h3 className='break-words font-heading font-semibold'>
            {row.title}
          </h3>
        </div>
        {row.canPin && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant='ghost'
                size='icon'
                aria-label={`Actions for ${row.title}`}
              >
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem
                disabled={busy}
                onSelect={() => void togglePin()}
              >
                <PinIcon aria-hidden />
                {pinLabel}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {row.description && (
        <p className='whitespace-pre-wrap break-words text-sm text-muted-foreground'>
          {row.description}
        </p>
      )}
      {error && (
        <p role='alert' className='text-sm text-error'>
          {error}
        </p>
      )}
      <Button
        variant='outline'
        size='sm'
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setPanel(expanded ? 'collapsed' : 'expanded')}
      >
        {expanded
          ? `Collapse ${type.toLowerCase()}`
          : row.kind === 'FORM'
            ? 'Fill out form'
            : 'Open list'}
      </Button>
      <div
        id={detailsId}
        hidden={!expanded}
        className='space-y-2 border-t border-border pt-3'
      >
        {panel !== 'unopened' && (
          <>
            {row.kind === 'FORM' ? (
              <GroupFormInteraction
                groupId={ownerId}
                toolId={row.id}
                embedded
              />
            ) : (
              <GroupListInteraction
                groupId={ownerId}
                toolId={row.id}
                embedded
              />
            )}
            <Link className='text-sm text-primary underline' href={href}>
              View full {type.toLowerCase()}
            </Link>
          </>
        )}
      </div>
    </Card>
  );
}
