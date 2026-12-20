import { useRef, useState } from 'react';

export function useApplicationReviewActions(canReview: boolean) {
  const inFlight = useRef(false);
  const committed = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [settledDecisions, setSettledDecisions] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [message, setMessage] = useState('');

  async function run(
    action: () => Promise<unknown>,
    success: string,
    failure: (error: unknown) => string,
    applicationId?: string
  ) {
    if (
      !canReview ||
      inFlight.current ||
      (applicationId && committed.current.has(applicationId))
    )
      return;

    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (applicationId) {
        committed.current.add(applicationId);
        setSettledDecisions(new Set(committed.current));
      }
      setMessage(success);
    } catch (error) {
      setMessage(failure(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, settledDecisions, message, run };
}
