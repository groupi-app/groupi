const week = 7 * 86400_000;
const key = ({ browser, caseId, signature }) =>
  [browser, caseId, signature].join('/');

export function flakeActions(observations, issues, now = Date.now()) {
  const unique = new Map();
  for (const observation of observations) {
    const identity = [observation.browser, observation.runId].join('/');
    if (!unique.has(identity) && observation.timestamp <= now)
      unique.set(identity, observation);
  }
  const ordered = [...unique.values()].sort(
    (first, second) =>
      first.timestamp - second.timestamp || first.runId - second.runId
  );
  const occurrences = new Map();
  const tracked = new Map(issues.map(issue => [key(issue), issue]));
  for (const { browser, runId, timestamp, result } of ordered) {
    if (now - timestamp > week || !result?.complete || !result.safetyVerified)
      continue;
    for (const { caseId, signature, kind } of result.findings ?? []) {
      if (kind !== 'flake') continue;
      const identity = { browser, caseId, signature };
      const group = occurrences.get(key(identity)) ?? {
        ...identity,
        runIds: [],
      };
      group.runIds.push(runId);
      occurrences.set(key(identity), group);
    }
  }

  const actions = [];
  for (const [identity, group] of occurrences) {
    if (group.runIds.length < 2) continue;
    const issue = tracked.get(identity);
    if (!issue) actions.push({ action: 'open', ...group });
    else if (issue.closed && issue.closedAt < now) {
      const recurringRuns = ordered.filter(
        observation =>
          observation.browser === issue.browser &&
          observation.timestamp > issue.closedAt &&
          group.runIds.includes(observation.runId)
      );
      if (recurringRuns.length >= 2)
        actions.push({
          action: 'reopen',
          number: issue.number,
          ...group,
          runIds: recurringRuns.map(run => run.runId),
        });
    }
  }
  for (const issue of issues.filter(issue => !issue.closed)) {
    const recent = ordered
      .filter(observation => observation.browser === issue.browser)
      .slice(-10);
    if (
      recent.length === 10 &&
      recent.every(
        ({ result }) =>
          result?.complete &&
          result.safetyVerified &&
          result.cases?.[issue.caseId]?.length === 1 &&
          result.cases[issue.caseId][0] === 'passed'
      )
    )
      actions.push({ action: 'close', number: issue.number });
  }
  return actions;
}
