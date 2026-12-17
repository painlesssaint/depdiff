import { gzipSync } from 'node:zlib';
import { Header } from 'tar';
import { expect, test } from 'vitest';
import { readTarball } from '../src/extract/index.ts';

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

test('reads the files without the root directory', async () => {
  const files = await readTarball(
    tarball({ path: 'package/lib/a.js', body: 'ok' }, { path: 'package/README.md', body: 'md' }),
  );
  expect([...files.keys()]).toEqual(['README.md', 'lib/a.js']);
  expect(Buffer.from(files.get('lib/a.js')!).toString()).toBe('ok');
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
  await expect(readTarball(tarball(entry))).rejects.toThrow(message);
});

test('never follows links, even internal ones', async () => {
  const files = await readTarball(
    tarball(
      { path: 'package/a.js', body: 'a' },
      { path: 'package/b.js', type: 'SymbolicLink', linkpath: 'a.js' },
    ),
  );
  expect([...files.keys()]).toEqual(['a.js']);
});

test('enforces the limits', async () => {
  const bomb = tarball({ path: 'package/a', body: 'x'.repeat(100_000) });
  await expect(readTarball(bomb, { maxBytes: 10_000, maxFiles: 10 })).rejects.toThrow();
  const many = tarball({ path: 'package/a' }, { path: 'package/b' });
  await expect(readTarball(many, { maxBytes: 1e6, maxFiles: 1 })).rejects.toThrow(/too many/);
});
