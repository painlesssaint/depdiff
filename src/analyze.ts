import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractCapabilities, extractPackageCapabilities } from './capabilities/index.ts';
import { diffCapabilities } from './diff/index.ts';
import { readTarball } from './extract/index.ts';
import { fetchTarball, isRegistrySpec } from './fetch/index.ts';
import { parseFile, readCodeFiles, readDirectory } from './parse/index.ts';
import { isHighRisk } from './scoring/index.ts';
import type { Capability, PackageFiles } from './types.ts';

export interface PackageAnalysis {
  spec: string;
  files: number;
  failed: { file: string; error: string }[];
  capabilities: Capability[];
}

export interface Side {
  spec: string;
  files: PackageFiles;
}

// Each file that crashed the parser costs a rerun of the analysis.
// The worker names the file it is about to parse on this descriptor, synchronously: an IPC
// message could still be in flight when the process dies.
export const PROGRESS_FD = 4;
const MAX_CRASHES = 10;
// `.ts` when running from the sources, `.js` once built.
const WORKER = fileURLToPath(new URL(`./worker${extname(import.meta.url)}`, import.meta.url));

/**
 * Analyzes every package. A file whose content was already analyzed (most files, between two
 * versions) is not parsed again. `onFile` hears of each file before its parsing starts.
 */
export function analyzePackages(
  sides: Side[],
  skip: Set<string>,
  onFile: (key: string) => void,
): PackageAnalysis[] {
  const cache = new Map<string, { error: string | null; capabilities: Capability[] }>();
  const results: PackageAnalysis[] = [];
  for (const [index, { spec, files }] of sides.entries()) {
    const capabilities = extractPackageCapabilities(files);
    const result: PackageAnalysis = { spec, files: 0, failed: [], capabilities };
    for (const { file, code } of readCodeFiles(files)) {
      result.files++;
      const key = `${index}:${file}`;
      let analysis;
      if (skip.has(key)) {
        const crash: Capability = {
          type: 'unparseable',
          api: 'parser-crash',
          target: file,
          file,
          line: 1,
        };
        analysis = { error: 'crashed the parser', capabilities: [crash] };
      } else {
        // The extension changes how the code parses.
        const hash = createHash('sha256').update(extname(file)).update('\0').update(code).digest();
        analysis = cache.get(hash.toString('base64'));
        if (!analysis) {
          onFile(key);
          const parsed = parseFile(file, code);
          analysis = { error: parsed.error, capabilities: extractCapabilities(parsed) };
          cache.set(hash.toString('base64'), analysis);
        }
      }
      if (analysis.error !== null) result.failed.push({ file, error: analysis.error });
      for (const capability of analysis.capabilities)
        result.capabilities.push(
          capability.type === 'unparseable' && capability.api === 'parse-error'
            ? { ...capability, file, target: file }
            : { ...capability, file },
        );
    }
    results.push(result);
  }
  return results;
}

type Outcome = { results: PackageAnalysis[] } | { error: string } | { crashedOn?: string };

function runWorker(sides: Side[], skip: string[]): Promise<Outcome> {
  return new Promise((resolve, reject) => {
    const stdio = ['ignore', 'inherit', 'inherit', 'ipc', 'pipe'] as const;
    const child = fork(WORKER, { serialization: 'advanced', stdio: [...stdio] });
    let progress = '';
    let outcome: Outcome | undefined;
    child.stdio[PROGRESS_FD]!.on('data', (chunk: Buffer) => {
      progress = (progress + chunk.toString()).split('\n').slice(-2).join('\n');
    });
    child.on('message', (message: Outcome) => (outcome = message));
    child.on('error', reject);
    // Lines end in \n: the last full line is the file that was being parsed.
    child.on('close', () => resolve(outcome ?? { crashedOn: progress.split('\n').at(-2) }));
    child.send({ sides, skip });
  });
}

async function analyzeIsolated(sides: Side[]): Promise<PackageAnalysis[]> {
  const skip: string[] = [];
  for (;;) {
    const outcome = await runWorker(sides, skip);
    if ('results' in outcome) return outcome.results;
    if ('error' in outcome) throw new Error(outcome.error);
    if (!outcome.crashedOn || skip.length >= MAX_CRASHES)
      throw new Error('The analysis process crashed');
    skip.push(outcome.crashedOn);
  }
}

/** `spec` is `name@version` (npm registry) or a local directory. */
async function readPackage(spec: string): Promise<PackageFiles> {
  if (isRegistrySpec(spec)) return readTarball(await fetchTarball(spec));
  const isDirectory = await stat(spec).then(
    (s) => s.isDirectory(),
    () => false,
  );
  if (!isDirectory)
    throw new Error(`"${spec}" is neither <package>@<exact version> nor a directory`);
  return readDirectory(spec);
}

export async function comparePackages(from: string, to: string) {
  const [a, b] = await Promise.all([readPackage(from), readPackage(to)]);
  const [before, after] = await analyzeIsolated([
    { spec: from, files: a },
    { spec: to, files: b },
  ]);
  const summary = ({ spec, files, failed }: PackageAnalysis) => ({ spec, files, failed });
  const diff = diffCapabilities(before!.capabilities, after!.capabilities);
  const highRisk = [...diff.added, ...diff.changed.map((c) => c.to)].some(isHighRisk);
  return { from: summary(before!), to: summary(after!), highRisk, ...diff };
}

export type Comparison = Awaited<ReturnType<typeof comparePackages>>;
