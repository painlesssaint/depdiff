import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as tar from 'tar';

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

/** Extracts an npm tarball into a new temporary directory. The caller deletes it. */
export async function extractTarball(tarball: Buffer, limits = DEFAULT_LIMITS): Promise<string> {
  // Decompressing in memory with a hard cap stops gzip bombs before anything reaches the disk.
  const gzipped = tarball[0] === 0x1f && tarball[1] === 0x8b;
  const raw = gzipped ? gunzipSync(tarball, { maxOutputLength: limits.maxBytes }) : tarball;
  if (raw.length > limits.maxBytes) throw new Error('Unsafe tarball: too large');

  // Validate every entry first, so a bad tarball is rejected whole.
  const entries: tar.ReadEntry[] = [];
  for await (const entry of tar.entries(raw)) entries.push(entry);
  if (entries.length === 0) throw new Error('Invalid tarball: no entries');
  if (entries.length > limits.maxFiles) throw new Error('Unsafe tarball: too many files');
  const seen = new Map<string, string>();
  for (const entry of entries) {
    assertSafe(entry);
    if (entry.type === 'Directory') continue;
    // On Windows/macOS one of the two would overwrite the other and never be analyzed.
    const clash = seen.get(entry.path.toLowerCase());
    if (clash !== undefined && clash !== entry.path)
      throw new Error(`Cannot extract safely: "${clash}" and "${entry.path}" differ only in case`);
    seen.set(entry.path.toLowerCase(), entry.path);
  }

  const dir = await mkdtemp(join(tmpdir(), 'depdiff-'));
  try {
    const filter = (_path: string, entry: unknown) => {
      const e = entry as tar.ReadEntry;
      const isDir = e.type === 'Directory';
      e.mode = isDir ? 0o755 : 0o644; // always readable, never executable
      return isDir || e.type === 'File' || e.type === 'OldFile'; // links are never created
    };
    await tar.extract({ input: raw, cwd: dir, strip: 1, filter });
    return dir;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
