import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Header } from 'tar';
import { expect, test } from 'vitest';
import { extractTarball } from '../src/extract/index.ts';

type Entry = { path: string; body?: string; type?: 'File' | 'SymbolicLink'; linkpath?: string };

function tarball(...entries: Entry[]) {
  const blocks = entries.flatMap(({ path, body = '', type = 'File', linkpath }) => {
    const header = new Header({ path, type, linkpath, size: body.length, mode: 0o755 });
    header.encode();
    const data = Buffer.alloc(Math.ceil(body.length / 512) * 512);
    data.write(body);
    return [header.block!, data];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

test('extracts the package without its root directory', async () => {
  const dir = await extractTarball(tarball({ path: 'package/lib/a.js', body: 'ok' }));
  expect(readFileSync(`${dir}/lib/a.js`, 'utf8')).toBe('ok');
  rmSync(dir, { recursive: true });
});

test.each<[string, Entry, RegExp]>([
  ['..', { path: 'package/../../evil.js', body: 'x' }, /traversal/],
  ['.. with backslashes', { path: 'package\\..\\..\\evil.js', body: 'x' }, /traversal/],
  ['absolute path', { path: '/evil.js', body: 'x' }, /absolute/],
  ['drive letter', { path: 'C:/evil.js', body: 'x' }, /absolute/],
  ['absolute symlink', { path: 'package/a', type: 'SymbolicLink', linkpath: '/etc' }, /outside/],
  [
    'relative symlink',
    { path: 'package/a', type: 'SymbolicLink', linkpath: '../../etc' },
    /outside/,
  ],
])('rejects %s', async (_name, entry, message) => {
  await expect(extractTarball(tarball(entry))).rejects.toThrow(message);
});

test('never creates links, even internal ones', async () => {
  const dir = await extractTarball(
    tarball(
      { path: 'package/a.js', body: 'a' },
      { path: 'package/b.js', type: 'SymbolicLink', linkpath: 'a.js' },
    ),
  );
  expect(readdirSync(dir)).toEqual(['a.js']);
  rmSync(dir, { recursive: true });
});

test('enforces the limits', async () => {
  const bomb = tarball({ path: 'package/a', body: 'x'.repeat(100_000) });
  await expect(extractTarball(bomb, { maxBytes: 10_000, maxFiles: 10 })).rejects.toThrow();
  const many = tarball({ path: 'package/a' }, { path: 'package/b' });
  await expect(extractTarball(many, { maxBytes: 1e6, maxFiles: 1 })).rejects.toThrow(/too many/);
});

test('rejects names that differ only in case', async () => {
  const clash = tarball({ path: 'package/a.js' }, { path: 'package/A.js' });
  await expect(extractTarball(clash)).rejects.toThrow(/case/);
});
