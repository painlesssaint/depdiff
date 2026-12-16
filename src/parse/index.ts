import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { parseSync, type ParseResult } from 'oxc-parser';
import type { FileKind } from '../types.js';

export type Program = ParseResult['program'];

export interface ParsedFile {
  file: string;
  kind: FileKind;
  code: string;
  /** `null` when nothing could be recovered. */
  program: Program | null;
  error: string | null;
}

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
    parseSync(name, code, { sourceType, preserveParens: false, range: true });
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

/** Yields one file at a time, so a big package never has all its ASTs in memory. */
export async function* parsePackage(dir: string): AsyncGenerator<ParsedFile> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .sort();
  for (const file of files) {
    const ext = extname(file).toLowerCase();
    if ((ext !== '' && !EXTENSIONS.has(ext)) || /\.d\.(?:[^/]+\.)?[mc]?ts$/i.test(file)) continue;
    const code = await readFile(join(dir, file), 'utf8');
    // Executables often have no extension; only a node shebang tells them apart.
    if (ext === '' && !/^#!.*\bnode\b/.test(code)) continue;
    yield parseFile(file, code);
  }
}
