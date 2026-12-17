import type { ParsedFile } from '../parse/index.ts';
import type { Capability, PackageFiles } from '../types.ts';
import { binaries } from './binaries.ts';
import { createContext } from './context.ts';
import { dynamicExec } from './dynamic-exec.ts';
import { env } from './env.ts';
import { filesystem } from './filesystem.ts';
import { lifecycle } from './lifecycle.ts';
import { network } from './network.ts';
import { obfuscation } from './obfuscation.ts';
import { processes } from './process.ts';

const EXTRACTORS = [network, filesystem, processes, env, dynamicExec, obfuscation];

/** Capabilities that belong to the package rather than to its code. */
export function extractPackageCapabilities(files: PackageFiles): Capability[] {
  return [...lifecycle(files), ...binaries(files)];
}

export function extractCapabilities({ file, code, program, error }: ParsedFile): Capability[] {
  const unparseable = (): Capability => ({
    type: 'unparseable',
    api: 'parse-error',
    target: file,
    file,
    line: 1,
  });
  const result = error === null ? [] : [unparseable()];
  if (!program) return result;
  try {
    const context = createContext(program);
    const findings = EXTRACTORS.flatMap((extract) => extract(context));
    findings.sort((a, b) => a.offset - b.offset);
    let line = 1;
    let position = 0;
    for (const { offset, ...capability } of findings) {
      for (; position < offset; position++) if (code[position] === '\n') line++;
      result.push({ ...capability, file, line });
    }
    return result;
  } catch {
    // Never skip a file silently: code that breaks the analysis is itself a signal.
    return [unparseable()];
  }
}
