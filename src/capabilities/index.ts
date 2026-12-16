import type { ParsedFile } from '../parse/index.js';
import type { Capability } from '../types.js';
import { network } from './network.js';
import { createResolver, type Node } from './resolve.js';

const EXTRACTORS = [network];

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
    const resolver = createResolver(program);
    const findings = EXTRACTORS.flatMap((extract) => extract(program as unknown as Node, resolver));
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
