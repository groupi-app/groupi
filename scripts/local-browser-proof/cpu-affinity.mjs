import { readFileSync } from 'node:fs';

function cpuIds(list) {
  if (!list || !/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(list)) return [];
  return list.split(',').flatMap(range => {
    const [first, last = first] = range.split('-').map(Number);
    return Array.from(
      { length: last - first + 1 },
      (_, index) => first + index
    );
  });
}

export function browserSuiteCpuSets(allowed, siblingsOf) {
  const cpus = cpuIds(allowed);
  if (cpus.length < 4) return null;

  const cores = new Map();
  for (const cpu of cpus) {
    const siblings = cpuIds(siblingsOf(cpu));
    if (!siblings.includes(cpu)) return null;
    const core = siblings.join(',');
    if (!cores.has(core)) cores.set(core, []);
    cores.get(core).push(cpu);
  }

  const backend = [];
  const browser = [];
  for (const core of cores.values()) {
    if (backend.length < 2) backend.push(...core);
    else browser.push(...core);
  }
  if (browser.length < 2) return null;

  // Let both workloads use both physical cores on a two-core SMT runner.
  // Convex retains its higher CPU weight when they contend.
  const hybrid = cores.size === 2;
  return {
    layout: hybrid ? 'HYBRID' : 'DISTINCT',
    backend: (hybrid ? cpus : backend).join(','),
    browser: (hybrid ? cpus : browser).join(','),
  };
}

export function currentCpuSet() {
  const status = readFileSync('/proc/self/status', 'utf8');
  return status.match(/^Cpus_allowed_list:[ \t]*(\S+)$/m)?.[1];
}

export function currentBrowserSuiteCpuSets() {
  return browserSuiteCpuSets(currentCpuSet(), cpu =>
    readFileSync(
      `/sys/devices/system/cpu/cpu${cpu}/topology/thread_siblings_list`,
      'utf8'
    ).trim()
  );
}

export function checkCpuSet(expected) {
  const actual = cpuIds(currentCpuSet());
  return (
    expected
      .split(',')
      .map(Number)
      .sort((a, b) => a - b)
      .join(',') === actual.join(',')
  );
}
