import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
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

test.each<[string, string[], boolean]>([
  ['benign', [], false],
  ['moved', [], false],
  ['minified', [], false],
  [
    'exfil',
    [
      'filesystem fs.readFileSync .npmrc',
      'filesystem sensitive-path .npmrc',
      'network fetch example.com',
      'network url-literal example.com',
    ],
    true,
  ],
  ['obf', ['obfuscation base64-blob <hash>', 'dynamic-exec eval null'], true],
  [
    'dyn-require',
    ['process child_process.execSync echo synthetic', 'process import child_process'],
    true,
  ],
  ['env-dump', ['env process.env *'], true],
  ['postinstall', ['lifecycle postinstall node setup.js'], true],
])('fixture %s', async (name, expected, highRisk) => {
  const result = await comparePackages(`fixtures/${name}-v1`, `fixtures/${name}-v2`);
  const added = result.added.map((c) =>
    `${c.type} ${c.api} ${c.target}`.replace(/[\da-f]{12}$/, '<hash>'),
  );
  expect(added).toEqual(expected);
  expect(result.removed).toEqual([]);
  expect(result.changed).toEqual([]);
  expect(result.highRisk).toBe(highRisk);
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
  const comparison = { from: side, to: side, added, removed: [], changed: [], highRisk: false };
  expect(renderTerminal(comparison)).not.toContain('\x1b');
});

test('code that crashes the parser is reported and the rest is still analyzed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'depdiff-test-'));
  cpSync('fixtures/exfil-v2', dir, { recursive: true });
  // Overflows the native stack of oxc, which kills the whole process.
  writeFileSync(join(dir, 'crash.js'), `x = ${'['.repeat(1_000_000)}${']'.repeat(1_000_000)}`);
  const result = await comparePackages('fixtures/exfil-v1', dir);
  expect(result.added.map((c) => `${c.api} ${c.target}`)).toEqual([
    'parser-crash crash.js',
    'fs.readFileSync .npmrc',
    'sensitive-path .npmrc',
    'fetch example.com',
    'url-literal example.com',
  ]);
  expect(result.to.failed).toEqual([{ file: 'crash.js', error: 'crashed the parser' }]);
  expect(result.highRisk).toBe(true);
  rmSync(dir, { recursive: true });
}, 30_000);

test.each([
  ['benign', 0],
  ['exfil', 1],
])('exit code of the CLI: %s', async (name, code) => {
  const run = promisify(execFile)(process.execPath, [
    'src/cli/index.ts',
    'compare',
    `fixtures/${name}-v1`,
    `fixtures/${name}-v2`,
  ]);
  if (code === 0) await expect(run).resolves.toBeDefined();
  else await expect(run).rejects.toMatchObject({ code });
});
