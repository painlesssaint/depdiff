import { expect, test } from 'vitest';
import { comparePackages } from '../src/analyze.ts';
import { diffCapabilities } from '../src/diff/index.ts';
import { renderTerminal } from '../src/report/terminal.ts';
import type { Capability } from '../src/types.ts';

const fetchTo = (target: string, file = 'a.js'): Capability => ({
  type: 'network',
  api: 'fetch',
  target,
  file,
  line: 1,
});

test.each<[string, string[]]>([
  ['benign', []],
  ['moved', []],
  ['minified', []],
  [
    'exfil',
    [
      'filesystem fs.readFileSync .npmrc',
      'filesystem sensitive-path .npmrc',
      'network fetch example.com',
      'network url-literal example.com',
    ],
  ],
  ['obf', ['obfuscation base64-blob <hash>', 'dynamic-exec eval null']],
  [
    'dyn-require',
    ['process child_process.execSync echo synthetic', 'process import child_process'],
  ],
  ['env-dump', ['env process.env *']],
  ['postinstall', ['lifecycle postinstall node setup.js']],
])('fixture %s', async (name, expected) => {
  const result = await comparePackages(`fixtures/${name}-v1`, `fixtures/${name}-v2`);
  const added = result.added.map((c) =>
    `${c.type} ${c.api} ${c.target}`.replace(/[\da-f]{12}$/, '<hash>'),
  );
  expect(added).toEqual(expected);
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
  const comparison = { from: side, to: side, added, removed: [], changed: [] };
  expect(renderTerminal(comparison)).not.toContain('\x1b');
});
