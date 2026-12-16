export function complete(receipt) {
  return (
    receipt.status === 'passed' &&
    receipt.isolated === true &&
    receipt.captureVerified === true &&
    receipt.fixtureRetired === true &&
    receipt.discarded === true
  );
}
