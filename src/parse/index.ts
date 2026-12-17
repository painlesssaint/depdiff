import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { parseSync, rawTransferSupported, type ParseResult } from 'oxc-parser';
import type { FileKind, PackageFiles } from '../types.ts';

export type Program = ParseResult['program'];

export interface ParsedFile {
  file: string;
  kind: FileKind;
  code: string;
  /** `null` when nothing could be recovered. */
  program: Program | null;
  error: string | null;
}

// Passing the AST as binary instead of JSON makes parsing about 3x faster.
const rawTransfer = rawTransferSupported();

const EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx']);

export function classify(file: string, code: string): FileKind {
  if (/(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.\w+$/.test(file)) return 'test';
  if (/(?:^|\/)(?:dist|build|bundles?|umd)\/|[.-]min\.\w+$/.test(file)) return 'dist';
  // Minified code outside dist/: very long lines on average.
  return code.length / code.split('\n').length > 300 ? 'dist' : 'source';
}

export function parseFile(file: string, code: string): ParsedFile {
  const base = { file, kind: classify(file, code), code };
  const name = extname(file) ? file : `${file}.js`;
  const parse = (sourceType: 'unambiguous' | 'commonjs') =>
    parseSync(name, code, { sourceType, preserveParens: false, range: true, rawTransfer });
  try {
    let result = parse('unambiguous');
    // CommonJS allows what a script does not, such as a top-level `return`.
    if (result.errors.length > 0) {
      const retry = parse('commonjs');
      if (retry.errors.length < result.errors.length) result = retry;
    }
    const { program, errors } = result;
    return {
      ...base,
      program: errors.length > 0 && program.body.length === 0 ? null : program,
      error: errors[0]?.message ?? null,
    };
  } catch (error) {
    return { ...base, program: null, error: String(error) };
  }
}

/** Reads a local package directory, for fixtures and unpacked packages. */
export async function readDirectory(dir: string): Promise<PackageFiles> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .sort();
  const files: PackageFiles = new Map();
  for (const path of paths) files.set(path, await readFile(join(dir, path)));
  return files;
}

export const isCode = (file: string) => EXTENSIONS.has(extname(file).toLowerCase());

const decoder = new TextDecoder();

/** The files to parse, with their code. */
export function* readCodeFiles(files: PackageFiles): Generator<{ file: string; code: string }> {
  for (const [file, bytes] of files) {
    const ext = extname(file);
    if ((ext !== '' && !isCode(file)) || /\.d\.(?:[^/]+\.)?[mc]?ts$/i.test(file)) continue;
    const code = decoder.decode(bytes);
    // Executables often have no extension; only a node shebang tells them apart.
    if (ext === '' && !/^#!.*\bnode\b/.test(code)) continue;
    yield { file, code };
  }
}
