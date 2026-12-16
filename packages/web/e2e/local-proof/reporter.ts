import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

export default class ProofReporter implements Reporter {
  private retired = false;
  private passed = false;

  onTestEnd(_test: TestCase, result: TestResult) {
    if (
      result.errors.some(
        error => error.message === 'Error: Induced browser proof failure'
      )
    ) {
      console.log('GROUPI_PROOF_INJECTED');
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
    if (result.status === 'passed' && (!this.retired || !this.passed)) {
      return { status: 'failed' as const };
    }
  }
}
