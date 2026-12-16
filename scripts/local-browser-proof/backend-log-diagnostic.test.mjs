import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { classifyBackendLogResponse } from './backend-log-diagnostic.mjs';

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
  deepEqual(
    await classifyBackendLogResponse(new Response('x'.repeat(524289))),
    []
  );
});
