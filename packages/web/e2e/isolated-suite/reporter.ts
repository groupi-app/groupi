import { createHash } from 'node:crypto';
import type {
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

function caseId(test: TestCase) {
  return createHash('sha256').update(test.id).digest('hex');
}

export default class SuiteReporter implements Reporter {
  private attempts = new Map<string, TestResult['status'][]>();

  onBegin(_config: unknown, suite: Suite) {
    console.log(
      'GROUPI_SUITE_INVENTORY ' + JSON.stringify(suite.allTests().map(caseId))
    );
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const id = caseId(test);
    const attempts = this.attempts.get(id) ?? [];
    attempts[result.retry] = result.status;
    this.attempts.set(id, attempts);
    console.log(
      'GROUPI_SUITE_CASE ' + JSON.stringify([id, result.retry, result.status])
    );
  }

  onEnd() {
    console.log(
      'GROUPI_SUITE_ATTEMPTS ' +
        JSON.stringify(Object.fromEntries(this.attempts))
    );
  }
}
