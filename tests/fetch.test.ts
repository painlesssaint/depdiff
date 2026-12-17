import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { fetchTarball, isRegistrySpec } from '../src/fetch/index.ts';

test('downloads each package@version only once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'depdiff-test-'));
  const get = vi.fn(async () => Buffer.from('tarball'));
  const options = { cacheFile: join(dir, 'cache.db'), get };
  await fetchTarball('a@1.0.0', options);
  expect((await fetchTarball('a@1.0.0', options)).toString()).toBe('tarball');
  expect(get).toHaveBeenCalledTimes(1);
  rmSync(dir, { recursive: true });
});

test('accepts only exact registry versions', () => {
  for (const spec of ['lodash@4.17.21', '@babel/core@8.0.0-rc.1'])
    expect(isRegistrySpec(spec)).toBe(true);
  for (const spec of [
    'lodash',
    'lodash@latest',
    'lodash@^4.0.0',
    'a@git+https://example.com/a.git',
    'a@file:../a',
    '../a@1.0.0',
  ])
    expect(isRegistrySpec(spec)).toBe(false);
});
