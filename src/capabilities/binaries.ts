import { basename, extname } from 'node:path';
import { isCode } from '../parse/index.ts';
import type { Capability, PackageFiles } from '../types.ts';

const BY_EXTENSION: Record<string, string> = {
  '.node': 'native-addon',
  '.wasm': 'wasm',
  '.exe': 'executable',
  '.dll': 'executable',
  '.so': 'executable',
  '.dylib': 'executable',
  '.sh': 'script',
  '.bat': 'script',
  '.cmd': 'script',
  '.ps1': 'script',
};
// ELF, wasm, Mach-O (32/64 bits, both byte orders, universal) and Windows PE.
const MAGIC: [RegExp, string][] = [
  [/^7f454c46/, 'executable'],
  [/^0061736d/, 'wasm'],
  [/^(?:feedfac[ef]|c[ef]faedfe|cafebabe)/, 'executable'],
  [/^4d5a/, 'executable'],
];

const magic = (bytes: Uint8Array) => {
  const head = Buffer.from(bytes.subarray(0, 4)).toString('hex');
  return MAGIC.find(([pattern]) => pattern.test(head))?.[1];
};

export function binaries(files: PackageFiles): Capability[] {
  const found: Capability[] = [];
  for (const [file, bytes] of files) {
    if (isCode(file)) continue; // a disguised binary does not parse, and is reported for that
    const api = BY_EXTENSION[extname(file).toLowerCase()] ?? magic(bytes);
    if (api) found.push({ type: 'binaries', api, target: basename(file), file, line: 1 });
  }
  return found;
}
