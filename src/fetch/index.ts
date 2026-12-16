import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import pacote from 'pacote';

// Only `name@exact-version`. Anything else is refused on purpose: pacote runs `prepare` scripts for
// git and directory specs, and ranges or tags are not immutable, so they cannot be cached.
const SPEC =
  /^(?:@[a-z0-9~-][\w.~-]*\/)?[a-z0-9~-][\w.~-]*@\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i;

export const isRegistrySpec = (spec: string) => SPEC.test(spec);

const defaultCache = () =>
  join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'depdiff', 'cache.db');

type Download = (spec: string) => Promise<Buffer>;

// pacote checks the bytes against the integrity published by the registry (EINTEGRITY on mismatch).
const download: Download = (spec) => pacote.tarball(spec);

export async function fetchTarball(
  spec: string,
  { cacheFile = defaultCache(), get = download } = {},
): Promise<Buffer> {
  if (!isRegistrySpec(spec)) throw new Error(`Expected <package>@<exact version>, got "${spec}"`);
  mkdirSync(dirname(cacheFile), { recursive: true });
  const db = new Database(cacheFile);
  try {
    db.exec('CREATE TABLE IF NOT EXISTS tarballs (spec TEXT PRIMARY KEY, data BLOB NOT NULL)');
    const hit = db.prepare('SELECT data FROM tarballs WHERE spec = ?').get(spec) as
      { data: Buffer } | undefined;
    if (hit) return hit.data;
    const data = Buffer.from(await get(spec));
    db.prepare('INSERT OR REPLACE INTO tarballs VALUES (?, ?)').run(spec, data);
    return data;
  } finally {
    db.close();
  }
}
