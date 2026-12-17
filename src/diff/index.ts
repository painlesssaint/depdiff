import type { Capability, CapabilityDiff } from '../types.ts';

// Location is left out on purpose: moving code between files is not a new capability.
const identity = (c: Capability) => JSON.stringify([c.type, c.api, c.target]);

// ponytail: compares sets, so a second opaque `fetch` next to an existing one is not reported.
// Compare counts per identity if that blind spot shows up in the evaluation.
export function diffCapabilities(before: Capability[], after: Capability[]): CapabilityDiff {
  const index = (list: Capability[]) => {
    const map = new Map<string, Capability>();
    for (const c of list) if (!map.has(identity(c))) map.set(identity(c), c);
    return map;
  };
  const [a, b] = [index(before), index(after)];
  const removed = [...a].filter(([id]) => !b.has(id)).map(([, c]) => c);
  const diff: CapabilityDiff = { added: [], removed, changed: [] };
  for (const [id, to] of b) {
    if (a.has(id)) continue;
    const i = removed.findIndex((c) => c.type === to.type && c.api === to.api);
    if (i === -1) diff.added.push(to);
    else diff.changed.push({ from: removed.splice(i, 1)[0]!, to });
  }
  return diff;
}
