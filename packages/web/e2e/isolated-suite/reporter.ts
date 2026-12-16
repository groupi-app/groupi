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
    if (result.status === 'passed' || result.status === 'skipped') return;

    const message = result.error?.message ?? '';
    let category = 'other';
    if (result.status === 'timedOut') category = 'timeout';
    else if (result.status === 'interrupted') category = 'interrupted';
    else if (message.includes('strict mode violation'))
      category = 'strict-locator';
    else if (message.includes('expect(')) category = 'assertion';
    else if (message.includes('[CONVEX')) {
      if (message.includes('VALIDATION_ERROR')) category = 'backend-validation';
      else if (message.includes('CONFLICT')) category = 'backend-conflict';
      else if (/UNAUTHENTICATED|FORBIDDEN|UNAUTHORIZED/.test(message))
        category = 'backend-auth';
      else category = 'backend-other';
    }

    const location = result.error?.location;
    const line =
      location?.file === test.location.file
        ? location.line
        : test.location.line;
    const annotation = (name: string) =>
      result.annotations.filter(entry => entry.type === name).at(-1)
        ?.description;
    const phase = annotation('suite-phase') ?? 'unknown';
    category = annotation('suite-error-category') ?? category;
    const route = annotation('suite-error-route');
    const details = [id, result.retry, category, phase, line];
    if (route) {
      details.push(route);
      const callSite = annotation('suite-hydration-call-site');
      if (callSite) details.push(callSite);
    }
    console.log('GROUPI_SUITE_FAILURE ' + JSON.stringify(details));
  }

  onEnd() {
    console.log(
      'GROUPI_SUITE_ATTEMPTS ' +
        JSON.stringify(Object.fromEntries(this.attempts))
    );
  }
}
