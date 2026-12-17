import { deepEqual, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyBackendLogResponse,
  classifyRecentBackendLogs,
} from './backend-log-diagnostic.mjs';

test('classifies the server-side cause of a redacted Event query error', async () => {
  const completion = {
    kind: 'Completion',
    udfType: 'Query',
    identifier: 'events/queries.js:getEventHeader',
    error: 'Query isolate timed out while processing private fixture input',
    logLines: [
      { messages: ['GROUPI_PROOF_BACKEND_QUERY_EVENT_HEADER_OVERLOADED'] },
    ],
  };
  const response = Response.json({
    entries: [
      completion,
      { ...completion, udfType: 'Mutation' },
      { ...completion, identifier: 'private/path:privateName' },
      { ...completion, componentPath: 'some-component' },
    ],
  });
  deepEqual(await classifyBackendLogResponse(response), [
    'GROUPI_PROOF_BACKEND_QUERY_EVENT_HEADER_TIMEOUT',
  ]);
});

test('does not process oversized log responses', async () => {
  await rejects(
    classifyBackendLogResponse(new Response('x'.repeat(524289))),
    /Backend log response too large/
  );
});

test('attributes shared feed and nested Group Poll queries to fixed labels', async () => {
  const entries = [
    ['contentFeed/queries:list', 'Query rate limit exceeded'],
    ['contentFeed/queries:listPinned', 'permission denied'],
    ['groupPolls/queries:getPoll', 'private fixture data'],
  ].map(([identifier, error]) => ({
    identifier,
    error,
    kind: 'Completion',
    udfType: 'Query',
  }));
  deepEqual(await classifyBackendLogResponse(Response.json({ entries })), [
    'GROUPI_PROOF_BACKEND_QUERY_GROUP_POLL_OTHER',
    'GROUPI_PROOF_BACKEND_QUERY_CONTENT_FEED_PINNED_ACCESS_DENIED',
    'GROUPI_PROOF_BACKEND_QUERY_CONTENT_FEED_LIST_RATE_LIMIT',
  ]);
});

test('retries an unavailable log window with a bounded recent window', async () => {
  const cursors = [];
  const labels = await classifyRecentBackendLogs({
    browserStartedMs: 100_000,
    nowMs: 400_000,
    fetchSince: async cursor => {
      cursors.push(cursor);
      if (cursors.length === 1) return new Response('x'.repeat(524289));
      return Response.json({
        entries: [
          {
            kind: 'Completion',
            udfType: 'Query',
            identifier: 'contentFeed/queries:list',
            error: 'Query timed out',
          },
        ],
      });
    },
  });
  deepEqual(cursors, [220_000, 370_000]);
  deepEqual(labels, ['GROUPI_PROOF_BACKEND_QUERY_CONTENT_FEED_LIST_TIMEOUT']);
});

test('never retries the same cursor or reads the period before the browser', async () => {
  const cursors = [];
  await rejects(
    classifyRecentBackendLogs({
      browserStartedMs: 380_000,
      nowMs: 400_000,
      fetchSince: async cursor => {
        cursors.push(cursor);
        return new Response(null, { status: 503 });
      },
    }),
    /Backend logs unavailable/
  );
  deepEqual(cursors, [380_000]);
});
