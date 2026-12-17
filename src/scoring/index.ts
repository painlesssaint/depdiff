import type { Capability } from '../types.ts';

// ponytail: a fixed list until the rule-based score of phase 2 (2.2) replaces it.
const HIGH_RISK: Partial<Record<Capability['type'], (c: Capability) => boolean>> = {
  lifecycle: () => true,
  filesystem: () => true, // only sensitive paths are reported
  process: (c) => c.api !== 'import',
  env: (c) => c.target === '*',
  'dynamic-exec': (c) => !/^(?:require|import\(\)|import)$/.test(c.api) && c.target === null,
  binaries: (c) => c.api === 'executable' || c.api === 'native-addon',
  network: (c) => !/^(?:url-literal|import)$/.test(c.api) && c.target !== '(relative)',
  unparseable: (c) => c.api === 'parser-crash',
};

/** High risk when it appears in a new version, even if it was there before under another target. */
export const isHighRisk = (c: Capability) => HIGH_RISK[c.type]?.(c) ?? false;
