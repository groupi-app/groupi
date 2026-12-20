const eventQueries = new Map([
  ['events/queries:getEventHeader', 'EVENT_HEADER'],
  ['events/queries:getEventAttendeesData', 'EVENT_ATTENDEES'],
  ['availability/queries:getEventAvailabilityData', 'EVENT_AVAILABILITY'],
  ['posts/queries:getEventPostFeed', 'EVENT_POST_FEED'],
  ['addons/queries:getAddonCompletionStatus', 'ADDON_COMPLETION'],
  ['addons/queries:getEventAddons', 'EVENT_ADDONS'],
  ['contentFeed/queries:list', 'CONTENT_FEED_LIST'],
  ['contentFeed/queries:listPinned', 'CONTENT_FEED_PINNED'],
  ['groupPolls/queries:getPoll', 'GROUP_POLL'],
]);

const reasons = [
  [
    'AUTH_REQUIRED',
    /Unauthenticated|Authentication required|Not authenticated/i,
  ],
  ['ACCESS_DENIED', /permission|access denied|not a member|forbidden/i],
  [
    'READ_LIMIT',
    /too many reads|too many (?:bytes|documents) read|Read limit/i,
  ],
  [
    'OVERLOADED',
    /overloaded|too many concurrent|concurrency limit|no available workers/i,
  ],
  ['RATE_LIMIT', /rate limit|TooManyRequests/i],
  ['TIMEOUT', /timed out|deadline exceeded|TimeoutError/i],
  [
    'RESOURCE_LIMIT',
    /out of memory|heap limit|memory limit|isolate.+(?:terminated|limit)/i,
  ],
  [
    'CONCURRENCY',
    /OptimisticConcurrencyControl|optimistic concurrency|inconsistent snapshot/i,
  ],
  ['MISSING_COMPONENT', /ComponentNotFound|component.+not registered/i],
];

export async function classifyBackendLogResponse(response) {
  if (!response.ok || !response.body)
    throw new Error('Backend logs unavailable');
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 512 * 1024) throw new Error('Backend log response too large');
    body += decoder.decode(chunk, { stream: true });
  }
  const { entries } = JSON.parse(body + decoder.decode());
  if (!Array.isArray(entries)) throw new Error('Invalid backend log response');
  const labels = new Set();
  for (const entry of entries.slice(-512).reverse()) {
    if (
      entry?.kind !== 'Completion' ||
      entry.udfType !== 'Query' ||
      typeof entry.error !== 'string' ||
      !entry.error ||
      typeof entry.identifier !== 'string' ||
      entry.componentPath
    )
      continue;
    const query = eventQueries.get(entry.identifier.replace(/\.js:/, ':'));
    if (!query) continue;
    const message = entry.error.slice(0, 8192);
    const reason =
      reasons.find(([, pattern]) => pattern.test(message))?.[0] ?? 'OTHER';
    labels.add('GROUPI_PROOF_BACKEND_QUERY_' + query + '_' + reason);
    if (labels.size === 12) break;
  }
  return [...labels];
}

export async function classifyRecentBackendLogs({
  browserStartedMs,
  nowMs,
  fetchSince,
}) {
  const cursor = Math.max(browserStartedMs, nowMs - 180_000);
  try {
    return await classifyBackendLogResponse(await fetchSince(cursor));
  } catch (error) {
    // Busy browser jobs can exceed the response budget over three minutes.
    const recentCursor = nowMs - 30_000;
    if (recentCursor <= cursor) throw error;
    return classifyBackendLogResponse(await fetchSince(recentCursor));
  }
}
