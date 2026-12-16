import { ConvexHttpClient } from 'convex/browser';

const runId = process.env.GROUPI_TEST_RUN_ID;
const fixtureKey = process.env.E2E_FIXTURE_KEY;
if (!runId || !fixtureKey) process.exit(1);

const client = new ConvexHttpClient('http://localhost:3210');
const cursors = new Set();
let confirmed = true;
let cursor = null;
do {
  const page = await client.action('e2e/mutations:cleanupFixtureRun', {
    runId,
    fixtureKey,
    cursor,
  });
  if (
    page.unconfirmedAttemptIds.length ||
    !page.receipts.every(
      receipt =>
        receipt.runId === runId &&
        receipt.success === true &&
        Number.isFinite(receipt.retiredAt)
    )
  ) {
    confirmed = false;
  }
  cursor = page.nextCursor;
  if (cursors.has(cursor)) process.exit(1);
  cursors.add(cursor);
} while (cursor !== null);

process.exitCode = confirmed ? 0 : 1;
