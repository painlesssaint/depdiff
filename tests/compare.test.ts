import { expect, test } from 'vitest';
import { comparePackages } from '../src/analyze.js';
import { diffCapabilities } from '../src/diff/index.js';
import { renderTerminal } from '../src/report/terminal.js';
import type { Capability } from '../src/types.js';

const fetchTo = (target: string, file = 'a.js'): Capability => ({
  type: 'network',
  api: 'fetch',
  target,
  file,
  line: 1,
});

test('the exfil fixture adds exactly one network call and its host', async () => {
  const result = await comparePackages('fixtures/exfil-v1', 'fixtures/exfil-v2');
  expect(result.added).toEqual([
    { ...fetchTo('example.com', 'index.js'), line: 14 },
    { ...fetchTo('example.com', 'index.js'), api: 'url-literal', line: 14 },
  ]);
  expect(result.removed).toEqual([]);
  expect(result.changed).toEqual([]);
});

test('moved code is not a change; a new host is', () => {
  const before = [fetchTo('a.com')];
  expect(diffCapabilities(before, [fetchTo('a.com', 'b.js')])).toEqual({
    added: [],
    removed: [],
    changed: [],
  });
  expect(diffCapabilities(before, [fetchTo('evil.com')]).changed).toHaveLength(1);
});

test('untrusted text cannot send escape sequences to the terminal', () => {
  const side = { spec: 'x', files: 1, failed: [] };
  const added = [fetchTo('a.com', '\x1b[2J.js')];
  expect(renderTerminal({ from: side, to: side, added, removed: [], changed: [] })).not.toContain(
    '\x1b',
  );
});
