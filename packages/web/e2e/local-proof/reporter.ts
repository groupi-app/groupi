import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

function failureCategory(message: string) {
  if (/Event edit missing after observer reload/.test(message))
    return 'EDIT_NOT_PERSISTED';
  if (/Event edit persisted without a live observer update/.test(message))
    return 'EDIT_NOT_LIVE';
  if (/Event settings access denied/.test(message)) return 'SETTINGS_DENIED';
  if (/strict mode violation/i.test(message)) return 'STRICT_LOCATOR';
  if (/toHaveURL|net::ERR_|navigation failed/i.test(message))
    return 'NAVIGATION';
  if (/HTTP status [1-5][0-9]{2}/.test(message)) return 'HTTP_STATUS';
  if (/timeout|timed out/i.test(message)) return 'TIMEOUT';
  if (/expect\(|locator\./i.test(message)) return 'UI_ASSERTION';
  if (/fixture|session/i.test(message)) return 'SESSION_SETUP';
  return 'UNKNOWN';
}

export default class ProofReporter implements Reporter {
  private retired = false;
  private passed = false;
  private count = 0;

  onStdOut(chunk: string | Buffer) {
    const marker = chunk.toString().trim();
    if (
      marker === 'GROUPI_PROOF_READY_FOR_DRILL' ||
      marker === 'GROUPI_PROOF_MULTIPLE_HEADER_SOCKETS' ||
      /^GROUPI_PROOF_SOCKET_AGE_(UNAVAILABLE|WITHIN_250MS|WITHIN_2S|OVER_2S)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_OBSERVER_ERROR_(NONE|REACT_DEPTH|TRANSITION|MISSING_CONTEXT|CONVEX_EXCEPTION|INVALID_TIME|SCRIPT_LOAD|REACT_HOOKS|OTHER)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_OBSERVER_(SOCKET_AUTH_ERROR|(SESSION|TOKEN)_(HTTP_(UNSEEN|OK|HTTP_4XX|HTTP_5XX|OTHER|NETWORK)|FAILURE_(UNSEEN|HTTP_4XX|HTTP_5XX|OTHER|NETWORK)))$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_OBSERVER_QUERY_FAILURE_(EVENT_HEADER|EVENT_ATTENDEES|EVENT_AVAILABILITY|EVENT_POST_FEED|ADDON_COMPLETION|EVENT_ADDONS|CURRENT_USER|OTHER_QUERY)_(AUTH_REQUIRED|ACCESS_DENIED|EVENT_NOT_FOUND|ARGUMENT_VALIDATION|READ_LIMIT|OTHER)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_OBSERVER_SOURCE_(EVENT_HEADER|EVENT_MEMBERS|EVENT_POSTS|EVENT_DATA|EVENT_ROUTE|EVENT_SETTINGS|ADDON_RUNTIME|GROUP_HISTORY|AUTH_LAYOUT|CONVEX_PROVIDER|VISIBILITY_PROVIDER|GLOBAL_USER|REACT|CONVEX_CLIENT|BETTER_AUTH|MOTION|UNRESOLVED)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_OBSERVER_VIEW_(EVENT_ERROR|EVENT_LOADING|EVENT_REDIRECT|EVENT_ROUTE|EVENT_LIST|EVENT_SUBPAGE|SIGN_IN|ONBOARDING|OTHER_ROUTE|UNAVAILABLE)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_OBSERVER_TITLE_(ABSENT|MULTIPLE|ORIGINAL|UPDATED|OTHER|UNAVAILABLE)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_SOCKET_(UPDATED|AUTH_ERROR|INITIAL_ONLY|NO_HEADER_VALUE|NO_HEADER_SUBSCRIPTION|NO_SOCKET)$/.test(
        marker
      ) ||
      /^GROUPI_PROOF_STEP_(AUTH|ONBOARDING|CREATE|CREATE_DATE|CREATE_PERMISSIONS|CREATE_ADDONS|SYNC|SYNC_LOGIN|SYNC_SESSION|SYNC_VIEW|SYNC_EDIT|SYNC_SAVE|SYNC_LIVE|SYNC_RELOAD|INVITE|INVITE_SENT)$/.test(
        marker
      )
    ) {
      process.stdout.write(marker + '\n');
    }
  }

  onTestEnd(_test: TestCase, result: TestResult) {
    this.count++;
    if (result.errors.length) {
      process.stdout.write(
        'GROUPI_PROOF_FAILURE_' +
          failureCategory(result.errors[0]?.message ?? '') +
          '\n'
      );
    }

    if (
      result.errors.some(error =>
        error.message?.includes('Induced browser proof failure')
      )
    ) {
      console.log('GROUPI_PROOF_INJECTED');
    }
    if (
      result.errors.some(error =>
        error.message?.includes('Observed isolated backend outage')
      )
    ) {
      process.stdout.write('GROUPI_PROOF_OBSERVED_BACKEND_OUTAGE\n');
    }
    const runId = process.env.GROUPI_TEST_RUN_ID;
    this.retired = result.attachments.some(attachment => {
      if (attachment.name !== 'fixture-cleanup' || !attachment.body)
        return false;
      const receipt = JSON.parse(attachment.body.toString());
      return (
        runId &&
        receipt.runId === runId &&
        receipt.success === true &&
        typeof receipt.attemptId === 'string' &&
        Number.isFinite(receipt.retiredAt)
      );
    });
    this.passed = result.status === 'passed' && result.retry === 0;
  }

  onEnd(result: FullResult) {
    if (this.retired) console.log('GROUPI_PROOF_FIXTURE_RETIRED');
    if (
      result.status === 'passed' &&
      (this.count !== 1 || !this.retired || !this.passed)
    ) {
      return Promise.resolve({ status: 'failed' as const });
    }
  }
}
