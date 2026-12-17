import { posix } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as tar from 'tar';
import type { PackageFiles } from '../types.ts';

const DEFAULT_LIMITS = { maxBytes: 512 * 1024 * 1024, maxFiles: 100_000 };

const isAbsolute = (p: string) => /^(?:[/\\]|[a-z]:)/i.test(p);
const segments = (p: string) => p.split(/[/\\]/);

function assertSafe(entry: tar.ReadEntry) {
  const { path, linkpath } = entry;
  if (isAbsolute(path)) throw new Error(`Unsafe tarball: absolute path "${path}"`);
  if (segments(path).includes('..')) throw new Error(`Unsafe tarball: path traversal "${path}"`);
  if (entry.type !== 'SymbolicLink' && entry.type !== 'Link') return;
  const link = (linkpath ?? '').replaceAll('\\', '/');
  // Symlink targets are relative to the entry; hard link targets to the archive root.
  const target = posix.join(entry.type === 'Link' ? '.' : posix.dirname(path), link);
  if (isAbsolute(link) || segments(target)[0] === '..')
    throw new Error(`Unsafe tarball: link "${path}" points outside the package`);
}

/**
 * Reads the files of an npm tarball into memory. Nothing is written to disk, so the code under
 * analysis never lands where an editor, an antivirus or a careless `node` could pick it up.
 */
export async function readTarball(tarball: Buffer, limits = DEFAULT_LIMITS): Promise<PackageFiles> {
  // Decompressing with a hard cap stops gzip bombs.
  const gzipped = tarball[0] === 0x1f && tarball[1] === 0x8b;
  const raw = gzipped ? gunzipSync(tarball, { maxOutputLength: limits.maxBytes }) : tarball;
  if (raw.length > limits.maxBytes) throw new Error('Unsafe tarball: too large');

  const files = new Map<string, Uint8Array>();
  let entries = 0;
  for await (const entry of tar.entries(raw)) {
    if (++entries > limits.maxFiles) throw new Error('Unsafe tarball: too many files');
    // A hostile path means a hostile package: reject it whole rather than skip the entry.
    assertSafe(entry);
    if (entry.type !== 'File' && entry.type !== 'OldFile') continue; // links are never followed
    // Like npm, drop the root directory (`package/`).
    const path = entry.path.replaceAll('\\', '/').split('/').slice(1).join('/');
    if (path) files.set(path, await entry.bytes());
  }
  if (entries === 0) throw new Error('Invalid tarball: no entries');
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}
